import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  composeBestTrack,
  editTrack,
  exportSymmetricForcing,
  ForcingError,
  MPS_PER_KNOT,
  readBestTrackFile,
  readCustomFile,
  readSymmetricForcing,
  selectFixes,
  valuesAt,
  type AdcircFix,
  type ForcingProblem,
  type NoticeKind,
  type Quantity,
  type SymmetricOptions,
  type Track,
} from '../src/core/index.ts';
import { ALBERTO, at, beryl, csv, kt, MILTON, milton, near, nm, onlyTrack, OTTO, readText, row } from './helpers.ts';

const time = (text: string): number => Date.parse(`${text.replace(' ', 'T')}:00Z`);
const period = (start: string, end: string): SymmetricOptions => ({ start: time(start), end: time(end) });
const show = (fix: { time: number } | undefined): string => new Date(fix!.time).toISOString().slice(0, 16).replace('T', ' ');
const set = <S>(track: Track<S>, when: string, quantity: Quantity, value: number | null): Track<S> =>
  editTrack(track, { fixIndex: at(track, when), quantity, value, origin: 'manual', reason: 'test' });

function refused(track: Track, problem: ForcingProblem, options?: SymmetricOptions): ForcingError {
  let caught: unknown;
  try {
    exportSymmetricForcing(track, options);
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof ForcingError, `not refused: ${caught}`);
  assert.equal(caught.problem, problem, caught.message);
  return caught;
}
const kinds = (track: Track, options?: SymmetricOptions): NoticeKind[] =>
  exportSymmetricForcing(track, options).notices.map((n) => n.kind);

/** A custom track with a sound fix at each time. */
const at6 = (...times: string[]): Track =>
  readCustomFile(
    csv('lat,lon,datetime_utc,wind_speed,mslp,rmw', ...times.map((t, i) => `${20 + i},${-60 - i},${t},40,970,30000`)),
    { windAveragingMinutes: 1 },
  ).track;

const USUAL = period('2024-10-05 00:00', '2024-10-10 12:00');

test('Milton from 5 to 10 October', () => {
  const { fixes, notices } = exportSymmetricForcing(milton(), period('2024-10-05 06:00', '2024-10-10 12:00'));
  assert.equal(show(fixes[0]), '2024-10-05 00:00');
  assert.equal(show(fixes.at(-1)), '2024-10-10 18:00');
  assert.equal(fixes.length, 24);
  assert.deepEqual(notices, []);
});

test('Start exactly on the first usable fix', () => {
  assert.equal(show(exportSymmetricForcing(milton(), USUAL).fixes[0]), '2024-10-05 00:00');
  // One hour into the first interval, the fix before is needed.
  assert.equal(refused(milton(), 'unfit', period('2024-10-04 23:00', '2024-10-10 12:00')).findings.length, 1);
});

test('a sound fix before the start is kept even if the start is on a fix', () => {
  const { fixes } = exportSymmetricForcing(milton(), period('2024-10-06 00:00', '2024-10-09 00:00'));
  assert.equal(show(fixes[0]), '2024-10-05 18:00');
  assert.equal(show(fixes.at(-1)), '2024-10-09 06:00');
});

test('Run longer than the track', () => {
  assert.match(refused(milton(), 'coverage', period('2024-10-05 00:00', '2024-10-20 00:00')).message, /2024-10-10 18:00/);
  assert.match(refused(milton(), 'coverage', period('2024-10-01 00:00', '2024-10-09 00:00')).message, /2024-10-04 00:00/);
});

test('No period given', () => {
  const track = at6('2024-08-01 00:00', '2024-08-01 06:00', '2024-08-01 12:00');
  const forcing = exportSymmetricForcing(track);
  assert.equal(forcing.start, time('2024-08-01 00:00'));
  assert.equal(forcing.end, time('2024-08-01 12:00'));
  assert.deepEqual(forcing.notices.map((n) => n.kind), ['ends-with-run']);
});

test('Milton from its first fix', () => {
  const error = refused(milton(), 'unfit');
  assert.equal(error.findings.length, 4);
  assert.deepEqual(error.usable, { start: time('2024-10-05 00:00'), end: time('2024-10-10 18:00') });
  assert.match(error.message, /2024-10-05 00:00 to 2024-10-10 18:00/);
});

test('the period that a refusal suggests can be exported', () => {
  for (const track of [milton(), beryl(), set(milton(), '2024-10-07 00:00', 'maxWindRadiusM', null)]) {
    const { usable } = refused(track, 'unfit');
    exportSymmetricForcing(track, usable!);
  }
});

test('Wind radii out of order', () => {
  const track = set(milton(), '2024-10-09 18:00', 'windRadius50neM', nm(300));
  assert.ok(kinds(track, USUAL).includes('radii-fault'));
});

test('Value lost in rounding', () => {
  const small = set(milton(), '2024-10-07 18:00', 'maxWindRadiusM', 500);
  assert.match(refused(small, 'rounding', USUAL).message, /2024-10-07 18:00: the radius of maximum winds rounds to 0/);
  const weak = set(milton(), '2024-10-05 06:00', 'centralPressureHpa', 1012.7);
  assert.match(refused(weak, 'rounding', USUAL).message, /rounds to 1013 hPa/);
});

test('Same file as OceanMeshStudio', () => {
  const { text } = exportSymmetricForcing(milton(), period('2024-10-05 06:00', '2024-10-10 12:00'));
  const trimmed = (s: string): string[] => s.split('\n').map((line) => line.trimEnd());
  assert.deepEqual(trimmed(text), trimmed(readText('tests/reference/milton-fort22.txt')));
});

test('edits are written, and only they differ', () => {
  const before = exportSymmetricForcing(milton(), USUAL);
  const track = set(set(milton(), '2024-10-09 18:00', 'maxWindMps', kt(125)), '2024-10-09 18:00', 'latitudeDeg', 26.6);
  const after = exportSymmetricForcing(track, USUAL);
  const changed = after.fixes.filter((fix, i) => JSON.stringify(fix) !== JSON.stringify(before.fixes[i]));
  assert.equal(changed.length, 1);
  assert.deepEqual([changed[0]!.windKt, changed[0]!.latitudeTenths], [125, 266]);
});

test('Beryl without an identity', () => {
  const source = beryl();
  const { text, fixes } = exportSymmetricForcing(source, period('2024-07-01 00:00', '2024-07-08 12:00'));
  for (const line of text.trimEnd().split('\n')) assert.match(line, /^XX, 00, \d{10}, {3}, BEST, {3}0,/);
  for (const fix of fixes) {
    const v = valuesAt(source, at(source, show(fix)));
    near(fix.latitudeTenths / 10, v.latitudeDeg!, 0.051);
    near(fix.longitudeTenths / 10, v.longitudeDeg!, 0.051);
    near(fix.windKt, v.maxWindMps! / MPS_PER_KNOT, 0.5);
    near(fix.pressureHpa, v.centralPressureHpa!, 0.5);
    near(fix.maxWindRadiusNm, v.maxWindRadiusM! / 1852, 0.501);
  }
});

test('Forecast', () => {
  const rows = ['0', '12', '24'].map((hour) => row({ 4: '03', 5: 'OFCL', 6: hour }));
  const track = readBestTrackFile(rows.join('\n')).tracks[0]!;
  assert.equal(track.kind, 'forecast');
  const { text, fixes } = exportSymmetricForcing(track);
  assert.match(text.split('\n')[1]!, /^AL, 14, 2024100712, {3}, BEST, {3}0,/);
  assert.deepEqual(fixes.map(show), ['2024-10-07 00:00', '2024-10-07 12:00', '2024-10-08 00:00']);
});

test('a forecast without pressure or size is refused, not filled in', () => {
  const track = readBestTrackFile(OTTO).tracks.find((t) => t.identity.technique === 'OFCL' && t.fixes.length > 2)!;
  const error = refused(track, 'unfit');
  assert.ok(error.findings.some((f) => f.quantity === 'maxWindRadiusM'));
});

test('Landfall fix at half past the hour', () => {
  const custom = at6('2024-08-01 00:00', '2024-08-01 00:30', '2024-08-01 06:00');
  const best = onlyTrack([row(), row({ 3: '2024100700', 4: '30', 7: '226N' }), row({ 3: '2024100706' })].join('\n'));
  for (const [track, left] of [[custom, '2024-08-01 00:30'], [best, '2024-10-07 00:30']] as const) {
    const forcing = exportSymmetricForcing(track);
    assert.equal(forcing.fixes.length, 2);
    assert.equal(forcing.text.trimEnd().split('\n').length, 2);
    const notice = forcing.notices.find((n) => n.kind === 'between-hours')!;
    assert.ok(notice.message.includes(left));
  }
});

test('Storm at the end of December', () => {
  const track = at6('2024-12-30 00:00', '2024-12-31 00:00', '2025-01-01 00:00', '2025-01-02 00:00', '2025-01-03 00:00');
  const error = refused(track, 'new-year', period('2024-12-30 00:00', '2025-01-03 00:00'));
  assert.match(error.message, /January fixes before the December ones/);
  // Either side of New Year is fine, and the neighbor in the other year is left out.
  const { fixes } = exportSymmetricForcing(track, period('2025-01-01 00:00', '2025-01-03 00:00'));
  assert.equal(show(fixes[0]), '2025-01-01 00:00');
});

test('Wind line for Milton', () => {
  const forcing = exportSymmetricForcing(milton(), USUAL);
  assert.equal(forcing.windLine, '2024 10 05 00 1 0.9');
  assert.equal(forcing.runDays, 5.5);
  assert.equal(forcing.controlLine, null);
  assert.match(exportSymmetricForcing(milton(), { ...USUAL, boundaryLayerFactor: 1 }).windLine, / 1 1$/);
});

test('periods that make no sense are refused', () => {
  refused(milton(), 'period', period('2024-10-05 00:30', '2024-10-10 12:00'));
  refused(milton(), 'period', period('2024-10-08 00:00', '2024-10-08 00:00'));
  refused(milton(), 'period', { start: NaN });
  refused(milton(), 'period', { boundaryLayerFactor: 0 });
  refused(at6('2024-08-01 00:00'), 'coverage');
});

test('Ten-minute winds', () => {
  const forcing = exportSymmetricForcing({ ...milton(), windAveragingMinutes: 10 }, USUAL);
  assert.equal(forcing.controlLine, '&nws08Control windspeed_averaging_minute=10 /');
  assert.match(refused({ ...milton(), windAveragingMinutes: 3 }, 'averaging', USUAL).message, /3-minute/);
});

test('Unknown period', () => {
  const forcing = exportSymmetricForcing(beryl(), period('2024-07-01 00:00', '2024-07-08 12:00'));
  assert.deepEqual(forcing.notices.map((n) => n.kind), ['averaging-unknown']);
  assert.match(forcing.notices[0]!.message, /1-minute/);
  assert.equal(forcing.controlLine, null);
});

test('Row that is out of position', () => {
  const shifted = row({ 3: '2024100706' }).replace('BEST,', 'BEST, ');
  const track = onlyTrack([row(), shifted, row({ 3: '2024100712' })].join('\n'));
  assert.match(refused(track, 'columns').message, /line 2/);
});

test('a row that ADCIRC would read differently is refused, even if every field is in position', () => {
  // ADCIRC ignores the forecast hour of a BEST row, so it would put this fix 6 hours too early.
  const track = onlyTrack([row(), row({ 3: '2024100706', 6: '6' }), row({ 3: '2024100718' })].join('\n'));
  assert.match(refused(track, 'columns').message, /line 2 of the new file, time would be read as/);
});

test('the suggested period stays within one year', () => {
  const sound = at6('2024-12-30 00:00', '2024-12-31 00:00', '2025-01-01 00:00', '2025-01-02 00:00', '2025-01-03 00:00', '2025-01-04 00:00');
  const { usable } = refused(set(sound, '2025-01-04 00:00', 'maxWindMps', null), 'unfit');
  assert.deepEqual(usable, { start: time('2025-01-01 00:00'), end: time('2025-01-03 00:00') });
});

test('Edited wind radius', () => {
  const track = set(milton(), '2024-10-09 18:00', 'windRadius34neM', nm(190));
  const { notices } = exportSymmetricForcing(track, USUAL);
  assert.deepEqual(notices.map((n) => n.kind), ['edit-without-effect']);
  assert.match(notices[0]!.message, /2024-10-09 18:00/);
});

test('fort.22 has no blank line and one kind of line ending, whatever the source had', () => {
  const unended = onlyTrack(MILTON.replace(/\n$/, ''));
  assert.equal(exportSymmetricForcing(unended, USUAL).text, exportSymmetricForcing(milton(), USUAL).text);
  const messy = MILTON.replace(/\n$/, '').replaceAll('\n', '\r\n') + '\r\n\r\n';
  const { text } = exportSymmetricForcing(onlyTrack(messy), USUAL);
  assert.equal(text, exportSymmetricForcing(milton(), USUAL).text);
  assert.ok(!/\r|\n\n/.test(text) && text.endsWith('\n'));
});

test('reading by position agrees with reading by comma', () => {
  for (const text of [MILTON, ALBERTO]) {
    const track = onlyTrack(text);
    const fixes = readSymmetricForcing(text);
    assert.equal(fixes.length, track.fixes.length);
    fixes.forEach((fix: AdcircFix, i) => {
      const v = valuesAt(track, i);
      assert.equal(fix.time, track.fixes[i]!.time);
      near(fix.latitudeTenths / 10, v.latitudeDeg!, 1e-9);
      near(fix.longitudeTenths / 10, v.longitudeDeg!, 1e-9);
      near(fix.windKt * MPS_PER_KNOT, v.maxWindMps ?? 0, 1e-9);
      assert.equal(fix.pressureHpa, v.centralPressureHpa ?? 0);
      assert.equal(fix.maxWindRadiusNm * 1852, v.maxWindRadiusM ?? 0);
    });
  }
  assert.throws(() => readSymmetricForcing(OTTO), /BEST/);
});

test('southern and eastern positions keep their sign', () => {
  const track = readCustomFile(
    csv('lat,lon,datetime_utc,wind_speed,mslp,rmw', '-15.2,120.4,2024-02-01 00:00,40,970,30000', '-16,119,2024-02-01 06:00,40,970,30000'),
  ).track;
  const { fixes, text } = exportSymmetricForcing(track);
  assert.deepEqual([fixes[0]!.latitudeTenths, fixes[0]!.longitudeTenths], [-152, 1204]);
  assert.match(text, / 152S, 1204E,/);
});

test('selecting fixes takes their edits along', () => {
  const track = set(set(milton(), '2024-10-09 18:00', 'maxWindMps', 50), '2024-10-04 00:00', 'maxWindMps', 20);
  const i = at(track, '2024-10-09 18:00');
  const part = selectFixes(track, [i - 1, i]);
  assert.equal(part.edits.length, 1);
  assert.equal(valuesAt(part, 1).maxWindMps, 50);
  assert.deepEqual(valuesAt(part, 0), valuesAt(track, i - 1));
  assert.equal(composeBestTrack(part).text.match(/, BEST,/g)!.length, 6);
});
