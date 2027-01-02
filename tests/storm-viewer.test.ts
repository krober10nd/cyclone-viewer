import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
