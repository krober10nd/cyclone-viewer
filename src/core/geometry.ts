/** Distances, bearings and wind quadrants on a sphere. Bearings are degrees clockwise from north. */
import { QUADRANTS, type Quadrant, type QuadrantRadii } from './track.ts';

/** Mean radius of the earth, in metres. */
export const EARTH_RADIUS_M = 6_371_008.8;

const RADIANS = Math.PI / 180;

export interface Position {
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
}

/** First and last bearing of each quadrant. */
export const QUADRANT_BEARINGS: Readonly<Record<Quadrant, readonly [number, number]>> = {
  ne: [0, 90],
  se: [90, 180],
  sw: [180, 270],
  nw: [270, 360],
};

export function distanceM(a: Position, b: Position): number {
  const lat1 = a.latitudeDeg * RADIANS;
  const lat2 = b.latitudeDeg * RADIANS;
  const halfLat = Math.sin((lat2 - lat1) / 2);
  const halfLon = Math.sin(((b.longitudeDeg - a.longitudeDeg) * RADIANS) / 2);
  const h = halfLat * halfLat + Math.cos(lat1) * Math.cos(lat2) * halfLon * halfLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, from 0 up to 360. */
export function bearingDeg(a: Position, b: Position): number {
  const lat1 = a.latitudeDeg * RADIANS;
  const lat2 = b.latitudeDeg * RADIANS;
  const dLon = (b.longitudeDeg - a.longitudeDeg) * RADIANS;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (Math.atan2(y, x) / RADIANS + 360) % 360;
}

/** The point at a distance and bearing. Its longitude is continuous with the start, not wrapped. */
export function destination(start: Position, bearing: number, distance: number): Position {
  const arc = distance / EARTH_RADIUS_M;
  const lat1 = start.latitudeDeg * RADIANS;
  const b = bearing * RADIANS;
  const sinLat2 = Math.sin(lat1) * Math.cos(arc) + Math.cos(lat1) * Math.sin(arc) * Math.cos(b);
  const dLon = Math.atan2(
    Math.sin(b) * Math.sin(arc) * Math.cos(lat1),
    Math.cos(arc) - Math.sin(lat1) * sinLat2,
  );
  return {
    latitudeDeg: Math.asin(Math.max(-1, Math.min(1, sinLat2))) / RADIANS,
    longitudeDeg: start.longitudeDeg + dLon / RADIANS,
  };
}

/** Arc of one quadrant, from its first bearing to its last. */
export function quadrantArc(
  center: Position,
  quadrant: Quadrant,
  radiusM: number,
  segments = 32,
): Position[] {
  const [from, to] = QUADRANT_BEARINGS[quadrant];
  return Array.from({ length: segments + 1 }, (_, i) =>
    destination(center, from + ((to - from) * i) / segments, radiusM),
  );
}

export interface WindOutline {
  /** Closed rings: the first point is repeated at the end. Usually one. */
  readonly rings: readonly (readonly Position[])[];
  /** Quadrants with no radius. They are not part of any ring. */
  readonly missing: readonly Quadrant[];
}

/**
 * Outline of one threshold's wind radii. A zero radius takes the outline through the centre. A
 * missing radius leaves a gap, so the quadrants on each side of it become separate rings.
 */
export function windOutline(center: Position, radii: QuadrantRadii, segments = 32): WindOutline {
  const missing = QUADRANTS.filter((_, i) => radii[i] === null);
  const part = (i: number): Position[] => {
    const quadrant = QUADRANTS[i % 4]!;
    const radius = radii[i % 4]!;
    return radius > 0 ? quadrantArc(center, quadrant, radius, segments) : [center];
  };
  const close = (points: Position[]): Position[] => [...points, points[0]!];
  if (radii.every((r) => !r)) return { rings: [], missing };
  if (missing.length === 0) return { rings: [close([0, 1, 2, 3].flatMap(part))], missing };

  const rings: Position[][] = [];
  const firstGap = radii.findIndex((r) => r === null);
  let run: Position[] = [];
  let runHasArea = false;
  for (let k = 1; k <= 4; k++) {
    const i = (firstGap + k) % 4;
    if (radii[i] === null) {
      if (runHasArea) rings.push(close([center, ...run]));
      run = [];
      runHasArea = false;
    } else {
      run.push(...part(i));
      runHasArea ||= radii[i]! > 0;
    }
  }
  return { rings, missing };
}

/** Where to draw the handle of a quadrant: on its arc, at the middle bearing. */
export function handlePosition(center: Position, quadrant: Quadrant, radiusM: number): Position {
  const [from, to] = QUADRANT_BEARINGS[quadrant];
  return destination(center, (from + to) / 2, radiusM);
}

/** The radius that a dragged handle stands for. Its bearing is ignored. */
export const radiusFromHandle = (center: Position, handle: Position): number =>
  distanceM(center, handle);

/** Shifts longitudes by whole turns so that neighbors never differ by more than 180 degrees. */
export function continuousLongitudes(positions: readonly Position[]): Position[] {
  let previous: number | null = null;
  return positions.map(({ latitudeDeg, longitudeDeg }) => {
    const longitude: number =
      previous === null ? longitudeDeg : longitudeDeg - 360 * Math.round((longitudeDeg - previous) / 360);
    previous = longitude;
    return { latitudeDeg, longitudeDeg: longitude };
  });
}
