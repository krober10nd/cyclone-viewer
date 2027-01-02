import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareWithObservations, factorTo10M, readAirportReports, readObservations, readSatelliteFixes } from '../src/core/index.ts';
import { csv, kt, near, nm, readText, storm, utc } from './helpers.ts';

const HEADER = 'station,latitude,longitude,anemometer_height_m,datetime_utc,wind_from_direction_deg,wind_speed_mps,gust_mps,sea_level_pressure_hpa';
const HELENE = readText('data/observations/helene-2024-fixes.dat');
const pass = (text: string, type: string, time: string) => {
  const found = readSatelliteFixes(text).passes.find((p) => p.type === type && p.time === utc(time));
  assert.ok(found, `no ${type} pass at ${time}`);
  return found;
};

test('Buoys in Hurricane Dorian', () => {
  const { readings } = storm('dorian-2019').stations;
  assert.equal(readings.length, 194);
  assert.equal(new Set(readings.map((r) => r.station)).size, 5);
  const pressures = readings.filter((r) => r.station === '41004').map((r) => r.pressureHpa!);
  assert.equal(Math.min(...pressures), 959.2);
});

test('Wind without a direction column', () => {
  const text = csv('station,latitude,longitude,datetime_utc,wind_speed_mps', 'A,30,-80,2019-09-05 00:00,12');
  assert.throws(() => readObservations(text), /wind_from_direction_deg/);
  assert.throws(() => readObservations(csv('station,latitude,longitude,datetime_utc', 'A,30,-80,2019-09-05 00:00')), /neither/);
  assert.throws(() => readObservations(csv('station,latitude,datetime_utc', 'A,30,2019-09-05 00:00')), /longitude/);
  const both = csv(`${HEADER},wind_speed_kt`, 'A,30,-80,5,2019-09-05 00:00,90,10,12,1000,20');
  assert.throws(() => readObservations(both), /wind_speed_mps and wind_speed_kt/);
});

test('One station twice at one time', () => {
  const text = csv(HEADER, 'A,30,-80,5,2019-09-05 00:00,90,10,12,1000', 'B,30,-80,5,2019-09-05 00:00,90,10,12,1000', 'A,30,-80,5,2019-09-05 00:00,91,10,12,1000');
  assert.throws(() => readObservations(text), /line 4 .* line 2/);
});

test('Codes for missing values', () => {
  const { readings, leftOut } = readObservations(
    csv(HEADER, 'A,30,-80,5,2019-09-05 00:00,999,99,99,9999', 'A,30,-80,5,2019-09-05 01:00,90,10,12,9999', 'A,30,-80,5,2019-09-05 02:00,,,,1001'),
  );
  assert.deepEqual(leftOut.map((l) => [l.line, l.what]), [[2, 'pressure'], [2, 'wind'], [3, 'pressure']]);
  assert.equal(readings[1]!.wind!.speedMps, 10);
  assert.equal(readings[2]!.pressureHpa, 1001);
});

test('Record that stopped', () => {
  const { readings, leftOut } = storm('dorian-2019').stations;
  const found = leftOut.filter((l) => l.reason.includes('repeats'));
  assert.equal(found.length, 1);
  assert.equal(found[0]!.station, '41037');
  const reading = readings.find((r) => r.station === '41037' && r.time === utc('2019-09-06 05:08'))!;
  assert.equal(reading.wind, null);
  assert.equal(reading.pressureHpa, 961.1);
});

test('Instrument on an oil platform', () => {
  // By hand: ln(10 / 0.001) = 9.2103 and ln(122 / 0.001) = 11.7118, so the factor is 0.78642.
  near(51 * factorTo10M(122), 40.1, 0.05);
  // And ln(5 / 0.001) = 8.5172.
  near(factorTo10M(5), 9.2103 / 8.5172, 1e-4);
  const ike = compareWithObservations(storm('ike-2008').track, { stations: storm('ike-2008').stations });
  near(ike.sources.find((s) => s.name === '42361')!.strongestWindMps!.observed, 40.1, 0.05);
});

test('Height not given', () => {
  const { track, stations } = storm('dorian-2019');
  const readings = stations.readings.map((r) => ({ ...r, heightM: null }));
  const without = compareWithObservations(track, { stations: { ...stations, readings } });
  assert.ok(without.sources.every((s) => s.winds === 0 && s.pressures > 0));
  assert.equal(without.leftOut.filter((l) => l.reason.includes('height')).length, 127);
  const given = compareWithObservations(track, { stations: { ...stations, readings } }, { anemometerHeightM: 5 });
  near(given.overall.windMps, compareWithObservations(track, { stations }).overall.windMps!, 1e-9);
});

test('Radar pass over Hurricane Helene', () => {
  const { sensor, values } = pass(HELENE, 'RS2', '2024-09-26 23:38');
  assert.equal(sensor.averagingMinutes, 1);
  const wind = values.find((v) => v.kind === 'max-wind');
  near(wind?.kind === 'max-wind' ? wind.speedMps : null, kt(115), 1e-9);
  const ring = values.find((v) => v.kind === 'max-wind-radius');
  near(ring?.kind === 'max-wind-radius' ? ring.radiusM : null, nm(18), 1e-9);
  const radii = (threshold: number) =>
    values.flatMap((v) => (v.kind === 'radius' && v.thresholdKt === threshold ? [[v.quadrant, Math.round(v.radiusM / 1852)]] : []));
  assert.deepEqual(radii(64), [[0, 61], [1, 77], [2, 54], [3, 34]]);
  assert.deepEqual(radii(50), [[0, 79], [2, 79], [3, 71]]);
  assert.deepEqual(radii(34), []);
});

test('Radiometer row from the product description', () => {
  // SMOS Wind Data Service, product description document: Hurricane Igor, 2010.
  const row = 'AL, 11, 201009100732,  30, SMOS,        IR,  , 1602N,  2910W,      , 1,  38, 1,     ,  ,     ,  34, NEQ,    0,    0,    0,  113,';
  const { passes, leftOut } = readSatelliteFixes(row);
  assert.deepEqual(leftOut, []);
  assert.equal(passes[0]!.sensor.averagingMinutes, 10);
  const radii = passes[0]!.values.filter((v) => v.kind === 'radius');
  assert.deepEqual(radii, [{ kind: 'radius', thresholdKt: 34, quadrant: 3, radiusM: nm(113) }]);
});

test('Temperature sounder', () => {
  const { passes, leftOut } = readSatelliteFixes(HELENE);
  assert.equal(leftOut.filter((l) => l.type === 'AMSU').length, 37);
  assert.ok(passes.every((p) => p.type !== 'AMSU'));
  assert.equal(readSatelliteFixes(HELENE.replaceAll('AMSU', 'DVTS')).passes.length, passes.length);
});

test('Radius cut off by the coast', () => {
  const { values } = pass(HELENE, 'ASCT', '2024-09-25 15:35');
  assert.deepEqual(values, [{ kind: 'radius', thresholdKt: 34, quadrant: 0, radiusM: nm(240) }]);
  const poor = HELENE.split('\n').find((r) => r.includes('202409250307'))!.replace(', 2, , , , KNHC', ', 3, , , , KNHC');
  assert.match(readSatelliteFixes(poor).leftOut[0]!.reason, /poor/);
});

test('Scatterometer in strong wind', () => {
  const row = HELENE.split('\n').find((r) => r.includes('202409250307'))!;
  const { passes, leftOut } = readSatelliteFixes(row.replace(' 34, NEQ', ' 50, NEQ'));
  assert.deepEqual(passes, []);
  assert.match(leftOut[0]!.reason, /50 knots is beyond/);
});

test('a file that is not a fix file is refused', () => {
  assert.throws(() => readSatelliteFixes('hello, world'), /line 1 is not a fix row/);
  assert.throws(() => readSatelliteFixes('\n'), /empty/);
  assert.throws(() => readSatelliteFixes(HELENE.replace('125, 195', '125, x95')), /"x95"/);
});

const airports = readAirportReports(readText('data/observations/dorian-2019-airports.csv'));

test('Airports in Hurricane Dorian', () => {
  assert.equal(airports.readings.length, 43);
  assert.deepEqual([...new Set(airports.readings.map((r) => r.station))], ['HSE', 'ILM', 'MRH']);
  assert.ok(airports.readings.every((r) => r.onLand && r.heightM === 10));
  assert.ok(storm('dorian-2019').stations.readings.every((r) => !r.onLand));
});

test('Wind at an airport', () => {
  const { sources, leftOut } = compareWithObservations(storm('dorian-2019').track, { stations: airports });
  assert.equal(sources.length, 3);
  assert.ok(sources.every((s) => s.pressures > 0 && s.winds === 0));
  assert.ok(leftOut.some((l) => 'what' in l && l.what === 'wind' && l.reason.includes('on land')));
});

test('Report without a position', () => {
  assert.throws(() => readAirportReports('station,valid,drct,sknt,mslp\nHSE,2019-09-06 12:00,90,50,960\n'), /no column lon, lat/);
});

test('Discard one reading', () => {
  const { track, stations } = storm('dorian-2019');
  const count = (discard: string[]) => compareWithObservations(track, { stations }, { discard });
  const [all, fewer] = [count([]), count(['41004@2019-09-05T12:00'])];
  const of = (c: typeof all): number => c.sources.find((s) => s.name === '41004')!.pressures;
  assert.equal(of(fewer), of(all) - 1);
  const discarded = fewer.leftOut.filter((l) => l.reason === 'discarded by the user');
  assert.ok(discarded.length > 0 && discarded.every((l) => 'station' in l && l.station === '41004' && l.time === utc('2019-09-05 12:00')));
});

test('Discard a station', () => {
  const { track, stations } = storm('dorian-2019');
  assert.deepEqual(compareWithObservations(track, { stations }, { discard: ['41004'] }).sources.map((s) => s.name), ['41013', '41025', '41037', '41064']);
});
