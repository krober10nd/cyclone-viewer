import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustToObservations,
  allValues,
  compareWithObservations,
  composeAdjustmentReport,
  describeGain,
  generalizedAt,
  listChanges,
  RADIUS_QUANTITIES,
  readObservations,
  readSatelliteFixes,
  revertOrigin,
  solveGeneralized,
  vortexAt,
  type Adjustment,
  type Observations,
  type Quantity,
  type Track,
  type VortexFix,
} from '../src/core/index.ts';
import { at, kt, near, nm, readText, storm, utc } from './helpers.ts';

const HOUR = 3_600_000;
const dorian = storm('dorian-2019');
const helene = storm('helene-2024');
const fixesOf = (track: Track): VortexFix[] =>
  allValues(track).map((v, i) => ({ ...v, time: track.fixes[i]!.time }) as unknown as VortexFix);

/** Hourly readings at the Dorian buoys, calculated from a track instead of measured. */
function calculated(track: Track, names: readonly string[], change: (station: string, pressure: number) => number = (_, p) => p): Observations {
  const readings = dorian.stations.readings
    .filter((r) => names.includes(r.station))
    .map((r) => {
      const v = vortexAt(fixesOf(track), r.time, r)!;
      const speed = Math.hypot(v.eastMps, v.northMps);
      const fromDeg = ((Math.atan2(-v.eastMps, -v.northMps) * 180) / Math.PI + 360) % 360;
      return { ...r, heightM: 10, wind: { fromDeg, speedMps: speed }, pressureHpa: change(r.station, v.pressureHpa) };
    });
  return { readings, leftOut: [], unusedColumns: [] };
}
const FOUR = ['41004', '41013', '41037', '41025'];

const altered = (track: Track, quantity: Quantity, change: (value: number) => number): Track => ({
  ...track,
  fixes: track.fixes.map((f) => ({ ...f, original: { ...f.original, [quantity]: change(f.original[quantity]!) } })),
});

test('Official track of Hurricane Dorian against five buoys', () => {
  const { overall, sources } = compareWithObservations(dorian.track, { stations: dorian.stations });
  assert.equal(sources.length, 5);
  near(overall.pressureHpa, 5.3, 0.05);
  near(overall.windMps, 6.2, 0.05);
  assert.deepEqual(dorian.track.edits, []);
});

test('Same answer as independent code', () => {
  const { fixes } = JSON.parse(readText('tests/reference/adjustment.json'));
  const { track, values } = adjustToObservations(dorian.track, { stations: dorian.stations }, { settings: { maxDistanceM: 1e8 }, check: false });
  allValues(track).forEach((v, i) => {
    near(v.latitudeDeg, fixes[i].latitudeDeg, 0.001);
    near(v.longitudeDeg, fixes[i].longitudeDeg, 0.001);
    near(v.maxWindMps, fixes[i].maxWindMps, kt(0.05));
    near(v.centralPressureHpa, fixes[i].centralPressureHpa, 0.05);
    near(v.maxWindRadiusM, fixes[i].maxWindRadiusM, nm(0.05));
    const sd = (q: Quantity): number => values.find((x) => x.fixIndex === i && x.quantity === q)!.uncertainty;
    near(sd('maxWindMps'), fixes[i].maxWindUncertaintyMps, kt(0.05));
    near(sd('maxWindRadiusM'), fixes[i].maxWindRadiusUncertaintyM, nm(0.05));
  });
});

test('Observations that agree with the track', () => {
  const { track } = adjustToObservations(dorian.track, { stations: calculated(dorian.track, FOUR) }, { check: false });
  allValues(track).forEach((v, i) => {
    near(v.maxWindMps, dorian.track.fixes[i]!.original.maxWindMps!, 0.1);
    near(v.centralPressureHpa, dorian.track.fixes[i]!.original.centralPressureHpa!, 0.1);
  });
});

test('Track that was made wrong', () => {
  const wrong = altered(dorian.track, 'centralPressureHpa', (p) => p + 10);
  const readings = calculated(dorian.track, FOUR).readings.map((r) => ({ ...r, wind: null }));
  const { track } = adjustToObservations(wrong, { stations: { readings, leftOut: [], unusedColumns: [] } }, { check: false });
  for (const time of ['2019-09-05 12:00', '2019-09-05 18:00', '2019-09-06 00:00', '2019-09-06 06:00', '2019-09-06 12:00']) {
    const i = at(track, time);
    near(allValues(track)[i]!.centralPressureHpa, dorian.track.fixes[i]!.original.centralPressureHpa!, 5);
  }
});

test('One station reads 8 hPa too high', () => {
  const stations = calculated(dorian.track, FOUR, (station, p) => (station === '41013' ? p + 8 : p));
  const { factors } = adjustToObservations(dorian.track, { stations }, { check: false });
  const bad = factors.get('41013 pressure')!;
  for (const [name, factor] of factors) if (name !== '41013 pressure') assert.ok(bad >= 5 * factor, `${name} ${factor}, against ${bad}`);
});

test('Three radars within three minutes', () => {
  const { sources } = compareWithObservations(helene.track, { satellites: helene.satellites });
  assert.deepEqual(sources.map((s) => s.name).at(-1), 'RCM+SEN1+RS2 09-26 23:36');
  assert.equal(sources.length, 7);
});

test('Coarse sensor over a small eye', () => {
  const row = 'AL, 09, 202409270000, 30, SMAP, IR, , 2870N, 8430W, , 1, 90, 1, , , , 64, NEQ, 60, 60, 40, 40, , , , , 1, 20, , L, RSS, ';
  const { sources, leftOut } = compareWithObservations(helene.track, { satellites: readSatelliteFixes(row) });
  assert.equal(sources[0]!.winds, 4);
  assert.equal(leftOut.filter((l) => l.reason.includes('smaller than the area')).length, 2);
});

test('Track with wrong size and intensity', () => {
  const wrong = altered(altered(helene.track, 'maxWindRadiusM', (r) => r * 1.5), 'maxWindMps', (v) => v * 1.1);
  const { track } = adjustToObservations(wrong, { satellites: helene.satellites }, { check: false });
  const now = allValues(track)[at(track, '2024-09-27 00:00')]!;
  near(now.maxWindRadiusM, nm(20), nm(5)); // It was 30.
  near(now.maxWindMps, kt(120), kt(8)); // It was 132.
});

const supported = adjustToObservations(dorian.track, { stations: dorian.stations });

test('Supported for Hurricane Dorian', () => {
  assert.equal(supported.check.length, 5);
  near(supported.checkBefore.pressureHpa, 5.3, 0.05);
  near(supported.checkAfter.pressureHpa, 2.4, 0.05);
  near(supported.checkBefore.windMps, 6.2, 0.05);
  near(supported.checkAfter.windMps, 4.7, 0.05);
  assert.equal(supported.supported, true);
});

test('Not supported when the maximum wind is kept', () => {
  const kept = adjustToObservations(dorian.track, { stations: dorian.stations }, { maxWind: 'keep' });
  assert.equal(kept.supported, false);
  assert.ok(kept.values.every((v) => v.quantity !== 'maxWindMps'));
  // With satellites as well, pressure gets better and wind worse. One of the two is not enough.
  const both = adjustToObservations(dorian.track, { stations: dorian.stations, satellites: dorian.satellites }, { maxWind: 'keep' });
  assert.ok(both.checkAfter.pressureHpa! < both.checkBefore.pressureHpa!);
  assert.ok(both.checkAfter.windMps! > both.checkBefore.windMps!);
  assert.equal(both.supported, false);
});

test('A single source', () => {
  const readings = dorian.stations.readings.filter((r) => r.station === '41013');
  const one = adjustToObservations(dorian.track, { stations: { ...dorian.stations, readings } });
  assert.equal(one.supported, null);
  assert.deepEqual(one.check, []);
});

test('Undo', () => {
  assert.ok(listChanges(supported.track).length > 30);
  assert.ok(supported.track.edits.every((e) => e.origin === 'calculation' && e.uncertainty! > 0 && e.reason.includes('41004')));
  assert.deepEqual(allValues(revertOrigin(supported.track, 'calculation')), allValues(dorian.track));
  // A second adjustment begins again from the original, and so gives the same answer.
  const twice = adjustToObservations(supported.track, { stations: dorian.stations }, { check: false });
  assert.deepEqual(allValues(twice.track), allValues(supported.track));
});

test('Fix far from any observation', () => {
  const last = dorian.track.fixes.at(-1)!;
  const longer = { ...dorian.track, fixes: [...dorian.track.fixes, { ...last, time: last.time + 48 * HOUR }] };
  const { track, values } = adjustToObservations(longer, { stations: dorian.stations }, { check: false });
  assert.deepEqual(allValues(track).at(-1), last.original);
  assert.ok(values.filter((v) => v.fixIndex === longer.fixes.length - 1).every((v) => v.remaining > 0.99));
});

test('Maximum wind is labeled', () => {
  const winds = supported.track.edits.filter((e) => e.quantity === 'maxWindMps');
  assert.ok(winds.length > 0 && winds.every((e) => e.reason.includes('not an estimate of intensity')));
});

test('Buoy that sends zeros', () => {
  const faulty = { ...dorian.stations.readings[0]!, station: '42022', line: 999, time: utc('2019-09-05 18:00'), latitudeDeg: 33.5, longitudeDeg: -79, pressureHpa: 903.5, wind: { fromDeg: 0, speedMps: 0 } };
  const stations = { ...dorian.stations, readings: [...dorian.stations.readings, faulty] };
  const { sources, leftOut } = compareWithObservations(dorian.track, { stations });
  assert.equal(sources.length, 5);
  assert.deepEqual(leftOut.filter((l) => l.line === 999).map((l) => l.reason.slice(0, 26)), ['the pressure is more than 2', 'the pressure is more than 2'].map((r) => r.slice(0, 26)));
});

test('a fix between hours moves with its neighbors', () => {
  const [a, b] = [dorian.track.fixes[3]!, dorian.track.fixes[4]!];
  const middle = { time: a.time + 1.5 * HOUR, original: { ...a.original, longitudeDeg: -78.65, latitudeDeg: 32.875 } };
  const track = { ...dorian.track, fixes: [...dorian.track.fixes.slice(0, 4), middle, ...dorian.track.fixes.slice(4)] };
  const { values } = adjustToObservations(track, { stations: dorian.stations }, { check: false });
  const ratio = (i: number): number => {
    const v = values.find((x) => x.fixIndex === i && x.quantity === 'maxWindMps')!;
    return Math.log(v.to / v.from);
  };
  assert.equal(track.fixes[5]!.time, b.time);
  near(ratio(4), 0.75 * ratio(3) + 0.25 * ratio(5), 1e-9);
});

test('the report gives every value in the units of forecasters', () => {
  const lines = composeAdjustmentReport(supported).trim().split('\n');
  assert.equal(lines.length, 1 + 9 * 5);
  const row = lines.find((l) => l.startsWith('2019-09-06 00:00:00,maximum_wind_kt,'))!.split(',');
  assert.equal(row[2], '90.0');
  near(Number(row[3]), 70, 1);
});

test('observations that cannot be used at all are explained', () => {
  const elsewhere = readObservations('station,latitude,longitude,datetime_utc,sea_level_pressure_hpa\nA,30,-80,2001-01-01 00:00,1000\n');
  assert.throws(() => adjustToObservations(dorian.track, { stations: elsewhere }), /1 values: outside the time of the track/);
});

test('satellite values calculated from the track itself agree with it', () => {
  // Helene at 00:00 on 27 September moved north-northeast, so the wind reaches farthest on its east side.
  const track = helene.track;
  const time = utc('2024-09-27 00:00');
  const center = fixesOf(track)[at(track, '2024-09-27 00:00')]!;
  /** Farthest distance with 64 knots, as a 1-minute wind, in a quadrant. */
  const reach = (quadrant: number): number => {
    let farthest = 0;
    for (let r = 30; r < 200; r++) {
      for (let b = quadrant * 90; b <= quadrant * 90 + 90; b += 5) {
        const a = (b * Math.PI) / 180;
        const v = vortexAt(fixesOf(track), time, {
          latitudeDeg: center.latitudeDeg + (r * Math.cos(a)) / 60.05,
          longitudeDeg: center.longitudeDeg + (r * Math.sin(a)) / 60.05 / Math.cos((center.latitudeDeg * Math.PI) / 180),
        })!;
        if (Math.hypot(v.eastMps, v.northMps) / 0.8928 >= kt(64)) farthest = Math.max(farthest, r);
      }
    }
    return farthest;
  };
  const radii = [0, 1, 2, 3].map(reach);
  assert.ok(radii[1]! > radii[3]! + 10, `${radii}`);
  const row = (type: string, wind: number, r: readonly number[]): string =>
    `AL, 09, 202409270000, 70, ${type}, CIR, , 2870N, 8430W, , 1, ${wind}, 1, , , , 64, NEQ, ${r.join(', ')}, , , , , 1, , , L, , `;
  const radar = compareWithObservations(track, { satellites: readSatelliteFixes(row('RCM', 120, radii)) });
  near(radar.sources[0]!.windMps, 0, 0.4); // Radii are whole nautical miles.
  const turned = compareWithObservations(track, { satellites: readSatelliteFixes(row('RCM', 120, [radii[2]!, radii[3]!, radii[0]!, radii[1]!])) });
  assert.ok(turned.sources[0]!.windMps! > 2);
  // A 10-minute sensor sees 107 knots where the 1-minute wind is 120. The ring must be wide enough for it.
  const wide = altered(track, 'maxWindRadiusM', () => nm(30));
  const coarse = compareWithObservations(wide, { satellites: readSatelliteFixes(row('SMOS', 107, [0, 0, 0, 0])) });
  near(coarse.sources[0]!.windMps, 0, 0.1);
});

test('Dorian through the generalized vortex', () => {
  const a = adjustToObservations(dorian.track, { stations: dorian.stations }, { vortex: 'generalized' });
  near(a.checkBefore.pressureHpa, 5.0, 0.05);
  near(a.checkAfter.pressureHpa, 3.1, 0.05);
  near(a.checkBefore.windMps, 7.2, 0.05);
  near(a.checkAfter.windMps, 5.1, 0.05);
  assert.equal(a.supported, true);
  assert.ok(a.values.some((v) => v.quantity === 'windRadius34seM' && v.from !== v.to));
  assert.ok(a.values.every((v) => v.quantity !== 'maxWindRadiusM'));
});

test('A quadrant that was made wrong', () => {
  const southeast = ['windRadius34seM', 'windRadius50seM', 'windRadius64seM'] as const;
  const wrong = southeast.reduce((t, q) => ({ ...t, fixes: t.fixes.map((f) => ({ ...f, original: { ...f.original, [q]: f.original[q] && f.original[q]! / 2 } })) }), helene.track as Track);
  const solved = solveGeneralized(fixesOf(helene.track).map((f) => ({ ...f, radiiM: RADIUS_QUANTITIES.map((q) => (f as unknown as Record<string, number | null>)[q] ?? 0) })));
  const center = fixesOf(helene.track)[at(helene.track, '2024-09-26 12:00')]!;
  const readings = [[-1, 0.3], [-1.5, 1.5], [-0.3, 1], [-2, 0.5]].flatMap(([north, east], k) =>
    Array.from({ length: 13 }, (_, i) => {
      const place = { latitudeDeg: center.latitudeDeg + north!, longitudeDeg: center.longitudeDeg + east! };
      const time = utc('2024-09-26 06:00') + i * HOUR;
      const v = generalizedAt(solved, time, place)!;
      const fromDeg = ((Math.atan2(-v.eastMps, -v.northMps) * 180) / Math.PI + 360) % 360;
      return { ...dorian.stations.readings[0]!, station: `P${k}`, line: 0, time, ...place, heightM: 10, pressureHpa: v.pressureHpa, wind: { fromDeg, speedMps: Math.hypot(v.eastMps, v.northMps) } };
    }),
  );
  const { track } = adjustToObservations(wrong, { stations: { readings, leftOut: [], unusedColumns: [] } }, { vortex: 'generalized', check: false });
  const i = at(track, '2024-09-26 12:00');
  const [was, now, right] = [wrong, track, helene.track].map((t) => allValues(t as Track)[i]!.windRadius34seM!);
  assert.ok(Math.abs(Math.log(now! / right!)) < 0.8 * Math.abs(Math.log(was! / right!)), `${was} ${now} ${right}`);
  allValues(track).forEach((v, k) => RADIUS_QUANTITIES.forEach((q) => assert.equal((v[q] ?? 0) > 0, (allValues(wrong as Track)[k]![q] ?? 0) > 0)));
});

test('Sources in another order', () => {
  const back = { ...dorian.stations, readings: dorian.stations.readings.toSorted((a, b) => (a.station < b.station ? 1 : a.station > b.station ? -1 : a.time - b.time)) };
  assert.equal(back.readings[0]!.station, '41064');
  const [a, b] = [dorian.stations, back].map((stations) => adjustToObservations(dorian.track, { stations }, { check: false }).values);
  a!.forEach((v, i) => near(b![i]!.to, v.to, 1e-6 * Math.abs(v.to)));
});

const moved = (o: Observations, change: (r: Observations['readings'][number]) => Partial<Observations['readings'][number]>): Observations => ({ ...o, readings: o.readings.map((r) => ({ ...r, ...change(r) })) });
const results = (a: Adjustment) => a.values.map((v) => [v.time, v.quantity, v.to]);

test('Pressure alone', () => {
  const { track, stations, satellites } = storm('dorian-2019');
  const a = adjustToObservations(track, { stations, satellites }, { fitTo: 'pressure' });
  const gale = moved(stations, (r) => ({ wind: r.wind && { fromDeg: r.wind.fromDeg, speedMps: r.wind.speedMps * 0.9 } }));
  assert.deepEqual(results(a), results(adjustToObservations(track, { stations: gale }, { fitTo: 'pressure', check: false })));
  assert.ok(a.checkAfter.windMps! < 0.85 * a.checkBefore.windMps!);
  assert.ok(a.checkAfter.pressureHpa! < 0.6 * a.checkBefore.pressureHpa!);
  // A satellite pass has no pressure. It is compared, and never used.
  assert.ok(a.check.some((c) => c.satellite));
  assert.equal(a.track.edits.some((e) => /ASCT|SEN1/.test(e.reason)), false);
  assert.throws(() => adjustToObservations(track, { satellites }, { fitTo: 'pressure' }), /no usable pressure/);
});

test('Wind alone', () => {
  const { track, stations, satellites } = storm('dorian-2019');
  const a = adjustToObservations(track, { stations, satellites }, { fitTo: 'wind', check: false });
  const high = moved(stations, (r) => ({ pressureHpa: r.pressureHpa === null ? null : r.pressureHpa + 3 }));
  assert.deepEqual(results(a), results(adjustToObservations(track, { stations: high, satellites }, { fitTo: 'wind', check: false })));
  assert.equal(a.values.some((v) => v.quantity === 'centralPressureHpa'), false);
  assert.ok(a.values.some((v) => v.quantity === 'maxWindMps' && v.to !== v.from));
});

test('Pressure alone with the maximum wind kept', () => {
  const { track, stations, satellites } = storm('dorian-2019');
  const a = adjustToObservations(track, { stations, satellites }, { fitTo: 'pressure', maxWind: 'keep' });
  assert.equal(a.supported, false);
  assert.equal(describeGain(a), 'pressure improved and wind got worse');
});
