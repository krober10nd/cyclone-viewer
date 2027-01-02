/**
 * Wind and pressure of ADCIRC's symmetric vortex at any point and time.
 *
 * Follows HollandGet, GetHollandStormData and calcTranslationSpeed in src/nws08.F90, and uvtrans in
 * wind/vortex.F, at commit 452678a, with ADCIRC's default settings. tests/reference/vortex.json
 * holds values calculated from that source text.
 */
import type { Position } from '../geometry.ts';

export const RADIANS = Math.PI / 180;
/** Values from ADCIRC's constants.F90. */
export const EARTH_RADIUS_M = 6_378_206.4;
export const EARTH_ROTATION = 7.29212e-5;
export const AIR_DENSITY = 1.293;
export const BACKGROUND_HPA = 1013;
export const ONE_TO_TEN_MINUTES = 0.8928;

/** What the vortex needs to know at one time. NaN marks a value that is not known. */
export interface VortexFix extends Position {
  readonly time: number;
  readonly maxWindMps: number;
  readonly centralPressureHpa: number;
  readonly maxWindRadiusM: number;
}

export interface VortexOptions {
  /** Wind at 10 m over wind above the boundary layer: BLAdj. */
  readonly boundaryLayerFactor?: number;
  /** Averaging period of the track's maximum winds. ADCIRC reduces 1-minute winds. */
  readonly averagingMinutes?: 1 | 10;
}

export interface VortexValue {
  /** 10-minute wind at 10 m, toward the east and the north. */
  readonly eastMps: number;
  readonly northMps: number;
  readonly pressureHpa: number;
  readonly distanceM: number;
  /** Central pressure at this time. */
  readonly centralPressureHpa: number;
}

export const haversine = (dx: number, dy: number, lat1: number, lat2: number): number =>
  EARTH_RADIUS_M *
  2 *
  Math.asin(
    Math.sqrt(Math.sin(dy / 2) ** 2 + Math.cos(lat1 * RADIANS) * Math.cos(lat2 * RADIANS) * Math.sin(dx / 2) ** 2),
  );

/** Storm motion at a fix, which ADCIRC takes from the fix before it. The first copies the second. */
export function motion(fixes: readonly (Position & { readonly time: number })[], i: number): { east: number; north: number } {
  const b = fixes[Math.max(1, i)]!;
  const a = fixes[Math.max(1, i) - 1]!;
  const seconds = (b.time - a.time) / 1000;
  const lat = (a.latitudeDeg + b.latitudeDeg) / 2;
  const east = b.longitudeDeg - a.longitudeDeg;
  const north = b.latitudeDeg - a.latitudeDeg;
  return {
    east: (Math.sign(east) * haversine(east * RADIANS, 0, lat, lat)) / seconds,
    north: (Math.sign(north) * haversine(0, north * RADIANS, a.latitudeDeg, b.latitudeDeg)) / seconds,
  };
}

/** Index of the fix at or before a time, such that there is one after it. Null outside the track. */
export function intervalOf(fixes: readonly { readonly time: number }[], time: number): number | null {
  const last = fixes.length - 1;
  if (last < 1 || !(time >= fixes[0]!.time && time <= fixes[last]!.time)) return null;
  const next = fixes.findIndex((fix) => fix.time >= time);
  return Math.max(0, next - 1);
}

/**
 * The vortex at a place and time. Fixes are in order of time, with longitudes that do not jump at
 * the date line. Null outside the track, or where a value it needs is not known.
 */
export function vortexAt(
  fixes: readonly VortexFix[],
  time: number,
  place: Position,
  options: VortexOptions = {},
): VortexValue | null {
  const i = intervalOf(fixes, time);
  if (i === null) return null;
  const a = fixes[i]!;
  const b = fixes[i + 1]!;
  const part = (time - a.time) / (b.time - a.time);
  const mix = (from: number, to: number): number => from + part * (to - from);
  const before = motion(fixes, i);
  const after = motion(fixes, i + 1);
  const east = mix(before.east, after.east);
  const north = mix(before.north, after.north);
  const latitude = mix(a.latitudeDeg, b.latitudeDeg);
  const longitude = mix(a.longitudeDeg, b.longitudeDeg);
  const center = mix(a.centralPressureHpa, b.centralPressureHpa) * 100;
  const radius = mix(a.maxWindRadiusM, b.maxWindRadiusM);
  const layer = options.boundaryLayerFactor ?? 0.9;

  const deficit = Math.max(100, BACKGROUND_HPA * 100 - center);
  const speed = (mix(a.maxWindMps, b.maxWindMps) - Math.hypot(east, north)) / layer;
  const shape = Math.min(2.5, Math.max(1, (AIR_DENSITY * Math.E * speed * speed) / deficit));

  let degreesEast = place.longitudeDeg - longitude;
  degreesEast -= 360 * Math.round(degreesEast / 360);
  const dx = degreesEast * RADIANS;
  const dy = (place.latitudeDeg - latitude) * RADIANS;
  const angle = Math.atan2(dy, dx);
  const distance = haversine(dx, dy, latitude, place.latitudeDeg);
  const coriolis = Math.abs(2 * EARTH_ROTATION * Math.sin(place.latitudeDeg * RADIANS));

  const ratio = distance > 0 ? (radius / distance) ** shape : Infinity;
  const pressure = center + deficit * Math.exp(-ratio);
  const swirl = ratio === Infinity ? 0 : ratio * Math.exp(1 - ratio) * speed * speed;
  const around =
    (Math.sqrt(swirl + 0.25 * distance * distance * coriolis * coriolis) - 0.5 * distance * coriolis) * layer;
  const carried = speed === 0 ? 0 : Math.abs(around) / speed;
  const turn = latitude < 0 ? -1 : 1;
  const averaging = options.averagingMinutes === 10 ? 1 : ONE_TO_TEN_MINUTES;
  const value = {
    eastMps: (-turn * around * Math.sin(angle) + carried * east) * averaging,
    northMps: (turn * around * Math.cos(angle) + carried * north) * averaging,
    pressureHpa: pressure / 100,
    distanceM: distance,
    centralPressureHpa: center / 100,
  };
  return Number.isNaN(value.eastMps + value.northMps + value.pressureHpa) ? null : value;
}
