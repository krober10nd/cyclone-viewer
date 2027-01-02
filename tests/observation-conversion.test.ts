import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertWind, factorFromPeak, readAirportReports, readObservations } from '../src/core/index.ts';
import { near, readText } from './helpers.ts';

const one = (columns: string, values: string) =>
  convertWind(readObservations(`station,datetime_utc,latitude,longitude,wind_speed_mps,wind_from_direction_deg${columns}\nA,2019-09-06 12:00,34,-76,20,90${values}\n`).readings[0]!)!;

test('Buoy with its anemometer at 5 m', () => {
  const w = one(',anemometer_height_m', ',5');
  near(w.heightFactor, Math.log(10_000) / Math.log(5_000), 1e-12);
  near(w.heightFactor, 1.08, 0.005);
  near(w.speedMps, 21.6, 0.05);
  assert.deepEqual([w.measuredMps, w.fromDeg, w.unused], [20, 90, null]);
  // Without a height it is shown as it was measured.
  assert.match(one('', '').unused!, /height/);
  assert.equal(one('', '').speedMps, 20);
});

test('Airport', () => {
  const airport = readAirportReports(readText('data/observations/dorian-2019-airports.csv')).readings.find((r) => r.wind !== null)!;
  const w = convertWind(airport)!;
  assert.deepEqual([w.heightFactor, w.averagingFactor, w.averagingMinutes], [1, 1, 2]);
  assert.match(w.unused!, /land/);
});

test('Mean over 8 minutes', () => {
  for (const minutes of [2, 8, 10]) assert.equal(one(',anemometer_height_m,wind_averaging_minutes', `,10,${minutes}`).speedMps, 20);
});

test('Highest minute within ten', () => {
  const w = one(',anemometer_height_m,wind_averaging_minutes,wind_highest_within_minutes', ',10,1,10');
  assert.equal(w.highest, true);
  near(w.speedMps, 20 / 1.05, 1e-9);
  // The factors at sea in table 1.1 of the guidance, and one between two of them.
  for (const [minutes, factor] of [[0.05, 1.23], [1, 1.05], [2, 1.02], [3, 1], [10, 1]] as const) near(1 / factorFromPeak(minutes), factor, 1e-12);
  assert.ok(factorFromPeak(0.5) > 1 / 1.23 && factorFromPeak(0.5) < 1 / 1.05);
  assert.ok(Number.isNaN(factorFromPeak(60)));
});

test('a land station below 10 m is not raised with the law of the sea', () => {
  const r = readObservations('station,datetime_utc,latitude,longitude,wind_speed_mps,wind_from_direction_deg,anemometer_height_m\nA,2019-09-06 12:00,34,-76,20,90,5\n').readings[0]!;
  assert.equal(convertWind({ ...r, onLand: true })!.speedMps, 20);
});
