import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  editTrack,
  validateTrack,
  valuesAt,
  type BestTrack,
  type CheckName,
  type Finding,
  type Quantity,
  type Track,
} from '../src/core/index.ts';
import { ALBERTO, at, beryl, milton, nm, onlyTrack } from './helpers.ts';

const iso = (f: Finding): string => new Date(f.time).toISOString().slice(0, 16).replace('T', ' ');
const only = (track: Track, check: CheckName, vortex: 'symmetric' | 'generalized' = 'symmetric'): Finding[] =>
  validateTrack(track, vortex).findings.filter((f) => f.check === check);
const set = (track: BestTrack, time: string, quantity: Quantity, value: number | null): BestTrack =>
  editTrack(track, { fixIndex: at(track, time), quantity, value, origin: 'manual', reason: 'test' });
/** Milton from the first time that has a pressure, so that it has no errors. */
const complete = (): Track => {
  const track = milton();
  return { ...track, fixes: track.fixes.slice(4) };
};

test('Track with warnings only', () => {
  const report = validateTrack(onlyTrack(ALBERTO), 'symmetric');
  assert.ok(report.findings.length > 0);
  assert.ok(report.findings.every((f) => f.grade === 'warning'));
  assert.equal(report.fit, true);
});

test('checking leaves the track unchanged', () => {
  const track = milton();
  const before = structuredClone(track);
  validateTrack(track, 'generalized');
  assert.deepEqual(track, before);
});

test('Gap in a best track', () => {
  const track = milton();
  const gone = at(track, '2024-10-08 06:00');
  const report = validateTrack({ ...track, fixes: track.fixes.filter((_, i) => i !== gone) }, 'symmetric');
  const warnings = report.findings.filter((f) => f.grade === 'warning');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]!.value, 12);
  assert.equal(iso(warnings[0]!), '2024-10-08 12:00');
  assert.match(warnings[0]!.reason, /2024-10-08 00:00/);
});

test('repeated and decreasing times are errors', () => {
  const track = complete();
  const [a, b] = track.fixes;
  for (const second of [a!.time, a!.time - 1]) {
    const findings = only({ ...track, fixes: [a!, { ...b!, time: second }] }, 'time-order');
    assert.deepEqual(findings.map((f) => f.grade), ['error']);
  }
});

test('Milton before its pressure was recorded', () => {
  for (const vortex of ['symmetric', 'generalized'] as const) {
    const errors = validateTrack(milton(), vortex).findings.filter((f) => f.grade === 'error');
    assert.deepEqual(
      errors.map((f) => [iso(f), f.quantity]),
      ['00:00', '06:00', '12:00', '18:00'].map((t) => [`2024-10-04 ${t}`, 'centralPressureHpa']),
    );
  }
});

test('No outer pressure', () => {
  let track = milton();
  track.fixes.forEach((_, fixIndex) => {
    track = editTrack(track, { fixIndex, quantity: 'outerPressureHpa', value: null, origin: 'manual', reason: '' });
    if (valuesAt(track, fixIndex).centralPressureHpa === null) {
      track = editTrack(track, { fixIndex, quantity: 'centralPressureHpa', value: 1006, origin: 'manual', reason: '' });
    }
  });
  assert.equal(validateTrack(track, 'symmetric').fit, true);
  assert.equal(validateTrack(track, 'generalized').fit, true);
});

test('Only a 64-knot radius', () => {
  const time = '2024-10-09 18:00';
  let track = milton();
  for (const t of ['34', '50']) for (const q of ['ne', 'se', 'sw', 'nw']) track = set(track, time, `windRadius${t}${q}M` as Quantity, null);
  const before = validateTrack(milton(), 'generalized').findings.filter((f) => iso(f) === time && f.grade === 'error').length;
  const errors = validateTrack(track, 'generalized').findings.filter((f) => iso(f) === time && f.grade === 'error');
  assert.equal(before, 0);
  assert.ok(errors.length > 0 && errors.every((f) => f.reason.includes('34')), JSON.stringify(errors));
  assert.deepEqual(validateTrack(track, 'symmetric').findings.filter((f) => iso(f) === time && f.grade === 'error'), []);
});

test('Radii instead of a radius of maximum winds', () => {
  const time = '2024-10-09 18:00';
  const track = set(milton(), time, 'maxWindRadiusM', null);
  const of = (vortex: 'symmetric' | 'generalized') => validateTrack(track, vortex).findings.filter((f) => iso(f) === time && f.grade === 'error');
  assert.equal(of('symmetric').length, 1);
  assert.deepEqual(of('generalized'), []);
});

test('missing wind and radius of maximum winds are errors', () => {
  const time = '2024-10-09 18:00';
  for (const quantity of ['maxWindMps', 'maxWindRadiusM'] as const) {
    const found = only(set(milton(), time, quantity, null), 'missing-value').filter((f) => f.quantity === quantity);
    assert.deepEqual(found.map(iso), [time]);
  }
});

test('Beryl as a weak disturbance', () => {
  for (const vortex of ['symmetric', 'generalized'] as const) {
    const found = only(beryl(), 'no-pressure-deficit', vortex);
    assert.equal(found.length, 8);
    assert.equal(iso(found[0]!), '2024-06-26 00:00');
    assert.match(found[0]!.reason, /1013 hPa is not below the background of 1013 hPa/);
  }
});

test('Radii out of order', () => {
  let track = set(milton(), '2024-10-09 18:00', 'windRadius34neM', nm(60));
  track = set(track, '2024-10-09 18:00', 'windRadius50neM', nm(80));
  const found = only(track, 'radii-order');
  assert.equal(found.length, 1);
  assert.equal(found[0]!.grade, 'error');
  assert.match(found[0]!.reason, /northeast.*80 nautical miles.*60 nautical miles/);
});

test("Alberto's broad wind field", () => {
  const found = only(onlyTrack(ALBERTO), 'radii-beyond-outer-isobar');
  assert.deepEqual(found.map(iso), ['2024-06-20 00:00', '2024-06-20 06:00']);
  assert.ok(found.every((f) => f.grade === 'warning'));
});

test('Beryl has 34-knot radii only', () => {
  const track = beryl();
  const count = (check: CheckName, threshold: number): number =>
    only(track, check).filter((f) => f.threshold === threshold).length;
  assert.equal(count('radii-above-intensity', 34), 41);
  assert.equal(count('radii-absent', 50), 75);
  assert.equal(count('radii-absent', 64), 51);
});

test('Misplaced fix', () => {
  const track = milton();
  const i = at(track, '2024-10-07 18:00');
  const moved = set(track, '2024-10-07 18:00', 'latitudeDeg', valuesAt(track, i).latitudeDeg! + 10);
  const found = only(moved, 'storm-motion');
  assert.deepEqual(found.map(iso), ['2024-10-07 18:00', '2024-10-08 00:00']);
  assert.match(found[0]!.reason, /2024-10-07 12:00/);
});

test('Ordinary motion', () => {
  for (const track of [milton(), onlyTrack(ALBERTO), beryl()]) assert.deepEqual(only(track, 'storm-motion'), []);
});
