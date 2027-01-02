import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptedNames,
  composeCustomFile,
  editTrack,
  listChanges,
  QUANTITIES,
  readBestTrackFile,
  readCustomFile,
  valuesAt,
  writeCustomFile,
} from '../src/core/index.ts';
import { BERYL, beryl, csv, milton, near, nm, OTTO, refusal } from './helpers.ts';

const TIMES = 'datetime_utc';
const one = (header: string, line: string) =>
  valuesAt(readCustomFile(csv(`latitude,longitude,${TIMES},${header}`, `20,-60,2024-01-01 00:00:00,${line}`)).track, 0);
const manual = { origin: 'manual', reason: 'test' } as const;

test('Radius column before the wind column', () => {
  const v = one('radius_of_maximum_winds_m,wind_speed', '20000,30');
  assert.equal(v.maxWindMps, 30);
  assert.equal(v.maxWindRadiusM, 20000);
});

test('Required column not recognized', () => {
  const error = refusal(csv('y,lon,datetime_utc', '20,-60,2024-01-01 00:00'), 'missing-column');
  assert.match(error.message, /latitude, lat/);
  assert.match(error.message, /y, lon, datetime_utc/);
});

test('Wind in knots', () => {
  assert.equal(one('maximum_sustained_wind_kt', '100').maxWindMps!.toFixed(2), '51.44');
});

test('Documented short name', () => {
  const v = one('r34_ne,r34_se,r34_sw,r34_nw', '74080,0,0,0');
  assert.equal(v.windRadius34neM, 74080);
  assert.equal(v.windRadius34seM, 0);
});

test('every unit ending is applied, and case is ignored', () => {
  near(one('RMW_nm', '10').maxWindRadiusM, nm(10), 1e-9);
  near(one('radius_of_maximum_winds_km', '10').maxWindRadiusM, 10_000, 1e-9);
  assert.equal(one('Minimum_Pressure_hPa', '950').centralPressureHpa, 950);
  assert.equal(one('environmental_pressure_hpa', '1009').outerPressureHpa, 1009);
});

test('every accepted name leads back to its quantity', () => {
  for (const quantity of QUANTITIES.slice(2)) {
    for (const name of acceptedNames(quantity)) assert.ok(one(name, '40')[quantity]! > 0, name);
  }
});

test('a name that only contains a known name is not used, and is reported', () => {
  const text = csv('lat,lon,datetime_utc,speed,wind_speed_error', '20,-60,2024-01-01 00:00,7,2');
  const { track, unusedColumns } = readCustomFile(text);
  assert.equal(valuesAt(track, 0).maxWindMps, null);
  assert.deepEqual(unusedColumns, ['speed', 'wind_speed_error']);
});

/** Beryl as the 2025 version wrote it after one wind was edited: old column kept, new one added. */
function exported2025(edited: number, line: number): string {
  return BERYL.trimEnd()
    .split('\n')
    .map((text, i) => {
      const wind = text.split(',')[8]!;
      return i === 0 ? `${text},id,wind_speed,mslp` : `${text},${i - 1},${i === line ? edited : wind},${text.split(',')[9]}`;
    })
    .join('\n');
}
const peak = BERYL.split('\n').findIndex((line) => line.includes(',74.59'));

test('Edited file exported by the 2025 application', () => {
  const text = exported2025(50, peak);
  const error = refusal(text, 'conflicting-columns');
  assert.deepEqual(error.columns, ['maximum_sustained_wind_mps', 'wind_speed']);
  assert.equal(error.line, peak + 1);
  assert.equal(error.quantity, 'maxWindMps');

  const { track } = readCustomFile(text, { chooseColumns: { maxWindMps: 'wind_speed' } });
  assert.equal(valuesAt(track, peak - 1).maxWindMps, 50);
  const changes = listChanges(track);
  assert.equal(changes.length, 1);
  assert.equal(changes[0]!.edit.origin, 'column-choice');
  assert.equal(changes[0]!.original!.toFixed(2), '74.59');
});

test('File written after a column was chosen', () => {
  const chosen = readCustomFile(exported2025(50, peak), { chooseColumns: { maxWindMps: 'wind_speed' } }).track;
  const again = readCustomFile(writeCustomFile(chosen)).track;
  assert.equal(valuesAt(again, peak - 1).maxWindMps, 50);
});

test('an unedited export with both columns needs no choice', () => {
  assert.equal(readCustomFile(exported2025(0, -1)).track.fixes.length, 121);
});

test('Best track exported by the 2025 application', () => {
  const header =
    'storm_id,storm_name,model,datetime,forecast_hour,latitude,longitude,wind_speed,mslp,' +
    'radius_of_maximum_winds_m,year_utc,month_utc,day_utc,hour_utc,minute_utc';
  const text = csv(header, 'AL142024,MILTON,BEST,2024100400,0,21.7,-91.3,77.17,909,342620,2024,10,7,18,0');
  assert.match(refusal(text, 'faulty-2025-export').message, /gusts as the radius of maximum winds/);
  assert.equal(readCustomFile(text.replace(',342620,', ',,')).track.fixes.length, 1);
});

test('No time columns', () => {
  assert.match(refusal(csv('lat,lon', '20,-60'), 'no-times').message, /every row needs a time/);
});

test('Repeated time', () => {
  const text = csv('lat,lon,datetime_utc', '20,-60,2024-01-01 00:00', '21,-61,2024-01-01 00:00');
  assert.match(refusal(text, 'repeated-time').message, /lines 2 and 3/);
});

test('Two time sources disagree', () => {
  const text = csv(
    'lat,lon,datetime_utc,year_utc,month_utc,day_utc,hour_utc',
    '20,-60,2024-01-01 00:00,2024,1,1,0',
    '20,-60,2024-01-01 03:00,2024,1,1,6',
  );
  assert.equal(refusal(text, 'conflicting-times').line, 3);
});

test('times are read from separate columns, and impossible ones are refused', () => {
  const parts = (line: string) => csv('lat,lon,year_utc,month_utc,day_utc,hour_utc,minute_utc', `20,-60,${line}`);
  assert.equal(readCustomFile(parts('2024,10,7,18,30')).track.fixes[0]!.time, Date.UTC(2024, 9, 7, 18, 30));
  for (const bad of ['2024,13,1,0,0', '2023,2,29,0,0', '2024,1,1,24,0', '2024,1,,0,0']) refusal(parts(bad), 'bad-time');
  for (const bad of ['01/02/2024 00:00', '2024-01-01 00:00+05:00', '2024-01-01']) {
    refusal(csv('lat,lon,datetime_utc', `20,-60,${bad}`), 'bad-time');
  }
});

test('unreadable values are refused with their line, and blanks are missing', () => {
  const file = (line: string) => csv('lat,lon,datetime_utc,wind_speed', `${line}`);
  for (const line of ['20,-60,2024-01-01 00:00,fast', '95,-60,2024-01-01 00:00,1', ',-60,2024-01-01 00:00,1', '20,-60,2024-01-01 00:00,-1', '20,-60,2024-01-01 00:00']) {
    assert.equal(refusal(file(line), 'bad-value').line, 2);
  }
  for (const blank of ['', 'NaN', 'NA']) assert.equal(one('wind_speed', blank).maxWindMps, null);
  refusal('', 'empty');
  refusal(csv('lat,lon,datetime_utc'), 'empty');
  refusal(csv('lat,LAT,lon,datetime_utc', '1,1,1,2024-01-01 00:00'), 'repeated-column');
});

test('Edited wind survives a round trip', () => {
  const track = beryl();
  const fixIndex = peak - 1;
  assert.equal(valuesAt(track, fixIndex).maxWindMps!.toFixed(2), '74.59');
  const text = writeCustomFile(editTrack(track, { fixIndex, quantity: 'maxWindMps', value: 50, ...manual }));
  assert.equal(valuesAt(readCustomFile(text).track, fixIndex).maxWindMps, 50);
  const before = BERYL.split('\n').map((l) => l.split(','));
  const after = text.split('\n').map((l) => l.split(','));
  assert.equal(after[0]!.length, 18);
  const changed = before.flatMap((cells, i) => cells.flatMap((c, j) => (c === after[i]![j] ? [] : [[i, j]])));
  assert.deepEqual(changed, [[peak, 8]]);
});

test('unedited files return unchanged, with quotes, line endings and blank lines', () => {
  const quoted = '\uFEFF"name",lat,lon,datetime_utc,note\r\n"A ""B"", C",20,-60,2024-01-01 00:00,"two\nlines"\r\n\r\n';
  for (const text of [BERYL, BERYL.trimEnd(), BERYL.replaceAll('\n', '\r\n'), quoted]) {
    assert.equal(writeCustomFile(readCustomFile(text).track), text);
  }
  assert.equal(readCustomFile(quoted).track.identity.name, 'A "B", C');
});

test('File that counts longitude to 360', () => {
  const text = csv('lat,lon,datetime_utc', '20,280,2024-01-01 00:00', '20,281.5,2024-01-01 06:00');
  const track = editTrack(readCustomFile(text).track, { fixIndex: 1, quantity: 'longitudeDeg', value: -81, ...manual });
  assert.equal(writeCustomFile(track), text.replace('281.5', '279'));
});

test('edits are written in the unit of the column, and new quantities get a column', () => {
  const text = csv('lat,lon,datetime_utc,maximum_sustained_wind_kt', '20,-60,2024-01-01 00:00,90', '21,-61,2024-01-01 06:00,95');
  let track = readCustomFile(text).track;
  track = editTrack(track, { fixIndex: 0, quantity: 'maxWindMps', value: (100 * 1852) / 3600, ...manual });
  track = editTrack(track, { fixIndex: 1, quantity: 'maxWindRadiusM', value: 25000, ...manual });
  assert.equal(
    writeCustomFile(track),
    csv(
      'lat,lon,datetime_utc,maximum_sustained_wind_kt,radius_of_maximum_winds_m',
      '20,-60,2024-01-01 00:00,100,',
      '21,-61,2024-01-01 06:00,95,25000',
    ),
  );
});

test('Milton as a custom file', () => {
  const source = milton();
  const text = composeCustomFile(source);
  const [header, ...rows] = text.trimEnd().split('\n').map((l) => l.split(','));
  assert.equal(rows.length, 28);
  assert.equal(header!.filter((h) => /^radius_of_(34|50|64)_kt_winds_/.test(h)).length, 12);
  const pressure = header!.indexOf('minimum_pressure_hpa');
  assert.deepEqual(rows.map((r) => r[pressure] === ''), rows.map((_, i) => i < 4));

  const { track, unusedColumns } = readCustomFile(text);
  assert.deepEqual(unusedColumns, []);
  source.fixes.forEach((fix, i) => {
    assert.equal(track.fixes[i]!.time, fix.time);
    const expected = valuesAt(source, i);
    const actual = valuesAt(track, i);
    for (const q of QUANTITIES) {
      if (expected[q] === null) assert.equal(actual[q], null, q);
      else near(actual[q], expected[q]!, 1e-6);
    }
  });
});

test('a forecast as a custom file names its technique and start', () => {
  const track = readBestTrackFile(OTTO).tracks.find((t) => t.identity.technique === 'OFCL')!;
  const [header, first] = composeCustomFile(track).split('\n');
  assert.match(header!, /^name,technique,start_time_utc,datetime_utc,/);
  assert.match(first!, /^[A-Z]*,OFCL,2004-11-/);
});

test('a zero that cannot be a measurement is missing', () => {
  const v = one('wind_speed,mslp,environmental_pressure_hpa,rmw,roci', '0,0,0,0,0');
  for (const q of ['maxWindMps', 'centralPressureHpa', 'outerPressureHpa', 'maxWindRadiusM', 'outerRadiusM'] as const) {
    assert.equal(v[q], null, q);
  }
});
