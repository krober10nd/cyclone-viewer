import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { allValues, vortexAt, type VortexFix } from '../src/core/index.ts';
import { barbCount, barbShape, placeBarb, plottedPressure, windFrom } from '../src/view/barbs.ts';
import { bundle } from '../src/view/bundle.ts';
import { clipRing, coastWithin } from '../src/view/coast.ts';
import { between, contour } from '../src/view/contours.ts';
import { kindOf } from '../src/view/files.ts';
import { composePage } from '../src/view/page.ts';
import { classOf, WIND_CLASSES } from '../src/view/scale.ts';
import { project, turn, zoom } from '../src/view/sphere.ts';
import { chromePath, openPage, type Page } from './chrome.ts';
import { near, readText, storm, utc } from './helpers.ts';

const DORIAN = ['track.csv', 'buoys.csv', 'airports.csv', 'fixes.dat', 'infrared.json'].map((end) => ({
  name: `dorian-2019-${end}`,
  text: readText(`data/observations/dorian-2019-${end}`),
}));
const page = composePage({ files: DORIAN, vortex: 'symmetric', discard: [] }, readText);

test('Barb of 65 knots', () => {
  assert.deepEqual(barbCount(65), { pennants: 1, full: 1, half: 1 });
  const shape = barbShape(65);
  assert.equal(shape.pennants.length, 1);
  assert.equal(shape.lines.length, 3); // The staff, a full barb and a half one.
  assert.deepEqual([barbCount(47.4), barbCount(48)], [{ pennants: 0, full: 4, half: 1 }, { pennants: 1, full: 0, half: 0 }]);
  assert.equal(barbShape(2).calm, true);
  const colors = [19, 20, 34, 50, 64, 83, 96, 113].map((k) => classOf(WIND_CLASSES, k).color);
  assert.equal(new Set(colors).size, 8);
});

test('Wind from the east', () => {
  const [staff, barb] = barbShape(10).lines;
  const [east, north] = placeBarb(staff![1]!, 90);
  near(east, 1, 1e-9);
  near(north, 0, 1e-9);
  assert.ok(placeBarb(barb![1]!, 90)[1] < -0.3);
  assert.ok(placeBarb(barbShape(10, true).lines[1]![1]!, 90)[1] > 0.3);
  // Toward the west is from the east.
  assert.deepEqual([windFrom(-5, 0), windFrom(0, -5), windFrom(5, 0), windFrom(0, 5)], [90, 0, 270, 180]);
});

test('Pressure at a station', () => {
  assert.deepEqual([960.7, 1013.2, 1000, 999.96].map(plottedPressure), ['607', '132', '000', '000']);
});

const frame = { left: 10, top: 20, width: 800, height: 600 };

test('Place under the pointer', () => {
  for (const view of [{ latitudeDeg: 22, longitudeDeg: -78, radius: 300 }, { latitudeDeg: -17, longitudeDeg: 179, radius: 2500 }]) {
    const p = project(view, frame);
    const [from, to] = [[380, 300], [450, 340]] as const;
    const place = p.toPlace(...from)!;
    for (const [next, at] of [[turn(p, from, to), to], [zoom(p, 1.7, from, [100, 1e5]), from]] as const) {
      const [x, y, front] = project(next, frame).toScreen(place.latitudeDeg, place.longitudeDeg);
      assert.ok(front);
      near(x, at[0], 0.5);
      near(y, at[1], 0.5);
    }
  }
});

test('Far side of the earth', () => {
  const p = project({ latitudeDeg: 22, longitudeDeg: -78, radius: 300 }, frame);
  assert.deepEqual([[25, -80], [15, 140], [-60, 102]].map(([a, b]) => p.toScreen(a!, b!)[2]), [true, false, false]);
  assert.equal(p.toPlace(10, 20), null);
  const [x, y] = p.toScreen(22, -78);
  assert.deepEqual([x, y], [410, 320]);
});

test('Page without a network', () => {
  const addresses = [...page.replace(/<script type="application\/json"[\s\S]*?<\/script>/g, '').matchAll(/(?:src|href)\s*=\s*["']?([^"'\s>]+)|url\(([^)]+)\)|@import/g)];
  assert.deepEqual(addresses.map((m) => m[0]).filter((a) => !a.startsWith('href = URL')), []);
  const script = /<script id="library">([\s\S]*?)<\/script>/.exec(page)![1]!;
  const library = runInNewContext(`${script}; $module('src/core/index.ts')`, { Map, Float64Array, TextEncoder, TextDecoder, URL });
  const fixes = (track: Parameters<typeof allValues>[0]): VortexFix[] => allValues(track).map((v, i) => ({ ...v, time: track.fixes[i]!.time }) as unknown as VortexFix);
  const place = { latitudeDeg: 34, longitudeDeg: -76 };
  const time = utc('2019-09-06 06:00');
  const inside = library.vortexAt(fixes(library.readCustomFile(DORIAN[0]!.text).track), time, place);
  const outside = vortexAt(fixes(storm('dorian-2019').track), time, place)!;
  assert.deepEqual([inside.eastMps, inside.northMps, inside.pressureHpa], [outside.eastMps, outside.northMps, outside.pressureHpa]);
});

test('Files are recognized', () => {
  assert.deepEqual(DORIAN.map((f) => kindOf(f.text)), ['track', 'stations', 'airports', 'satellites', 'infrared']);
  assert.deepEqual(['helene-2024-track.dat', 'helene-2024-fixes.dat', 'ike-2008-buoys.csv'].map((n) => kindOf(readText(`data/observations/${n}`))), ['track', 'satellites', 'stations']);
});

test('a module that cannot be bundled is refused', () => {
  const files: Record<string, string> = { 'a.ts': "export default 1;\n", 'b.ts': "import { x as y } from './c.ts';\nexport const z: number = y + 1;\n", 'c.ts': 'export const x = 2;\n' };
  assert.throws(() => bundle(['a.ts'], (p) => files[p]!), /a\.ts: cannot put this/);
  assert.equal(runInNewContext(`${bundle(['b.ts'], (p) => files[p]!)}; $module('b.ts').z`), 3);
});

test('land is cut at the edge of a box, also across the date line', () => {
  const square = clipRing([0, 0, 10, 0, 10, 10, 0, 10], { west: 5, east: 20, south: -5, north: 5 });
  const xs = square.filter((_, i) => i % 2 === 0);
  const ys = square.filter((_, i) => i % 2 === 1);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [5, 10, 0, 5]);
  const fiji = coastWithin(readText('data/coastline.json'), { west: 176, east: 184, south: -20, north: -15 });
  assert.ok(fiji.length > 1);
  assert.ok(fiji.flat().filter((_, i) => i % 2 === 0).every((x) => x >= 176 && x <= 184));
});

test('a contour lies where the value is', () => {
  const size = 41;
  const values = Float64Array.from({ length: size * size }, (_, k) => Math.hypot((k % size) - 20, Math.floor(k / size) - 20));
  const grid = { columns: size, rows: size, values };
  const pieces = contour(grid, 12);
  assert.ok(pieces.length > 60);
  for (const [x1, y1, x2, y2] of pieces) for (const [x, y] of [[x1, y1], [x2, y2]]) near(Math.hypot(x! - 20, y! - 20), 12, 0.03);
  near(between(grid, 20, 32.5), 12.5, 1e-9);
});

// In a real browser. Without one these tests are skipped, and the reason is printed.
const skip = chromePath ? false : 'there is no Chrome or Chromium here. The variable CHROME can name one';
const folder = mkdtempSync(join(tmpdir(), 'viewer-'));
let shown: Page;
before(async () => {
  if (skip) return;
  writeFileSync(join(folder, 'page.html'), page);
  shown = await openPage(`file://${join(folder, 'page.html')}`, { width: 1400, height: 860 });
});
after(async () => {
  await shown?.close();
  rmSync(folder, { recursive: true });
});

test('Fit Dorian in the page', { skip }, async () => {
  await shown.until('!viewer.S.working && viewer.S.adjustment !== null');
  await shown.press('#tabs button[data-v=adjust]');
  for (const v of ['before', 'after', 'change', 'both']) {
    await shown.press(`#show button[data-v=${v}]`);
    assert.equal(await shown.run('viewer.S.show'), v);
  }
  assert.match(await shown.run(`document.getElementById('panelbody').textContent`), /The check supports this adjustment/);
  assert.deepEqual(shown.errors, []);
  assert.deepEqual(shown.requests.filter((r) => !r.startsWith('file:') && !r.startsWith('blob:')), []);
});

test('Click a buoy and discard it', { skip }, async () => {
  await shown.press('#show button[data-v=before]');
  await shown.press('#tabs button[data-v=check]');
  await shown.until('viewer.projections().length === 1');
  const [x, y] = await shown.run(`(() => { const b = document.getElementById('canvas').getBoundingClientRect(); const q = viewer.projections()[0].toScreen(33.441, -77.764); return [q[0] + b.left, q[1] + b.top]; })()`);
  await shown.click(x, y);
  assert.match(await shown.run(`document.getElementById('plot').textContent`), /41013/);
  const row = `[...document.querySelectorAll('#panelbody .trow')].find((r) => r.dataset.pick === '41013').textContent`;
  await shown.press('#plot [data-toggle]');
  assert.match(await shown.run(row), /41013 discarded/);
  await shown.press('#plot [data-toggle]');
  assert.match(await shown.run(row), /41013 agrees/);
  await shown.press('#plot [data-close]');
  assert.deepEqual(shown.errors, []);
});

test('Close a group of layers', { skip }, async () => {
  const width = `document.getElementById('map').getBoundingClientRect().width`;
  const before = await shown.run(width);
  await shown.press('.grp[data-g=seen] .gh');
  assert.equal(await shown.run(`document.querySelector('.grp[data-g=seen] .gb').getBoundingClientRect().height`), 0);
  await shown.press('#menu');
  await shown.until(`${width} > ${before + 150}`, 5);
  assert.deepEqual(shown.errors, []);
});

const fresh = (files: readonly { name: string; text: string }[], use: (p: Page) => Promise<void>, greet = false) => async (): Promise<void> => {
  const path = join(folder, `${Math.random()}.html`);
  writeFileSync(path, composePage({ files, vortex: 'symmetric', discard: [] }, readText));
  const p = await openPage(`file://${path}`, { width: 1400, height: 860, greet });
  try {
    await use(p);
    assert.deepEqual(p.errors, []);
  } finally {
    await p.close();
  }
};
const fitted = '!viewer.S.working && viewer.S.adjustment !== null';
const textOf = (selector: string): string => `document.querySelector(${JSON.stringify(selector)}).textContent`;
const opening = (files: readonly { name: string; text: string }[]): string => `viewer.open(${JSON.stringify(files)})`;
const MESH = ['fort.14', 'fort.15'].map((name) => ({ name, text: readText(`data/example-mesh/${name}`) }));
const HELENE = ['track.dat', 'buoys.csv'].map((end) => ({ name: `helene-2024-${end}`, text: readText(`data/observations/helene-2024-${end}`) }));

test('Steps of a conversion', { skip }, fresh(DORIAN, async (p) => {
  await p.until(fitted);
  await p.run(`viewer.S.time = Date.UTC(2019, 8, 6, 12); viewer.pick('41025')`);
  const steps = await p.run(`[...document.querySelectorAll('#steps .step')].map((e) => e.textContent)`) as string[];
  assert.match(steps[0]!, /57 kt/);
  assert.match(steps[1]!, /5 m to 10 m× 1\.08/);
  assert.match(steps[2]!, /8-minute mean.*× 1\.00.*not scaled/);
  assert.match(steps[3]!, /Compared61 kt/);
  // At an airport it is only shown.
  await p.run(`viewer.pick('MRH')`);
  assert.match(await p.run(textOf('#steps')), /not fitted.*land/);
  // For a satellite pass the reason is given in words.
  const pass = await p.run(`viewer.S.assessed.find((a) => a.name.startsWith('SEN1')).name`);
  await p.run(`viewer.pick(${JSON.stringify(pass)})`);
  assert.match(await p.run(textOf('#plot')), /no change for height.*(0\.8928|without change)/);
  // Fitted to pressure, the wind is not what the fit saw.
  await p.run(`viewer.S.fitTo = 'pressure'; viewer.pick('41025')`);
  assert.match(await p.run(textOf('#steps')), /Shown, not fitted/);
}));

test('Prepare a run in the page', { skip }, fresh([...DORIAN, ...MESH], async (p) => {
  await p.until(fitted);
  await p.press('#tabs button[data-v=run]');
  const shows = async (...words: RegExp[]): Promise<void> => {
    const text = await p.run(textOf('#panelbody'));
    for (const w of words) assert.match(text, w);
  };
  await shows(/Run starts, calm air2019-08-23 00:00/, /Storm starts2019-09-05 00:00/, /Run ends2019-09-06 23:00/, /fort\.15/, /fort\.22/);
  await p.run(`(() => { for (const [key, value] of [['buffer', ''], ['spinUp', '20']]) { const e = document.querySelector('[data-run=' + key + ']'); e.value = value; e.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
  await shows(/Run starts, calm air2019-08-16 00:00/, /Storm starts2019-09-05 00:00/);
}));

test('First opening', { skip }, fresh([], async (p) => {
  const open = `document.getElementById('welcome').open`;
  assert.equal(await p.run(open), true);
  assert.match(await p.run(textOf('#welcome')), /hindcast tool.*no forecast/);
  await p.press('#welcome [data-welcome=close]');
  assert.equal(await p.run(open), false);
  await p.run(`void location.reload()`);
  await new Promise((r) => setTimeout(r, 300));
  await p.until(`typeof viewer !== 'undefined'`);
  assert.equal(await p.run(open), false);
  await p.press('#help');
  assert.equal(await p.run(open), true);
}, true));

test('Guided demonstration', { skip }, fresh(HELENE, async (p) => {
  await p.until(fitted);
  await p.run(`viewer.toggle('42036'); viewer.S.keepWind = true`);
  const own = await p.run(`JSON.stringify(viewer.S.adjustment.values)`);
  await p.press('#help');
  await p.press('#welcome [data-welcome=demo]');
  await p.until(fitted, 90);
  const titles: string[] = [];
  for (let card = 1; card <= 7; card++) {
    assert.match(await p.run(textOf('#tour')), new RegExp(`${card} of 7`));
    titles.push(await p.run(textOf('#tour b')));
    const [width, height] = await p.run(`(() => { const b = document.querySelector('.pointed').getBoundingClientRect(); return [b.width, b.height]; })()`);
    assert.ok(width > 20 && height > 10, titles.at(-1)!);
    assert.equal(await p.run(`viewer.S.track.identity.name`), 'DORIAN');
    await p.press('#tour .primary');
  }
  assert.equal(new Set(titles).size, 7);
  assert.equal(await p.run(`viewer.S.track.identity.name`), 'HELENE');
  assert.deepEqual(await p.run(`[[...viewer.S.discard], viewer.S.keepWind, viewer.S.demo]`), [['42036'], true, false]);
  assert.equal(await p.run(`JSON.stringify(viewer.S.adjustment.values)`), own);
}));

/** What the page gives when Save is pressed. */
const savedBy = (p: Page): Promise<string> => p.run(`viewer.composeProject(viewer.snapshot())`);

test('Save and resume', { skip }, async () => {
  let [saved, values] = ['', ''];
  await fresh([...DORIAN, ...MESH], async (p) => {
    await p.until(fitted);
    await p.run(`viewer.toggle('41004'); viewer.S.fitTo = 'pressure'; viewer.fit()`);
    await p.until(fitted);
    await p.press('#save');
    assert.match(await p.run(textOf('#message')), /Saved the project/);
    const path = join(p.saved, 'dorian.cyclone.json');
    for (let i = 0; i < 50 && !existsSync(path); i++) await new Promise((r) => setTimeout(r, 100));
    [saved, values] = [readFileSync(path, 'utf8'), await p.run(`JSON.stringify(viewer.S.adjustment.values)`)];
    // The browser keeps it as well.
    await p.until(`(localStorage.getItem('cyclone-viewer-last') ?? '').includes('DORIAN')`, 5);
  })();
  await fresh([], async (p) => {
    await p.run(opening([{ name: 'dorian.cyclone.json', text: saved }]));
    assert.equal(await p.run(`viewer.S.working`), false);
    assert.equal(await p.run(`JSON.stringify(viewer.S.adjustment.values)`), values);
    assert.deepEqual(await p.run(`[[...viewer.S.discard], viewer.S.fitTo, viewer.S.opened.length, viewer.S.mesh.elements]`), [['41004'], 'pressure', 7, 936]);
    await p.press('#tabs button[data-v=adjust]');
    const panel = await p.run(textOf('#panelbody'));
    assert.match(panel, /supports this adjustment/);
    assert.doesNotMatch(panel, /changed since this fit|New since/);
    // A damaged file changes nothing.
    await p.run(opening([{ name: 'bad.json', text: saved.slice(0, 5000) }]));
    assert.match(await p.run(textOf('#message')), /damaged/);
    assert.equal(await p.run(`viewer.S.track.identity.name`), 'DORIAN');
  })();
});

test('Observations that arrive later', { skip }, async () => {
  const [head, ...rows] = DORIAN[1]!.text.trimEnd().split('\n');
  const late = (row: string): boolean => /^(41025|41064),/.test(row);
  const part = (name: string, keep: (row: string) => boolean) => ({ name, text: [head, ...rows.filter(keep)].join('\n') });
  let saved = '';
  await fresh([DORIAN[0]!, part('first.csv', (r) => !late(r)), DORIAN[3]!], async (p) => {
    await p.until(fitted);
    saved = await savedBy(p);
  })();
  await fresh([], async (p) => {
    await p.run(opening([{ name: 'p.json', text: saved }]));
    await p.run(opening([part('second.csv', late)]));
    await p.press('#tabs button[data-v=adjust]');
    assert.match(await p.run(textOf('#panelbody')), /New since your last fit:.*from 41025, 41064/);
    await p.press('#fit');
    await p.until(fitted);
    assert.match(await p.run(textOf('#panelbody')), /The new data changed the storm/);
    // The same file again brings nothing new.
    await p.run(opening([part('second.csv', late)]));
    assert.doesNotMatch(await p.run(textOf('#panelbody')), /New since your last fit/);
  })();
});

test('Nothing ahead of now', { skip }, fresh([], async (p) => {
  const day = 86_400_000;
  const at = (t: number): string => new Date(t).toISOString().slice(0, 13).replace('T', ' ') + ':00';
  const now = Date.now();
  const rows = [-3, -2, -1, 2].map((d, i) => `X,${at(now + d * day)},${25 + i},${-75 - i},40,980,40`);
  await p.run(opening([{ name: 'x.csv', text: ['name,datetime_utc,latitude,longitude,maximum_sustained_wind_kt,minimum_pressure_hpa,radius_of_maximum_winds_nm', ...rows].join('\n') }]));
  assert.equal(await p.run(`viewer.S.track.fixes.length`), 3);
  assert.match(await p.run(textOf('#message')), /Left out 1 fix after the current time/);
  assert.match(await p.run(textOf('#hind')), /^Hindcast/);
}));
