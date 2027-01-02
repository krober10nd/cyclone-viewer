import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  composeBestTrack,
  editTrack,
  MissingIdentityError,
  mpsToKnots,
  radiiOf,
  readBestTrackFile,
  THRESHOLDS_KT,
  valuesAt,
  writeBestTrack,
  writeBestTrackFile,
  type BestTrack,
  type Quantity,
} from '../src/core/index.ts';
import { ALBERTO, at, beryl, kt, MILTON, milton, near, nm, onlyTrack, OTTO, readText, row, SAMPLE_ROW } from './helpers.ts';

const edit = (track: BestTrack, time: string, quantity: Quantity, value: number | null): BestTrack =>
  editTrack(track, { fixIndex: at(track, time), quantity, value, origin: 'manual', reason: 'test' });

/** Lines that differ, as [line number, before, after]. */
function differences(before: string, after: string): [number, string, string][] {
  const a = before.split('\n');
  const b = after.split('\n');
  assert.equal(b.length, a.length);
  return a.flatMap((line, i): [number, string, string][] => (line === b[i] ? [] : [[i + 1, line, b[i]!]]));
}
const commas = (line: string): number[] => [...line.matchAll(/,/g)].map((m) => m.index);

test('Size parameters of Milton', () => {
  const track = milton();
  const v = valuesAt(track, at(track, '2024-10-07 18:00'));
  assert.equal(v.outerPressureHpa, 1006);
  assert.equal(v.outerRadiusM, nm(150));
  assert.equal(v.maxWindRadiusM, nm(5));
  near(v.gustMps, kt(185), 1e-9);
});

for (const [name, text] of [['milton', MILTON], ['alberto', ALBERTO]] as const) {
  test(`every fix of ${name} agrees with OceanMeshStudio`, () => {
    const expected = JSON.parse(readText(`tests/reference/${name}.json`)) as {
      time: string; latitude: number; longitude: number;
      wind_kt: number | null; pressure_hpa: number | null; rmw_nm: number | null;
    }[];
    const track = onlyTrack(text);
    const actual = track.fixes.map((fix, i) => {
      const v = valuesAt(track, i);
      return {
        time: new Date(fix.time).toISOString(),
        latitude: v.latitudeDeg,
        longitude: v.longitudeDeg,
        wind_kt: v.maxWindMps && Math.round(mpsToKnots(v.maxWindMps) * 1e6) / 1e6,
        pressure_hpa: v.centralPressureHpa,
        rmw_nm: v.maxWindRadiusM && v.maxWindRadiusM / 1852,
      };
    });
    assert.deepEqual(actual, expected);
  });
}

test('counts agree with a plain comma-splitting script', () => {
  const expected = JSON.parse(readText('tests/reference/counts.json')) as Record<string, object>;
  for (const [file, counts] of Object.entries(expected)) {
    const read = readBestTrackFile(readText(`data/${file}`));
    const radii: Record<string, number> = {};
    for (const track of read.tracks) {
      track.fixes.forEach((_, i) => {
        for (const t of THRESHOLDS_KT) if (radiiOf(valuesAt(track, i), t)) radii[t] = (radii[t] ?? 0) + 1;
      });
    }
    assert.deepEqual(
      {
        rows: read.rows.length,
        no_position: read.issues.filter((i) => i.kind === 'no-position').length,
        tracks: read.tracks.length,
        fixes: read.tracks.reduce((n, t) => n + t.fixes.length, 0),
        radii_rows: radii,
      },
      counts,
    );
  }
});

test('Forecast radii', () => {
  const values = readBestTrackFile(OTTO).tracks.flatMap((t) => t.fixes.map((_, i) => valuesAt(t, i)));
  assert.equal(values.filter((v) => radiiOf(v, 34)).length, 698);
  assert.equal(values.filter((v) => radiiOf(v, 50)).length, 22);
});

test('Full-circle radius', () => {
  const track = onlyTrack(row({ 13: 'AAA', 14: '75', 15: '0', 16: '0', 17: '0' }));
  assert.deepEqual(radiiOf(valuesAt(track, 0), 34), [nm(75), nm(75), nm(75), nm(75)]);
});

test('Mixed file', () => {
  const text = [
    row(),
    row({ 4: '03', 5: 'OFCL', 6: '0' }),
    row({ 4: '03', 5: 'OFCL', 6: '24' }),
    row({ 3: '2024100706', 4: '03', 5: 'OFCL', 6: '12' }),
  ].join('\n');
  const file = readBestTrackFile(text);
  assert.deepEqual(
    file.tracks.map((t) => [t.kind, t.identity.technique, t.fixes.length]),
    [['best-track', 'BEST', 1], ['forecast', 'OFCL', 2], ['forecast', 'OFCL', 1]],
  );
  assert.deepEqual(file.issues, []);
});

test('Landfall row between hours', () => {
  const track = onlyTrack(row({ 3: '2024100900', 4: '30' }));
  assert.equal(new Date(track.fixes[0]!.time).toISOString(), '2024-10-09T00:30:00.000Z');
});

test('Technique number in a forecast row', () => {
  const track = onlyTrack(row({ 3: '2004112712', 4: '03', 5: 'OFCL', 6: '24' }));
  assert.equal(new Date(track.fixes[0]!.time).toISOString(), '2004-11-28T12:00:00.000Z');
  assert.equal(track.identity.startTime, Date.UTC(2004, 10, 27, 12));
});

test('Guidance without a position', () => {
  const file = readBestTrackFile(OTTO);
  assert.equal(file.issues.filter((i) => i.kind === 'no-position').length, 323);
  for (const track of file.tracks) {
    for (const fix of track.fixes) assert.ok(fix.original.latitudeDeg !== 0 || fix.original.longitudeDeg !== 0);
  }
});

test('Exact duplicate row', () => {
  const file = readBestTrackFile(OTTO);
  assert.deepEqual(
    file.issues.filter((i) => i.kind === 'duplicate'),
    [{ line: 1241, kind: 'duplicate', reason: 'same as line 1240' }],
  );
});

test('Damaged row', () => {
  const lines = MILTON.split('\n');
  lines[9] = lines[9]!.replace(/\d{3}N/, '2x5N');
  const file = readBestTrackFile(lines.join('\n'));
  assert.deepEqual(file.issues.map((i) => [i.line, i.kind]), [[10, 'damaged']]);
  assert.equal(file.tracks[0]!.source.rows.flat().length, 61);
});

test('other damage is reported with its reason, never guessed', () => {
  const cases: [Record<number, string>, RegExp][] = [
    [{ 3: '2024023012' }, /date/],
    [{ 3: '2024100724' }, /date/],
    [{ 7: '910N' }, /latitude/],
    [{ 7: '225E' }, /latitude/],
    [{ 8: '934' }, /longitude/],
    [{ 9: '7x' }, /maxWind/],
    [{ 20: '-5' }, /maxWindRadius/],
    [{ 4: '75' }, /minutes/],
  ];
  for (const [changes, reason] of cases) {
    const file = readBestTrackFile(row(changes));
    assert.equal(file.tracks.length, 0);
    assert.match(file.issues[0]!.reason, reason);
  }
  assert.match(readBestTrackFile('AL, 14, 2024100700').issues[0]!.reason, /3 fields/);
});

test('Two winds for one time', () => {
  const text = [
    row({ 9: '115' }),
    row({ 9: '110', 12: '50' }),
    row({ 5: 'OFCL' }),
  ].join('\n');
  const file = readBestTrackFile(text);
  assert.deepEqual(file.tracks.map((t) => t.identity.technique), ['OFCL']);
  assert.deepEqual(file.refused[0]!.lines, [1, 2]);
  assert.match(file.refused[0]!.reason, /115 and 110/);
});

test('rows that disagree on position or radii refuse the track, and on size are reported', () => {
  const pair = (changes: Record<number, string>) => readBestTrackFile([row(), row(changes)].join('\n'));
  assert.match(pair({ 7: '226N', 12: '50' }).refused[0]!.reason, /position/);
  assert.match(pair({ 14: '61' }).refused[0]!.reason, /34-knot radii/);
  const size = pair({ 12: '50', 20: '16' });
  assert.deepEqual(size.issues.map((i) => [i.line, i.kind]), [[2, 'differs']]);
  assert.equal(valuesAt(size.tracks[0]!, 0).maxWindRadiusM, nm(15));
});

test('a threshold that is not 34, 50 or 64 knots is reported and kept in the file', () => {
  const text = [row(), row({ 12: '100' })].join('\n');
  const file = readBestTrackFile(text);
  assert.deepEqual(file.issues.map((i) => i.kind), ['unsupported-threshold']);
  assert.equal(writeBestTrack(file.tracks[0]!).text, text);
});

test('storms of different years with the same number are separate tracks', () => {
  const file = readBestTrackFile([row(), row({ 3: '2023100700' })].join('\n'));
  assert.equal(file.tracks.length, 2);
});

test('Round trip without edits', () => {
  const written = writeBestTrack(milton());
  assert.equal(written.text, MILTON);
  assert.deepEqual(written.roundings, []);
});

test('every file, line ending and unused line returns unchanged', () => {
  const windows = MILTON.replaceAll('\n', '\r\n');
  const unended = MILTON.trimEnd();
  const noisy = `\n# note\n${MILTON}\n\n`;
  for (const text of [MILTON, ALBERTO, OTTO, windows, unended, noisy, '']) {
    const file = readBestTrackFile(text);
    assert.equal(writeBestTrackFile(file, file.tracks).text, text);
  }
});

test('Wind changed at one time', () => {
  const written = writeBestTrack(edit(milton(), '2024-10-09 18:00', 'maxWindMps', kt(125)));
  const changed = differences(MILTON, written.text);
  assert.equal(changed.length, 3);
  for (const [, before, after] of changed) {
    assert.equal(after, before.replace(' 115,', ' 125,'));
    assert.deepEqual(commas(after), commas(before));
  }
  assert.deepEqual(written.roundings, []);
});

test('Position finer than the format', () => {
  let track = milton();
  const time = '2024-10-10 00:00';
  track = edit(track, time, 'latitudeDeg', 27.26);
  const written = writeBestTrack(track);
  for (const [, , after] of differences(MILTON, written.text)) assert.match(after, / 273N,/);
  assert.equal(written.roundings.length, 1);
  assert.equal(written.roundings[0]!.quantity, 'position');
  assert.equal((written.roundings[0]!.difference / 1000).toFixed(1), '4.4');
});

test('rounded winds and radii are reported in stored units', () => {
  let track = edit(milton(), '2024-10-09 18:00', 'maxWindMps', 60);
  track = edit(track, '2024-10-09 18:00', 'windRadius34seM', 300_000);
  const { roundings, text } = writeBestTrack(track);
  assert.deepEqual(roundings.map((r) => r.quantity), ['maxWindMps', 'windRadius34seM']);
  near(roundings[0]!.written, kt(117), 1e-9);
  near(roundings[1]!.difference, nm(162) - 300_000, 1e-6);
  assert.match(text.split('\n')[48]!, / 117,.* 34, NEQ, {2}180, {2}162, {2}110, {2}220,/);
});

test('every quantity can be edited, written and read again', () => {
  const values: Partial<Record<Quantity, number>> = {
    latitudeDeg: -12.3, longitudeDeg: 178.4, maxWindMps: kt(99), centralPressureHpa: 951,
    outerPressureHpa: 1001, outerRadiusM: nm(211), maxWindRadiusM: nm(33), gustMps: kt(121),
    windRadius34neM: nm(201), windRadius50seM: nm(77), windRadius64nwM: nm(44),
  };
  let track = milton();
  const time = '2024-10-09 18:00';
  for (const [q, v] of Object.entries(values)) track = edit(track, time, q as Quantity, v);
  const again = onlyTrack(writeBestTrack(track).text);
  const expected = valuesAt(track, at(track, time));
  const actual = valuesAt(again, at(again, time));
  for (const [q, v] of Object.entries(expected)) near(actual[q as Quantity], v!, 1e-6);
});

test('a threshold can be added and removed', () => {
  const time = '2024-10-05 12:00';
  let track = milton();
  const before = track.source.rows[at(track, time)]!.length;
  assert.equal(before, 1);
  for (const q of ['ne', 'se', 'sw', 'nw'] as const) {
    track = edit(track, time, `windRadius34${q}M`, nm(50));
    track = edit(track, time, `windRadius50${q}M`, nm(20));
  }
  const text = writeBestTrack(track).text;
  const again = onlyTrack(text);
  const i = at(again, time);
  assert.equal(again.source.rows[i]!.length, 2);
  assert.deepEqual(radiiOf(valuesAt(again, i), 50), [nm(20), nm(20), nm(20), nm(20)]);
  assert.equal(text.split('\n').length, MILTON.split('\n').length + 1);

  let removed = again;
  for (const q of ['ne', 'se', 'sw', 'nw'] as const) removed = edit(removed, time, `windRadius34${q}M`, null);
  for (const q of ['ne', 'se', 'sw', 'nw'] as const) removed = edit(removed, time, `windRadius50${q}M`, null);
  const last = onlyTrack(writeBestTrack(removed).text);
  assert.equal(last.fixes.length, 28);
  assert.equal(radiiOf(valuesAt(last, at(last, time)), 34), null);
  assert.equal(radiiOf(valuesAt(last, at(last, time)), 50), null);
});

test('editing one quadrant of a full-circle radius keeps the other three', () => {
  let track = onlyTrack(row({ 13: 'AAA', 14: '75', 15: '0', 16: '0', 17: '0' }));
  track = edit(track, '2024-10-07 00:00', 'windRadius34seM', nm(90));
  const again = onlyTrack(writeBestTrack(track).text);
  assert.deepEqual(radiiOf(valuesAt(again, 0), 34), [nm(75), nm(90), nm(75), nm(75)]);
});

test('a short forecast row can hold a radius of maximum winds', () => {
  const file = readBestTrackFile(OTTO);
  const track = file.tracks.find((t) => t.source.rows[0]![0]!.cells.length < 20)!;
  assert.ok(track);
  const edited = editTrack(track, {
    fixIndex: 0, quantity: 'maxWindRadiusM', value: nm(40), origin: 'manual', reason: 'test',
  });
  const again = onlyTrack(writeBestTrack(edited).text);
  assert.equal(valuesAt(again, 0).maxWindRadiusM, nm(40));
  // ADCIRC reads this field from characters 110 to 112.
  assert.equal(writeBestTrack(edited).text.split('\n')[0]!.slice(109, 112), ' 40');
});

test('a value too wide for its field is refused', () => {
  assert.throws(() => writeBestTrack(edit(milton(), '2024-10-09 18:00', 'maxWindRadiusM', nm(12345))), /does not fit/);
});

test('Identity not supplied', () => {
  assert.throws(
    () => composeBestTrack(beryl(), { technique: 'BEST' }),
    (error: unknown) => {
      assert.ok(error instanceof MissingIdentityError);
      assert.deepEqual(error.missing, ['basin', 'cyclone number']);
      return true;
    },
  );
});

test('Only 34-knot radii available', () => {
  const source = beryl();
  const { text } = composeBestTrack(source, { basin: 'AL', cycloneNumber: 2, technique: 'BEST' });
  const track = onlyTrack(text);
  assert.equal(track.fixes.length, 121);
  assert.ok(text.trimEnd().split('\n').every((line) => Number(line.split(',')[11]) === 34));
  assert.equal(track.identity.name, 'BERYL');
  source.fixes.forEach((fix, i) => {
    assert.equal(track.fixes[i]!.time, fix.time);
    const [a, b] = [valuesAt(source, i), valuesAt(track, i)];
    near(b.maxWindMps, a.maxWindMps!, kt(0.5));
    near(b.maxWindRadiusM, a.maxWindRadiusM!, nm(0.5));
    assert.equal(b.centralPressureHpa, a.centralPressureHpa);
  });
});

test('a best track composed from scratch has the usual layout', () => {
  const track = milton();
  const { text, roundings } = composeBestTrack(track);
  assert.deepEqual(roundings, []);
  const layout = (line: string): number[] => commas(line).slice(0, 27);
  for (const line of text.trimEnd().split('\n')) assert.deepEqual(layout(line), layout(SAMPLE_ROW));
  const again = onlyTrack(text);
  track.fixes.forEach((_, i) => assert.deepEqual(valuesAt(again, i), valuesAt(track, i)));
});
