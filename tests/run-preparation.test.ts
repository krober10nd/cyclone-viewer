import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli/main.ts';
import {
  ControlError,
  distanceM,
  editTrack,
  fieldMaker,
  fixesOf,
  linesOfText,
  prepareSimulation,
  readControl,
  readGeneralizedForcing,
  readMesh,
  tideFactors,
  type Simulation,
} from '../src/core/index.ts';
import { milton, near, readText, storm, utc } from './helpers.ts';

const HOUR = 3_600_000;
const MESH = readText('data/example-mesh/fort.14');
const CONTROL = readText('data/example-mesh/fort.15');
const mesh = readMesh(linesOfText(MESH));
const dorian = storm('dorian-2019').track;
const fileOf = (s: Simulation, name: string): string => s.files.find((f) => f.name === name)!.text;
/** The first line with a name in its comment, without the comment. */
const valueOf = (text: string, name: string): string => text.split('\n').find((l) => new RegExp(`!\\s*${name}\\b`).test(l))!.split('!')[0]!.trim();

/** A rectangular mesh of 441 nodes, with as many open nodes as the example, so that its fort.15 fits. */
function box(west: number, east: number, south: number, north: number, open = true): ReturnType<typeof readMesh> {
  const id = (i: number, j: number): number => j * 21 + i + 1;
  const range = Array.from({ length: 21 }, (_, k) => k);
  const nodes = range.flatMap((j) => range.map((i) => `${id(i, j)} ${west + ((east - west) * i) / 20} ${south + ((north - south) * j) / 20} 10`));
  const triangles = range.slice(0, 20).flatMap((j) => range.slice(0, 20).flatMap((i) => [[id(i, j), id(i + 1, j), id(i, j + 1)], [id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]]));
  const edge = [...range.toReversed().map((j) => id(0, j)), ...range.slice(1).map((i) => id(i, 0)), ...range.slice(1).map((j) => id(20, j))];
  const lines = ['box', `${triangles.length} ${nodes.length}`, ...nodes, ...triangles.map((t, k) => `${k + 1} 3 ${t.join(' ')}`)];
  if (open) lines.push('1', String(edge.length), String(edge.length), ...edge.map(String));
  else lines.push('0', '0');
  const land = [...range.toReversed().map((i) => id(i, 20))];
  return readMesh([...lines, '1', String(land.length), `${land.length} 0`, ...land.map(String)]);
}
const FLORIDA = box(-84, -82, 26, 29);
/** Kilometres from a place to the box. */
const toFlorida = (p: { latitudeDeg: number; longitudeDeg: number }): number =>
  distanceM(p, { latitudeDeg: Math.min(29, Math.max(26, p.latitudeDeg)), longitudeDeg: Math.min(-82, Math.max(-84, p.longitudeDeg)) }) / 1000;
/** Milton with its known errors out of the way, because this is about dates. */
const whole = milton();

test('Example mesh', () => {
  assert.deepEqual([mesh.latitudeDeg.length, mesh.elements], [513, 936]);
  assert.deepEqual(mesh.boundaries.map((b) => [b.type === null, b.nodes.length]), [[true, 61], [false, 29]]);
  assert.equal(mesh.openNodes, 61);
});

test('Mesh in metres', () => {
  const lines = MESH.split('\n');
  lines[2] = '1 400000 4100000 10';
  assert.throws(() => readMesh(lines), /degrees/);
});

test('Milton crosses a mesh of western Florida', () => {
  const { plan, files } = prepareSimulation(whole, FLORIDA, CONTROL);
  const i = whole.fixes.findIndex((f) => f.time === plan.stormStart);
  const places = fixesOf(whole).fixes;
  const away = (time: number): number => toFlorida(places.find((p) => p.time === time)!);
  assert.ok(i >= 0);
  assert.ok(away(plan.stormStart) > 295, `${away(plan.stormStart)} km`);
  const next = whole.fixes.slice(i + 1).find((f) => f.time % (6 * HOUR) === 0)!.time;
  assert.ok(away(next) < 320, `${away(next)} km`);
  // It leaves toward the Atlantic, and the run ends at that distance and not with the track.
  assert.ok(plan.end < whole.fixes.at(-1)!.time);
  near(plan.inside!.to, plan.end, HOUR);
  const rows = files.find((f) => f.name === 'fort.22')!.text.trim().split('\n');
  const times = rows.filter((r) => r.includes('BEST')).map((r) => r.split(',')[2]!.trim());
  const stamp = (t: number): string => new Date(t).toISOString().slice(0, 13).replace(/\D/g, '');
  assert.ok(new Set(times.filter((t) => t > stamp(plan.end))).size <= 1);
});

test('Wider buffer', () => {
  const [near300, near600] = [300, 600].map((bufferKm) => prepareSimulation(whole, FLORIDA, CONTROL, { bufferKm }).plan);
  assert.ok(near600!.stormStart < near300!.stormStart);
  assert.ok(near600!.end > near300!.end);
});

test('Storm elsewhere', () => {
  assert.throws(() => prepareSimulation(whole, mesh, CONTROL), /\d+ km/);
});

test('Dorian on the example mesh', () => {
  const made = prepareSimulation(dorian, mesh, CONTROL);
  assert.deepEqual([made.plan.coldStart, made.plan.stormStart, made.plan.end], ['2019-08-23 00:00', '2019-09-05 00:00', '2019-09-06 23:00'].map(utc));
  const text = fileOf(made, 'fort.15');
  assert.equal(valueOf(text, 'DRAMP'), '8 8 0 8 8 8 0.5 0 13');
  assert.equal(valueOf(text, 'NRAMP'), '8');
  assert.equal(valueOf(text, 'NWS'), '8');
  // Rounded so that the last time step is inside, for ADCIRC cuts the number of steps.
  assert.equal(Math.floor((Number(valueOf(text, 'RNDY')) * 86400) / 10), ((made.plan.end - made.plan.coldStart) / 1000) / 10);
});

test('Track that starts in a gale', () => {
  const { notices } = prepareSimulation(dorian, mesh, CONTROL);
  assert.match(notices.join('\n'), /34 knots.*before the wind has ramped up/);
  const calm = dorian.fixes.reduce((track, f, fixIndex) => (f.time < utc('2019-09-06 06:00') ? editTrack(track, { fixIndex, quantity: 'maxWindMps', value: 12, origin: 'manual', reason: '' }) : track), dorian);
  assert.doesNotMatch(prepareSimulation(calm, mesh, CONTROL).notices.join('\n'), /before the wind has ramped up/);
});

test('No tides', () => {
  const lines = CONTROL.split('\n');
  const [potential, boundary] = ['NTIF', 'NBFR'].map((n) => lines.findIndex((l) => l.includes(`! ${n}`)));
  const still = [
    ...lines.slice(0, potential), '0 ! NTIF', '0 ! NBFR', ...lines.slice(boundary! + 1 + 16 + 8 * 62),
  ].map((l) => (l.includes('! NTIP') ? '0 ! NTIP' : l)).join('\n');
  const { plan } = prepareSimulation(dorian, box(-78, -75, 33, 36, false), still);
  assert.equal(plan.spinUpDays, 0);
  assert.equal(plan.coldStart, plan.stormStart);
});

test('Lines that stay', () => {
  const made = prepareSimulation(dorian, mesh, CONTROL);
  const text = fileOf(made, 'fort.15');
  const [old, now] = [CONTROL, text].map((t) => t.split('\n'));
  // The file without what changed and the original without what was changed are the same lines in the same order.
  const OWN = /! ?(NWS|NRAMP|WTIMINC|RNDY|DRAMP|NOUTE|NOUTM|NSTAM|NOUTGE|NOUTGW|\s?TPK)\b|UTC$/;
  const TIDE = /^\s*\d\.\d+e-05\s+\S+\s+\S+\s*$|^\s*\d\.\d+e-04\s+\S+\s+\S+\s*$/;
  const stay = (lines: string[]): string[] => lines.filter((l) => !OWN.test(l) && !TIDE.test(l));
  assert.deepEqual(stay(now!), stay(old!));
  assert.equal(old!.length - stay(old!).length, 4 + 8 + 8 + 2 + 1);
  assert.equal(now!.length - old!.length, 4); // Times of the wind, and where to write it: two lines and a count.
  const named = new Set(made.changes.map((c) => c.name));
  for (const name of ['NWS', 'WTIMINC', 'RNDAY', 'NRAMP', 'DRAMP', 'NOUTE', 'NOUTGE', 'NCDATE']) assert.ok(named.has(name), name);
  assert.equal(made.changes.filter((c) => c.tide).length, 16);
  const read = readControl(text, mesh);
  assert.deepEqual([read.wind, read.waves, read.timeStepS, read.constituents.length], [8, 0, 10, 16]);
  // Changing the new file again changes nothing.
  assert.equal(fileOf(prepareSimulation(dorian, mesh, text), 'fort.15'), text);
});

test('Control file with wind already', () => {
  const before = fileOf(prepareSimulation(dorian, mesh, CONTROL), 'fort.15')
    .replace(/^8(\s*! NWS)/m, '308$1')
    .replace(/^2019 08 23 00 1 0\.9/m, '2018 09 01 00 1 0.9 600');
  const text = fileOf(prepareSimulation(dorian, mesh, before, { vortex: 'generalized' }), 'fort.15');
  assert.equal(valueOf(text, 'NWS'), '320');
  assert.match(valueOf(text, 'WTIMINC'), /^2019 08 23 00 .* 600$/);
});

test('Control file for another mesh', () => {
  const edge = mesh.boundaries[0]!.nodes.length;
  const other = { ...mesh, openNodes: edge - 1, boundaries: [{ ...mesh.boundaries[0]!, nodes: mesh.boundaries[0]!.nodes.slice(1) }, ...mesh.boundaries.slice(1)] };
  assert.throws(() => readControl(CONTROL, other), (e: Error) => e instanceof ControlError && /line \d+/.test(e.message) && /mesh/.test(e.message));
});

const reference = JSON.parse(readText('tests/reference/run.json')) as {
  places: [number, number][];
  runs: Record<'whole' | 'storm', { rows: string[]; values: [number, [number, number, number][]][] }>;
  tides: { start: string; end: string; rows: [string, number, number, number][] }[];
};

test('Nodal factors', () => {
  const MAIN = ['Q1', 'O1', 'P1', 'K1', 'N2', 'M2', 'S2', 'K2'];
  let compared = 0;
  for (const { start, end, rows } of reference.tides) {
    for (const [name, , factor, argument] of rows.filter((r) => MAIN.includes(r[0]))) {
      const mine = tideFactors(name, Date.parse(`${start}Z`), Date.parse(`${end}Z`))!;
      near(mine.nodalFactor, factor, 0.02);
      near(((mine.argumentDeg - argument + 540) % 360) - 180, 0, 1);
      compared++;
    }
  }
  assert.equal(compared, 32);
});

test('Constituent that is not known', () => {
  const lines = CONTROL.split('\n');
  const i = lines.findIndex((l) => l.trim() === 'Q1');
  lines[i] = 'XYZ';
  const made = prepareSimulation(dorian, mesh, lines.join('\n'));
  assert.ok(fileOf(made, 'fort.15').includes(`\nXYZ\n${lines[i + 1]}\n`));
  assert.match(made.notices.join('\n'), /XYZ/);
});

test("Files read by ADCIRC's code", () => {
  const field = fieldMaker('generalized', { averagingMinutes: 1 })(fixesOf(dorian).fixes);
  const made = {
    whole: fileOf(prepareSimulation(dorian, mesh, CONTROL, { vortex: 'generalized' }), 'fort.22'),
    storm: fileOf(prepareSimulation(dorian, mesh, CONTROL, { vortex: 'generalized', runs: 'two' }), '2-storm/fort.22'),
  };
  let [calm, compared] = [0, 0];
  for (const [name, { rows, values }] of Object.entries(reference.runs) as ['whole' | 'storm', typeof reference.runs.whole][]) {
    assert.deepEqual(made[name].trimEnd().split('\n'), rows, 'run scripts/make_run_reference.py again');
    const begins = name === 'whole' ? 312 : 0;
    for (const [hour, winds] of values) {
      winds.forEach(([east, north, hpa], k) => {
        // In the first two hours there are rows that only let the program start, while the ramp holds them at nothing.
        if (hour <= begins && hour > 2 && name === 'whole') {
          assert.deepEqual([east, north, hpa], [0, 0, 1013]);
          calm++;
        } else if (hour > begins || name === 'storm') {
          const [latitudeDeg, longitudeDeg] = reference.places[k]!;
          const v = field.at(utc('2019-09-05 00:00') + (hour - begins) * HOUR, { latitudeDeg, longitudeDeg })!;
          near(v.eastMps, east, 0.001);
          near(v.northMps, north, 0.001);
          near(v.pressureHpa, hpa, 0.001);
          compared++;
        }
      });
    }
  }
  assert.ok(calm >= 8 && compared > 100, `${calm} ${compared}`);
});

test('Calm rows for the symmetric vortex', () => {
  const rows = fileOf(prepareSimulation(dorian, mesh, CONTROL), 'fort.22').trimEnd().split('\n').map((r) => r.split(',').map((c) => c.trim()));
  const calm = rows.filter((r) => r[4] === 'CALM');
  assert.deepEqual(calm.map((r) => r[2]), ['2019082300', '2019090418']);
  assert.equal(rows.indexOf(calm[1]!), 1);
  // The storm moves north, so the place behind the first fix is south of it, by as much as it moves in 6 hours.
  const latitude = (r: string[]): number => parseInt(r[6]!, 10) / 10;
  const best = rows.filter((r) => r[4] !== 'CALM');
  near(latitude(best[0]!) - latitude(calm[1]!), latitude(best.find((r) => r[2] === '2019090506')!) - latitude(best[0]!), 0.15);
});

test('Two runs', () => {
  const made = prepareSimulation(dorian, mesh, CONTROL, { runs: 'two', vortex: 'generalized' });
  assert.deepEqual(made.files.map((f) => f.name).toSorted(), ['1-spin-up/fort.15', '1-spin-up/fort.22', '2-storm/fort.15', '2-storm/fort.22']);
  const [first, second] = ['1-spin-up/fort.15', '2-storm/fort.15'].map((n) => fileOf(made, n));
  assert.equal(valueOf(first!, 'RNDY'), '13');
  assert.match(valueOf(first!, 'NHSTAR'), /^\d+ 112320$/);
  assert.deepEqual([first, second].map((t) => valueOf(t!, 'IHOT')), ['0', '567']);
  assert.equal(valueOf(second!, 'RNDY'), valueOf(fileOf(prepareSimulation(dorian, mesh, CONTROL), 'fort.15'), 'RNDY'));
  assert.equal(readGeneralizedForcing(fileOf(made, '2-storm/fort.22'))[0]!.time, 0);
});

const folder = mkdtempSync(join(tmpdir(), 'run-'));
after(() => rmSync(folder, { recursive: true }));

test('Prepare Dorian', () => {
  const at = (path: string): string => fileURLToPath(new URL(`../data/${path}`, import.meta.url));
  const say: string[] = [];
  const run = (...more: string[]): number => main(['prepare', at('observations/dorian-2019-track.csv'), '--mesh', at('example-mesh/fort.14'), '--control', at('example-mesh/fort.15'), '--out', join(folder, 'run'), ...more], { out: (l) => say.push(l), err: (l) => say.push(l) });
  assert.equal(run(), 0);
  assert.match(say.join('\n'), /2019-08-23 00:00[\s\S]*2019-09-05 00:00[\s\S]*2019-09-06 23:00/);
  for (const name of ['fort.15', 'fort.22']) assert.ok(existsSync(join(folder, 'run', name)));
  const written = readFileSync(join(folder, 'run', 'fort.15'), 'utf8');
  assert.equal(run('--spin-up', '20'), 1);
  assert.equal(readFileSync(join(folder, 'run', 'fort.15'), 'utf8'), written);
  assert.equal(run('--spin-up', '20', '--overwrite'), 0);
  assert.notEqual(readFileSync(join(folder, 'run', 'fort.15'), 'utf8'), written);
});

test('a mesh with a river needs the line of river flow', () => {
  const river = { ...mesh, boundaries: mesh.boundaries.map((b, k) => (k === 1 ? { ...b, type: 22 } : b)) };
  assert.throws(() => readControl(CONTROL, river), ControlError);
  const lines = CONTROL.split('\n');
  const at = lines.findIndex((l) => /ANGINN/.test(l)) + 1;
  const withRiver = lines.toSpliced(at, 0, '0 ! NFFR').join('\n');
  assert.equal(readControl(withRiver, river).rivers, 'fort.20');
  for (const type of [2, 12, 32, 52]) assert.equal(readControl(withRiver, { ...mesh, boundaries: mesh.boundaries.map((b, k) => (k === 1 ? { ...b, type } : b)) }).rivers, 'fort.20');
  assert.equal(readControl(CONTROL, mesh).rivers, 'none');
});
