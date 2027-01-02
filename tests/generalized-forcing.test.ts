import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  editTrack,
  exportGeneralizedForcing,
  ForcingError,
  generalizedAt,
  readGeneralizedForcing,
  RADIUS_QUANTITIES,
  solveGeneralized,
  allValues,
  type Track,
} from '../src/core/index.ts';
import { at, near, storm, utc } from './helpers.ts';

const helene = storm('helene-2024').track;
const refused = (track: Track, period?: { start: number }): ForcingError => {
  try {
    exportGeneralizedForcing(track, period);
  } catch (error) {
    if (error instanceof ForcingError) return error;
    throw error;
  }
  throw new Error('it was accepted');
};

test('Helene for the generalized vortex', () => {
  const f = exportGeneralizedForcing(helene);
  assert.equal(f.windLine, '2024 09 24 12 1 0.9 1');
  assert.equal(f.runDays, 3);
  const read = readGeneralizedForcing(f.text);
  assert.deepEqual([read.length, read[0]!.time, read.at(-1)!.time], [13, 0, 72 * 3_600_000]);
  assert.equal(f.start, utc('2024-09-24 12:00'));
  // The file gives the winds of the track itself, to the rounding of its columns.
  const given = solveGeneralized(allValues(helene).map((v, i) => ({
    time: helene.fixes[i]!.time - f.start, latitudeDeg: v.latitudeDeg!, longitudeDeg: v.longitudeDeg!, maxWindMps: v.maxWindMps!,
    centralPressureHpa: v.centralPressureHpa!, maxWindRadiusM: v.maxWindRadiusM!, radiiM: RADIUS_QUANTITIES.map((q) => v[q] ?? 0),
  })));
  for (const hours of [3, 30, 57]) {
    for (const [a, b] of [[28, -84], [26, -86], [24, -83]]) {
      const [x, y] = [read, given].map((s) => generalizedAt(s, hours * 3_600_000, { latitudeDeg: a!, longitudeDeg: b! })!);
      near(x!.eastMps, y!.eastMps, 0.01);
      near(x!.northMps, y!.northMps, 0.01);
      near(x!.pressureHpa, y!.pressureHpa, 0.01);
    }
  }
});

test('Input for the preprocessor', () => {
  const { text, trackText } = exportGeneralizedForcing(helene);
  const [finished, track] = [text, trackText].map((t) => t.trimEnd().split('\n').map((l) => l.split(',').slice(0, 17).filter((_, i) => i !== 10)));
  assert.ok(track!.length > 25);
  assert.deepEqual(track, finished);
});

test('Run that starts between fixes', () => {
  const error = refused(helene, { start: utc('2024-09-24 15:00') });
  assert.equal(error.problem, 'start');
  assert.match(error.message, /2024-09-24 12:00.*2024-09-24 18:00/);
});

test('Winds averaged over 10 minutes', () => {
  assert.equal(refused({ ...helene, windAveragingMinutes: 10 }).problem, 'averaging');
});

test('Fix without wind radii', () => {
  let track: Track = helene;
  const fixIndex = at(track, '2024-09-26 12:00');
  for (const quantity of RADIUS_QUANTITIES) track = editTrack(track, { fixIndex, quantity, value: null, origin: 'manual', reason: '' });
  const { notices } = exportGeneralizedForcing(track);
  assert.match(notices.find((n) => n.kind === 'no-radii')!.message, /2024-09-26 12:00.*radius of maximum winds/);
  assert.equal(exportGeneralizedForcing(helene).notices.find((n) => n.kind === 'no-radii'), undefined);
});

test('Storm south of the equator', () => {
  const south: Track = { ...helene, source: null, kind: 'custom', fixes: helene.fixes.map((f) => ({ ...f, original: { ...f.original, latitudeDeg: -f.original.latitudeDeg! } })) } as unknown as Track;
  const { notices, text } = exportGeneralizedForcing(south);
  assert.match(notices.find((n) => n.kind === 'southern-hemisphere')!.message, /counterclockwise/);
  assert.match(text, /\d+S,/);
  assert.equal(exportGeneralizedForcing(helene).notices.find((n) => n.kind === 'southern-hemisphere'), undefined);
});
