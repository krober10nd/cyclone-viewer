/**
 * Wind barbs by the convention of the World Meteorological Organization: the staff points to where the
 * wind comes from, a half barb is 5 knots, a full barb 10 and a pennant 50. Barbs stand on the side of
 * lower pressure, which is clockwise of the staff in the northern hemisphere.
 */

export interface BarbCount {
  readonly pennants: number;
  readonly full: number;
  readonly half: number;
}

/** To the nearest 5 knots. */
export function barbCount(knots: number): BarbCount {
  const fives = Math.round(knots / 5);
  return { pennants: Math.floor(fives / 10), full: Math.floor((fives % 10) / 2), half: fives % 2 };
}

/** Distance along the staff from the station, and to its side: positive is clockwise. Staff length is 1. */
export type BarbPoint = readonly [along: number, aside: number];

export interface BarbShape {
  /** True below 2.5 knots, which is drawn as a circle. */
  readonly calm: boolean;
  readonly lines: readonly (readonly BarbPoint[])[];
  readonly pennants: readonly (readonly BarbPoint[])[];
}

const GAP = 0.13;
const HEIGHT = 0.42;
const SLANT = 0.14;

export function barbShape(knots: number, southern = false): BarbShape {
  const { pennants, full, half } = barbCount(knots);
  if (pennants + full + half === 0) return { calm: true, lines: [], pennants: [] };
  const side = southern ? -1 : 1;
  const lines: BarbPoint[][] = [[[0, 0], [1, 0]]];
  const flags: BarbPoint[][] = [];
  let at = 1;
  for (let i = 0; i < pennants; i++) {
    flags.push([[at, 0], [at - GAP * 0.35, side * HEIGHT], [at - GAP * 1.35, 0]]);
    at -= GAP * 1.35;
  }
  if (pennants > 0) at -= GAP * 0.55;
  for (let i = 0; i < full; i++) {
    lines.push([[at, 0], [at + SLANT, side * HEIGHT]]);
    at -= GAP;
  }
  if (half > 0) {
    // A half barb alone stands in from the end, so that it is not taken for a full one.
    if (pennants + full === 0) at -= GAP;
    lines.push([[at, 0], [at + SLANT / 2, (side * HEIGHT) / 2]]);
  }
  return { calm: false, lines, pennants: flags };
}

/** Turns a point of a barb into east and north, for a wind from a direction in degrees. */
export function placeBarb([along, aside]: BarbPoint, fromDeg: number): readonly [east: number, north: number] {
  const a = (fromDeg * Math.PI) / 180;
  return [along * Math.sin(a) + aside * Math.cos(a), along * Math.cos(a) - aside * Math.sin(a)];
}

/** Where a wind toward the east and north comes from, in degrees clockwise from north. */
export const windFrom = (east: number, north: number): number => (Math.atan2(-east, -north) * 180) / Math.PI + (Math.atan2(-east, -north) < 0 ? 360 : 0);

/** Pressure as stations plot it: tens, ones and tenths of a hectopascal, so that 960.7 is 607. */
export const plottedPressure = (hpa: number): string => String(Math.round(hpa * 10) % 1000).padStart(3, '0');
