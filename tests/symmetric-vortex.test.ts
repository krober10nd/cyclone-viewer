import { test } from 'node:test';
import assert from 'node:assert/strict';
import { continuousLongitudes, vortexAt, type VortexFix } from '../src/core/index.ts';
import { kt, near, nm, readText } from './helpers.ts';

const HOUR = 3_600_000;
interface Reference {
  tracks: Record<string, { hour: number; latitudeDeg: number; longitudeDeg: number; maxWindKt: number; centralPressureHpa: number; maxWindRadiusNm: number }[]>;
  cases: { track: string; hour: number; latitudeDeg: number; longitudeDeg: number; boundaryLayerFactor: number; eastMps: number; northMps: number; pressureHpa: number }[];
}
const reference: Reference = JSON.parse(readText('tests/reference/vortex.json'));
const fixes = (name: string): VortexFix[] =>
  reference.tracks[name]!.map((f) => ({
    time: f.hour * HOUR,
    latitudeDeg: f.latitudeDeg,
    longitudeDeg: f.longitudeDeg,
    maxWindMps: kt(f.maxWindKt),
    centralPressureHpa: f.centralPressureHpa,
    maxWindRadiusM: nm(f.maxWindRadiusNm),
  }));
const gulf = fixes('Gulf of Mexico');

test("Values calculated from ADCIRC's source", () => {
  assert.equal(reference.cases.length, 50);
  for (const c of reference.cases) {
    const v = vortexAt(fixes(c.track), c.hour * HOUR, c, { boundaryLayerFactor: c.boundaryLayerFactor })!;
    near(v.eastMps, c.eastMps, 0.001);
    near(v.northMps, c.northMps, 0.001);
    near(v.pressureHpa, c.pressureHpa, 0.001);
  }
});

test('Inside the eye', () => {
  const v = vortexAt(gulf, 6 * HOUR, gulf[1]!)!;
  assert.equal(Math.hypot(v.eastMps, v.northMps), 0);
  assert.equal(v.pressureHpa, 952);
});

test('After the last fix', () => {
  const last = gulf.at(-1)!;
  assert.ok(vortexAt(gulf, last.time, { latitudeDeg: 27, longitudeDeg: -91 }));
  assert.equal(vortexAt(gulf, last.time + HOUR, { latitudeDeg: 27, longitudeDeg: -91 }), null);
  const gap = gulf.map((f, i) => (i === 1 ? { ...f, maxWindRadiusM: NaN } : f));
  assert.equal(vortexAt(gap, 3 * HOUR, { latitudeDeg: 27, longitudeDeg: -91 }), null);
});

test('Storm crossing the date line', () => {
  const places = continuousLongitudes([{ latitudeDeg: 20, longitudeDeg: 179.5 }, { latitudeDeg: 20, longitudeDeg: -179.5 }]);
  const storm = places.map((p, i) => ({ ...gulf[0]!, ...p, time: i * 6 * HOUR }));
  for (const longitudeDeg of [180, -180]) {
    near(vortexAt(storm, 3 * HOUR, { latitudeDeg: 20, longitudeDeg })!.distanceM, 0, 1);
  }
});

test('10-minute winds are not reduced again', () => {
  const place = { latitudeDeg: 26.2, longitudeDeg: -88.5 };
  const one = vortexAt(gulf, 3 * HOUR, place)!;
  const ten = vortexAt(gulf, 3 * HOUR, place, { averagingMinutes: 10 })!;
  near(one.eastMps / ten.eastMps, 0.8928, 1e-12);
});
