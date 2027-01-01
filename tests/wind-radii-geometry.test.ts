import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bearingDeg,
  continuousLongitudes,
  destination,
  distanceM,
  editTrack,
  handlePosition,
  QUADRANT_BEARINGS,
  quadrantArc,
  QUADRANTS,
  radiiOf,
  radiusFromHandle,
  valuesAt,
  windOutline,
  type Position,
  type QuadrantRadii,
} from '../src/core/index.ts';
import { at, milton, near, nm } from './helpers.ts';

const CENTER = { latitudeDeg: 26.3, longitudeDeg: -83.9 };
const jumps = (points: readonly Position[]): number =>
  Math.max(...points.slice(1).map((p, i) => Math.abs(p.longitudeDeg - points[i]!.longitudeDeg)));

test('Milton before landfall', () => {
  const track = milton();
  const values = valuesAt(track, at(track, '2024-10-09 18:00'));
  const center = { latitudeDeg: values.latitudeDeg!, longitudeDeg: values.longitudeDeg! };
  assert.deepEqual(center, CENTER);
  const radii = radiiOf(values, 34)!;
  assert.deepEqual(radii, [180, 170, 110, 220].map(nm));
  const { rings, missing } = windOutline(center, radii, 32);
  assert.deepEqual(missing, []);
  assert.equal(rings.length, 1);
  // Worked out separately in Python from the great-circle formulas.
  const expected = [
    [28.3996, -81.4905],
    [24.2813, -81.7039],
    [24.9975, -85.3293],
    [28.8604, -86.8577],
  ] as const;
  expected.forEach(([latitude, longitude], i) => {
    const middle = rings[0]![i * 33 + 16]!;
    near(middle.latitudeDeg, latitude, 0.001);
    near(middle.longitudeDeg, longitude, 0.001);
  });
});

test('Large radius at high latitude', () => {
  for (const latitudeDeg of [45, -45, 70, 0]) {
    const center = { latitudeDeg, longitudeDeg: 10 };
    for (const quadrant of QUADRANTS) {
      for (const point of quadrantArc(center, quadrant, nm(270))) near(distanceM(center, point), 500_040, 10);
    }
  }
});

test('distance and bearing agree with known values', () => {
  const degree = (Math.PI / 180) * 6_371_008.8;
  near(distanceM({ latitudeDeg: 0, longitudeDeg: 0 }, { latitudeDeg: 0, longitudeDeg: 1 }), degree, 0.01);
  near(distanceM({ latitudeDeg: 89, longitudeDeg: 0 }, { latitudeDeg: 89, longitudeDeg: 180 }), 2 * degree, 0.01);
  for (const b of [0, 45, 135, 225, 315]) near(bearingDeg(CENTER, destination(CENTER, b, 1e5)), b, 1e-6);
});

test('Two quadrants at zero', () => {
  const radii: QuadrantRadii = [0, nm(20), nm(20), 0];
  const { rings, missing } = windOutline(CENTER, radii);
  assert.deepEqual(missing, []);
  assert.equal(rings.length, 1);
  assert.ok(rings[0]!.some((p) => p === CENTER));
  for (const p of rings[0]!) assert.ok(p.latitudeDeg <= CENTER.latitudeDeg + 1e-9);
});

test('a missing quadrant is reported, and is a gap in the outline', () => {
  const one = windOutline(CENTER, [nm(50), null, nm(40), nm(30)]);
  assert.deepEqual(one.missing, ['se']);
  assert.equal(one.rings.length, 1);
  const two = windOutline(CENTER, [nm(50), null, nm(40), null]);
  assert.deepEqual(two.missing, ['se', 'nw']);
  assert.equal(two.rings.length, 2);
  for (const ring of [...one.rings, ...two.rings]) {
    assert.deepEqual(ring[0], ring.at(-1));
    for (const p of ring) {
      const b = bearingDeg(CENTER, p);
      assert.ok(p === CENTER || b < 90.001 || b > 179.999, `bearing ${b} is in the missing quadrant`);
    }
  }
  assert.deepEqual(windOutline(CENTER, [null, null, null, null]).rings, []);
  assert.deepEqual(windOutline(CENTER, [0, null, null, 0]).rings, []);
});

test('Southeast handle moved', () => {
  const track = milton();
  const fixIndex = at(track, '2024-10-09 18:00');
  // The handle is dropped to the northeast, outside its own quadrant.
  const handle = destination(CENTER, 60, nm(200));
  const value = radiusFromHandle(CENTER, handle);
  const edited = editTrack(track, { fixIndex, quantity: 'windRadius34seM', value, origin: 'manual', reason: 'drag' });
  const radii = radiiOf(valuesAt(edited, fixIndex), 34)!;
  [180, 200, 110, 220].forEach((r, i) => near(radii[i], nm(r), 0.01));
});

test('handle and radius agree in every quadrant', () => {
  for (const quadrant of QUADRANTS) {
    const handle = handlePosition(CENTER, quadrant, nm(123));
    near(radiusFromHandle(CENTER, handle), nm(123), 0.01);
    const [from, to] = QUADRANT_BEARINGS[quadrant];
    const b = bearingDeg(CENTER, handle);
    assert.ok(b > from && b < to);
  }
});

test('Storm beside the date line', () => {
  for (const longitudeDeg of [179.5, -179.5]) {
    const radii = [1, 1, 1, 1].map(() => nm(200)) as unknown as QuadrantRadii;
    const { rings } = windOutline({ latitudeDeg: 15, longitudeDeg }, radii);
    assert.ok(jumps(rings[0]!) < 5);
  }
});

test('a track across the date line is continuous both ways', () => {
  const path = (longitudes: number[]) =>
    continuousLongitudes(longitudes.map((longitudeDeg) => ({ latitudeDeg: 15, longitudeDeg }))).map((p) => p.longitudeDeg);
  assert.deepEqual(path([178, 179.5, -179, -177]), [178, 179.5, 181, 183]);
  assert.deepEqual(path([-178, -179.5, 179, -180]), [-178, -179.5, -181, -180]);
});
