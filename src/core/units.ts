/** Exact conversion factors. Values are stored in metres, metres per second and hectopascals. */

export const METRES_PER_NAUTICAL_MILE = 1852;
export const MPS_PER_KNOT = 1852 / 3600;
export const MS_PER_HOUR = 3_600_000;

export const nauticalMilesToMetres = (nauticalMiles: number): number =>
  nauticalMiles * METRES_PER_NAUTICAL_MILE;
export const metresToNauticalMiles = (metres: number): number => metres / METRES_PER_NAUTICAL_MILE;
export const knotsToMps = (knots: number): number => knots * MPS_PER_KNOT;
export const mpsToKnots = (mps: number): number => mps / MPS_PER_KNOT;

/** Accepts -180 to 360 degrees and returns the same place from -180 up to, not including, 180. */
export function normalizeLongitude(degrees: number): number {
  if (!Number.isFinite(degrees) || degrees < -180 || degrees > 360) {
    throw new RangeError(`longitude ${degrees} is outside -180 to 360 degrees`);
  }
  return degrees >= 180 ? degrees - 360 : degrees;
}

export function checkLatitude(degrees: number): number {
  if (!Number.isFinite(degrees) || degrees < -90 || degrees > 90) {
    throw new RangeError(`latitude ${degrees} is outside -90 to 90 degrees`);
  }
  return degrees;
}
