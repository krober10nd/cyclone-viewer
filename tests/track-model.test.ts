import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  editTrack,
  listChanges,
  MPS_PER_KNOT,
  nauticalMilesToMetres,
  normalizeLongitude,
  QUADRANTS,
  QUANTITIES,
  radiiOf,
  radiusQuantity,
  readBestTrackFile,
  readCustomFile,
  revertOrigin,
  revertQuantity,
  THRESHOLDS_KT,
  valuesAt,
} from '../src/core/index.ts';
import { at, beryl, csv, milton, near, nm, onlyTrack, OTTO, row } from './helpers.ts';

test('Best track with three thresholds', () => {
  const track = milton();
  assert.equal(track.fixes.length, 28);
  const values = valuesAt(track, at(track, '2024-10-07 18:00'));
  assert.deepEqual(
    THRESHOLDS_KT.map((t) => radiiOf(values, t)?.map((r) => r! / 1852)),
    [
      [70, 70, 70, 70],
      [30, 35, 35, 40],
      [20, 25, 25, 20],
    ],
  );
});

test('Forecast file with many techniques', () => {
  const { tracks } = readBestTrackFile(OTTO);
  assert.equal(tracks.length, 765);
  assert.equal(tracks.reduce((n, t) => n + t.fixes.length, 0), 8329);
});

test('Pressure given as zero', () => {
  const track = milton();
  assert.equal(track.fixes[0]!.time, Date.UTC(2024, 9, 4));
  assert.equal(valuesAt(track, 0).centralPressureHpa, null);
});

test('Threshold reached in some quadrants only', () => {
  const track = milton();
  const values = valuesAt(track, at(track, '2024-10-07 00:00')); // 64 knots: 0, 20, 20, 0
  assert.deepEqual(radiiOf(values, 64), [0, 37040, 37040, 0]);
});

test('Quadrant left blank', () => {
  const track = onlyTrack(row({ 14: '60', 15: '', 16: '40', 17: '50' }));
  assert.deepEqual(radiiOf(valuesAt(track, 0), 34), [nm(60), null, nm(40), nm(50)]);
});

test('Threshold with no radii', () => {
  for (const empty of ['0', '']) {
    const track = onlyTrack(row({ 14: empty, 15: empty, 16: empty, 17: empty }));
    assert.equal(radiiOf(valuesAt(track, 0), 34), null);
  }
});

test('Milton near peak intensity', () => {
  const track = milton();
  const values = valuesAt(track, at(track, '2024-10-07 18:00'));
  assert.equal(values.maxWindMps!.toFixed(2), '77.17');
  assert.equal(values.centralPressureHpa, 909);
  assert.equal(values.maxWindRadiusM, 9260);
});

test('conversion factors are exact', () => {
  assert.equal(MPS_PER_KNOT, 1852 / 3600);
  assert.equal(nauticalMilesToMetres(1), 1852);
});

test('Longitude measured eastward to 360', () => {
  const { track } = readCustomFile(csv('lat,lon,datetime_utc', '20,280,2024-01-01 00:00'));
  assert.equal(valuesAt(track, 0).longitudeDeg, -80);
});

test('longitudes at and beyond the ends of the range', () => {
  assert.deepEqual([-180, 179.9, 180, 360].map(normalizeLongitude), [-180, 179.9, -180, 0]);
  for (const bad of [-180.1, 360.1, NaN]) assert.throws(() => normalizeLongitude(bad), RangeError);
});

test('Best track from a United States agency', () => {
  assert.equal(milton().windAveragingMinutes, 1);
});

test('best track from another basin has no assumed averaging period', () => {
  assert.equal(onlyTrack(row({ 1: 'WP' })).windAveragingMinutes, null);
});

test('Custom track with no stated period', () => {
  assert.equal(beryl().windAveragingMinutes, null);
  assert.equal(beryl({ windAveragingMinutes: 10 }).windAveragingMinutes, 10);
});

const manual = { origin: 'manual', reason: 'test' } as const;

test('Revert one edit', () => {
  const track = beryl();
  const fixIndex = track.fixes.findIndex((f) => f.original.maxWindMps! > 74);
  const original = valuesAt(track, fixIndex).maxWindMps;
  const edited = editTrack(track, { fixIndex, quantity: 'maxWindMps', value: 50, ...manual });
  assert.equal(valuesAt(edited, fixIndex).maxWindMps, 50);
  assert.equal(listChanges(edited)[0]!.original, original);
  const reverted = revertQuantity(edited, fixIndex, 'maxWindMps');
  assert.equal(valuesAt(reverted, fixIndex).maxWindMps, original);
  assert.deepEqual(listChanges(reverted), []);
});

test('Wind edited, pressure kept', () => {
  const track = beryl();
  const fixIndex = track.fixes.findIndex((f) => f.original.centralPressureHpa === 935);
  const edited = editTrack(track, { fixIndex, quantity: 'maxWindMps', value: 50, ...manual });
  assert.equal(valuesAt(edited, fixIndex).centralPressureHpa, 935);
});

test('editing any quantity leaves all others unchanged', () => {
  const track = milton();
  const fixIndex = at(track, '2024-10-09 18:00');
  const before = track.fixes.map((_, i) => valuesAt(track, i));
  for (const quantity of QUANTITIES) {
    const edited = editTrack(track, { fixIndex, quantity, value: 12.5, ...manual });
    edited.fixes.forEach((_, i) => {
      const expected = i === fixIndex ? { ...before[i], [quantity]: 12.5 } : before[i];
      assert.deepEqual(valuesAt(edited, i), expected);
    });
  }
  assert.deepEqual(track.edits, []);
});

test('Manual and calculated edits together', () => {
  const start = milton();
  const fixIndex = at(start, '2024-10-09 18:00');
  let track = editTrack(start, { fixIndex, quantity: 'maxWindMps', value: 50, ...manual });
  track = editTrack(track, {
    fixIndex,
    quantity: 'maxWindRadiusM',
    value: 25_000,
    origin: 'calculation',
    reason: 'fit to stations',
    uncertainty: 3000,
  });
  assert.deepEqual(
    listChanges(track).map((c) => [c.quantity, c.edit.origin, c.edit.uncertainty]),
    [
      ['maxWindMps', 'manual', null],
      ['maxWindRadiusM', 'calculation', 3000],
    ],
  );
  const kept = revertOrigin(track, 'calculation');
  assert.equal(valuesAt(kept, fixIndex).maxWindMps, 50);
  assert.equal(valuesAt(kept, fixIndex).maxWindRadiusM, start.fixes[fixIndex]!.original.maxWindRadiusM);
});

test('reverting a calculation restores an earlier manual edit of the same quantity', () => {
  let track = editTrack(milton(), { fixIndex: 3, quantity: 'maxWindMps', value: 20, ...manual });
  track = editTrack(track, { fixIndex: 3, quantity: 'maxWindMps', value: 30, origin: 'calculation', reason: '' });
  assert.equal(valuesAt(revertOrigin(track, 'calculation'), 3).maxWindMps, 20);
});

test('impossible edits are refused', () => {
  const track = milton();
  const edit = (quantity: (typeof QUANTITIES)[number], value: number | null, fixIndex = 0) => () =>
    editTrack(track, { fixIndex, quantity, value, ...manual });
  assert.throws(edit('latitudeDeg', 91), RangeError);
  assert.throws(edit('latitudeDeg', null), RangeError);
  assert.throws(edit('maxWindMps', -1), RangeError);
  assert.throws(edit('maxWindMps', NaN), RangeError);
  assert.throws(edit('maxWindMps', 1, 28), RangeError);
});

test('radius names cover every threshold and quadrant', () => {
  const names = THRESHOLDS_KT.flatMap((t) => QUADRANTS.map((q) => radiusQuantity(t, q)));
  assert.equal(new Set(names).size, 12);
  near(QUANTITIES.length, 20, 0);
});
