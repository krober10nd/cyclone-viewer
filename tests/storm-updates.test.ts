import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustToObservations,
  compareFits,
  compareObservationSets,
  mergeFixes,
  mergeObservations,
  readBestTrackFile,
  readCustomFile,
  readObservations,
  untilMoment,
  writeBestTrack,
  writeCustomFile,
  type Observations,
} from '../src/core/index.ts';
import { milton, readText, storm, utc } from './helpers.ts';

const dorian = storm('dorian-2019');
const fitTo = (stations: Observations) => adjustToObservations(dorian.track, { stations, satellites: dorian.satellites }, { check: false });
const without = (gone: (name: string, time: number) => boolean): Observations => ({ ...dorian.stations, readings: dorian.stations.readings.filter((r) => !gone(r.station, r.time)) });

test('Second file of a buoy', () => {
  const file = (...rows: string[]) => readObservations(['station,datetime_utc,latitude,longitude,sea_level_pressure_hpa', ...rows].join('\n'));
  const first = file('A,2019-09-06 00:00,34,-76,1000', 'A,2019-09-06 01:00,34,-76,999', 'B,2019-09-06 01:00,33,-76,1001');
  const second = file('A,2019-09-06 01:00,34,-76,997', 'A,2019-09-06 02:00,34,-76,995', 'B,2019-09-06 02:00,33,-76,1002');
  const now = mergeObservations([first, second]);
  const d = compareObservationSets({ stations: first }, { stations: now });
  assert.deepEqual([...d.added], [['A', 1], ['B', 1]]);
  assert.deepEqual([d.changed, d.removed], [['A@2019-09-06T01:00'], []]);
  assert.deepEqual(now.readings.map((r) => r.pressureHpa), [1000, 997, 995, 1001, 1002]);
  assert.deepEqual(compareObservationSets({ stations: now }, { stations: first }).removed.length, 2);
  // The same passes twice are the same passes.
  const fixes = dorian.satellites!;
  assert.equal(mergeFixes([fixes, fixes]).passes.length, fixes.passes.length);
  assert.equal(compareObservationSets({ satellites: fixes }, { satellites: mergeFixes([fixes, fixes]) }).added.size, 0);
});

const whole = fitTo(dorian.stations);

test('Buoy that changes the storm', () => {
  const earlier = fitTo(without((name) => name === '41025' || name === '41064'));
  const { meaningful, changes } = compareFits(earlier.values, whole.values);
  assert.equal(meaningful, true);
  assert.ok(changes.length > 5);
  for (let i = 1; i < changes.length; i++) assert.ok(changes[i]!.score <= changes[i - 1]!.score);
  const top = changes[0]!;
  const old = earlier.values.find((v) => v.time === top.time && v.quantity === top.quantity)!;
  assert.ok(Math.abs(top.to - old.to) > old.uncertainty);
});

test('Reading that changes nothing', () => {
  const earlier = fitTo(without((name, time) => name === '41004' && time === utc('2019-09-05 06:00')));
  const { meaningful, changes } = compareFits(earlier.values, whole.values);
  assert.equal(meaningful, false);
  assert.ok(changes.every((c) => c.score <= 1));
  assert.deepEqual(compareFits(whole.values, whole.values), { meaningful: false, changes: [] });
});

test('Track that runs ahead', () => {
  const best = milton();
  const moment = utc('2024-10-08 12:00');
  const cut = untilMoment(best, moment);
  assert.equal(cut.removed, best.fixes.filter((f) => f.time > moment).length);
  assert.ok(cut.removed > 0);
  const text = writeBestTrack(cut.track).text;
  const original = new Set(readText('data/bal142024.dat.txt').split(/\r?\n/).map((l) => l.trimEnd()));
  const lines = text.trimEnd().split(/\r?\n/);
  for (const line of lines) assert.ok(original.has(line.trimEnd()), line);
  assert.equal(readBestTrackFile(text).tracks[0]!.fixes.at(-1)!.time, moment);

  const custom = dorian.track as ReturnType<typeof readCustomFile>['track'];
  const half = untilMoment(custom, utc('2019-09-06 00:00'));
  const again = readCustomFile(writeCustomFile(half.track)).track;
  assert.deepEqual(again.fixes.map((f) => [f.time, f.original]), half.track.fixes.map((f) => [f.time, f.original]));
  assert.equal(untilMoment(best, utc('2030-01-01 00:00')).track, best);
});
