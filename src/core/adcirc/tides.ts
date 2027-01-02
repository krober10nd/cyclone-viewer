/**
 * Nodal factors and equilibrium arguments of tidal constituents, which fort.15 holds for the dates of a run.
 *
 * Formulas: Doodson's series for the 18.6-year cycle, as in Pugh, Tides, Surges and Mean Sea-Level (1987),
 * table 4.3, and the mean longitudes of moon and sun as in Schureman (1958).
 */
const DAY = 86_400_000;
const RADIANS = Math.PI / 180;

/** Mean longitudes in degrees: moon, sun, lunar perigee, lunar node, solar perigee. */
function longitudes(time: number): { s: number; h: number; p: number; n: number; p1: number } {
  const d = (time - Date.UTC(1899, 11, 31, 12)) / DAY;
  const t = d / 36525;
  return {
    s: 270.434164 + 13.1763965268 * d - 0.001133 * t * t + 0.0000019 * t ** 3,
    h: 279.696678 + 0.9856473354 * d + 0.000303 * t * t,
    p: 334.329556 + 0.1114040803 * d - 0.010325 * t * t - 0.000012 * t ** 3,
    n: 259.183275 - 0.0529539222 * d + 0.002078 * t * t + 0.000002 * t ** 3,
    p1: 281.220844 + 0.0000470684 * d + 0.000453 * t * t + 0.000003 * t ** 3,
  };
}

/** Factor and phase in degrees, from the longitude of the lunar node. */
type Nodal = (n: number) => readonly [factor: number, phase: number];
const series = (factor: readonly number[], phase: readonly number[]): Nodal => (n) => [
  factor.reduce((sum, a, k) => sum + a * Math.cos(k * n * RADIANS), 0),
  phase.reduce((sum, a, k) => sum + a * Math.sin((k + 1) * n * RADIANS), 0),
];
const NONE: Nodal = () => [1, 0];
const LUNAR2 = series([1.0004, -0.0373, 0.0002], [-2.14]);
const O1 = series([1.0089, 0.1871, -0.0147, 0.0014], [10.8, -1.34, 0.19]);
const K1 = series([1.006, 0.115, -0.0088, 0.0006], [-8.86, 0.68, -0.07]);
const J1 = series([1.0129, 0.1676, -0.017, 0.0016], [-12.94, 1.34, -0.19]);
const K2 = series([1.0241, 0.2863, 0.0083, -0.0015], [-17.74, 0.68, -0.04]);
const MF = series([1.0429, 0.4135, -0.004], [-23.74, 2.68, -0.38]);
const MM = series([1, -0.13, 0.0013], []);
const power = (base: Nodal, k: number): Nodal => (n) => [base(n)[0] ** k, k * base(n)[1]];

/** Multiples of the solar day, s, h, p and p1, a constant in degrees, and the nodal series. */
type Entry = readonly [day: number, s: number, h: number, p: number, p1: number, constant: number, nodal: Nodal];
const TABLE: Readonly<Record<string, Entry>> = {
  SA: [0, 0, 1, 0, -1, 0, NONE],
  SSA: [0, 0, 2, 0, 0, 0, NONE],
  MM: [0, 1, 0, -1, 0, 0, MM],
  MSF: [0, 2, -2, 0, 0, 0, (n) => [LUNAR2(n)[0], -LUNAR2(n)[1]]],
  MF: [0, 2, 0, 0, 0, 0, MF],
  '2Q1': [1, -4, 1, 2, 0, -90, O1],
  Q1: [1, -3, 1, 1, 0, -90, O1],
  RHO1: [1, -3, 3, -1, 0, -90, O1],
  O1: [1, -2, 1, 0, 0, -90, O1],
  P1: [1, 0, -1, 0, 0, -90, NONE],
  S1: [1, 0, 0, 0, 0, 0, NONE],
  K1: [1, 0, 1, 0, 0, 90, K1],
  J1: [1, 1, 1, -1, 0, 90, J1],
  '2N2': [2, -4, 2, 2, 0, 0, LUNAR2],
  MU2: [2, -4, 4, 0, 0, 0, LUNAR2],
  N2: [2, -3, 2, 1, 0, 0, LUNAR2],
  NU2: [2, -3, 4, -1, 0, 0, LUNAR2],
  M2: [2, -2, 2, 0, 0, 0, LUNAR2],
  LDA2: [2, -1, 0, 1, 0, 180, LUNAR2],
  T2: [2, 0, -1, 0, 1, 0, NONE],
  S2: [2, 0, 0, 0, 0, 0, NONE],
  K2: [2, 0, 2, 0, 0, 0, K2],
  MN4: [4, -5, 4, 1, 0, 0, power(LUNAR2, 2)],
  M4: [4, -4, 4, 0, 0, 0, power(LUNAR2, 2)],
  MS4: [4, -2, 2, 0, 0, 0, LUNAR2],
  M6: [6, -6, 6, 0, 0, 0, power(LUNAR2, 3)],
  S4: [4, 0, 0, 0, 0, 0, NONE],
  M8: [8, -8, 8, 0, 0, 0, power(LUNAR2, 4)],
};
const SPEEDS = { day: 15, s: 13.1763965268 / 24, h: 0.9856473354 / 24, p: 0.1114040803 / 24, p1: 0.0000470684 / 24 };

export interface TideFactors {
  readonly nodalFactor: number;
  /** Degrees at Greenwich, when the run starts. */
  readonly argumentDeg: number;
}

/** Radians per second, or null if the name is not known. */
export function tideFrequency(name: string): number | null {
  const entry = TABLE[name.trim().toUpperCase()];
  if (!entry) return null;
  const [day, s, h, p, p1] = entry;
  return ((day * SPEEDS.day + s * SPEEDS.s + h * SPEEDS.h + p * SPEEDS.p + p1 * SPEEDS.p1) * RADIANS) / 3600;
}

/** Nodal factor and phase in the middle of a run, and the astronomical argument at its start. */
export function tideFactors(name: string, start: number, end: number): TideFactors | null {
  const entry = TABLE[name.trim().toUpperCase()];
  if (!entry) return null;
  const [day, s, h, p, p1, constant, nodal] = entry;
  const at = longitudes(start);
  const hours = (start % DAY) / 3_600_000;
  const [nodalFactor, phase] = nodal(longitudes((start + end) / 2).n);
  const degrees = day * 15 * hours + s * at.s + h * at.h + p * at.p + p1 * at.p1 + constant + phase;
  return { nodalFactor, argumentDeg: degrees - 360 * Math.floor(degrees / 360) };
}
