/**
 * Fits a track to observations.
 *
 * One weighted least-squares fit over the whole period, held close to the original track and smooth
 * in time. See docs/observations.md and the design of the OpenSpec change adjust-to-observations.
 */
import { METRES_PER_DEGREE, type Field } from '../adcirc/field.ts';
import type { GeneralizedFix } from '../adcirc/generalized.ts';
import { intervalOf } from '../adcirc/vortex.ts';
import { allValues, editTrack, RADIUS_QUANTITIES, type Quantity, type Track } from '../track.ts';
import { MS_PER_HOUR } from '../units.ts';
import { LIMITS } from '../validate.ts';
import {
  AdjustmentError,
  compareSources,
  overallMisfit,
  prepare,
  type CompareOptions,
  type Comparison,
  type Misfit,
  type ObservationSet,
  type Prepared,
  type Source,
} from './compare.ts';
import { cholesky, forward, solve } from './matrix.ts';

export const FIT_TO = ['both', 'pressure', 'wind'] as const;
export type FitTo = (typeof FIT_TO)[number];

export interface AdjustOptions extends CompareOptions {
  /**
   * Whether to fit the maximum wind, which is the usual. In this vortex it also sets how sharply
   * pressure falls toward the center, so a fitted value suits the vortex and is not an estimate of
   * intensity.
   */
  readonly maxWind?: 'keep' | 'adjust';
  /**
   * What the track is fitted to. The other quantity is compared all the same, as an independent check.
   *
   * With 'pressure', wind follows from the fitted pressure by the gradient wind balance of the vortex, or
   * stays the track's if maxWind is 'keep'. With 'wind', central pressure stays the track's. Both is the
   * usual. Whether wind can be had from pressure is debated, see docs/observations.md.
   */
  readonly fitTo?: FitTo;
  /** False leaves out the check on omitted sources, which takes one more fit for each source. */
  readonly check?: boolean;
}

const BACKGROUND = LIMITS.symmetricBackgroundHpa;

/**
 * Changes at one fix: metres east and north, then logarithms of factors on the maximum wind, the
 * pressure deficit and the radius of maximum winds. For the generalized vortex, 12 more for the wind
 * radii, in the order of RADIUS_QUANTITIES.
 */
type Change = readonly number[];
const FIRST_RADIUS = 5;
const [MAX_WIND, DEFICIT] = [2, 3];

/** The rows that the track is fitted to. */
const only = (fitTo: FitTo, sources: readonly Source[]): Source[] =>
  fitTo === 'both'
    ? [...sources]
    : sources.flatMap((source) => {
        const kept = source.rows.flatMap((row, m) => ((row.kind === 'pressure') === (fitTo === 'pressure') ? [m] : []));
        if (kept.length === 0) return [];
        return [{ ...source, rows: kept.map((m) => source.rows[m]!), predict: (field: Field) => { const all = source.predict(field); return kept.map((m) => all[m]!); } }];
      });

function changed(fix: GeneralizedFix, x: Change): GeneralizedFix {
  const radiiM = fix.radiiM.map((r, k) => r * Math.exp(x[FIRST_RADIUS + k] ?? 0));
  // A stronger wind cannot reach farther than a weaker one.
  for (let k = 4; k < radiiM.length; k++) if (radiiM[k - 4]! > 0) radiiM[k] = Math.min(radiiM[k]!, radiiM[k - 4]!);
  return {
    time: fix.time,
    latitudeDeg: fix.latitudeDeg + x[1]! / METRES_PER_DEGREE,
    longitudeDeg: fix.longitudeDeg + x[0]! / METRES_PER_DEGREE / Math.cos((fix.latitudeDeg * Math.PI) / 180),
    maxWindMps: fix.maxWindMps * Math.exp(x[2]!),
    centralPressureHpa: BACKGROUND - (BACKGROUND - fix.centralPressureHpa) * Math.exp(x[3]!),
    maxWindRadiusM: fix.maxWindRadiusM * Math.exp(x[4]!),
    radiiM,
  };
}

/** Expected errors of a fix, and a factor of how they go together. Values that are held have no error. */
function expected(p: Prepared, held: ReadonlySet<number>): { before: Change; together: Float64Array } {
  const s = p.settings;
  const first = [s.positionM, s.positionM, s.maxWindPart, s.pressureDeficitPart, s.maxWindRadiusPart].map((v, q) => (held.has(q) ? 0 : v));
  const radii = [s.windRadius34Part, s.windRadius50Part, s.windRadius64Part].flatMap((part) => [part, part, part, part]);
  const before = p.vortex === 'generalized' ? [...first, ...radii] : first;
  const m = before.length;
  const correlation = new Float64Array(m * m);
  for (let q = 0; q < m; q++) {
    for (let r = 0; r < m; r++) {
      const [a, b] = [q - FIRST_RADIUS, r - FIRST_RADIUS];
      if (a < 0 || b < 0) correlation[q * m + r] = q === r ? 1 : 0;
      else {
        const quadrants = [0, 1, 2, 1][Math.abs(a - b) % 4]!;
        const thresholds = Math.abs((a >> 2) - (b >> 2));
        correlation[q * m + r] = s.quadrantCorrelation ** quadrants * s.thresholdCorrelation ** thresholds;
      }
    }
  }
  return { before, together: cholesky(correlation, m) };
}

/** Whether a value of a fix has any effect on the vortex. */
function matters(p: Prepared, k: number, q: number): boolean {
  if (p.vortex === 'symmetric' || q < 4) return true;
  const { radiiM } = p.fixes[k]!;
  return q === 4 ? radiiM.every((r) => r === 0) : radiiM[q - FIRST_RADIUS]! > 0;
}

interface Fit {
  /** By fix on a whole hour. */
  readonly changes: readonly Change[];
  readonly deviations: readonly Change[];
  readonly before: Change;
  /** How many times larger than expected the squared misfit of each source is. At least 1. */
  readonly factors: ReadonlyMap<string, number>;
}

/** The unknowns of a fit, and how independent ones become changes of the track. */
interface Unknowns {
  readonly before: Change;
  readonly n: number;
  readonly size: number;
  /** From independent unknowns z to changes x = L z. Value q of fix i has index q n + i. */
  readonly l: Float64Array;
  readonly at: (x: Float64Array, i: number) => number[];
  readonly fixesOf: (x: Float64Array) => GeneralizedFix[];
}

function unknowns(p: Prepared, held: ReadonlySet<number>): Unknowns {
  const { before, together } = expected(p, held);
  const parts = before.length;
  const n = p.fixes.length;
  const size = parts * n;
  // Errors of neighboring fixes go together. The small term keeps the factor stable.
  const correlation = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const apart = (p.fixes[i]!.time - p.fixes[j]!.time) / MS_PER_HOUR / p.settings.correlationHours;
      correlation[i * n + j] = Math.exp(-0.5 * apart * apart) + (i === j ? 1e-6 : 0);
    }
  }
  const smooth = cholesky(correlation, n);
  // L is the product of the factor over values and the one over time, in expected errors.
  const l = new Float64Array(size * size);
  for (let a = 0; a < size; a++) {
    for (let b = 0; b < size; b++) {
      const [q, i, r, j] = [Math.floor(a / n), a % n, Math.floor(b / n), b % n];
      l[a * size + b] = before[q]! * together[q * parts + r]! * smooth[i * n + j]!;
    }
  }
  const at = (x: Float64Array, i: number): number[] => before.map((_, q) => x[q * n + i]!);
  return { before, n, size, l, at, fixesOf: (x) => p.fixes.map((fix, i) => changed(fix, at(x, i))) };
}

/** How the values of a source change with the unknowns x, in expected errors. A value depends on three fixes at most. */
function slopesAround(p: Prepared, u: Unknowns, x: Float64Array): (source: Source) => { columns: number[]; slopes: number[][] } {
  const fixes = u.fixesOf(x);
  const now = p.field(fixes, true);
  const step = 1e-4;
  /** The field with one value of one fix moved a little. Made once, for all sources that need it. */
  const moved = new Map<number, Field>();
  const trial = (q: number, k: number): Field => {
    const known = moved.get(q * u.n + k);
    if (known) return known;
    const change = u.at(x, k);
    change[q]! += step * u.before[q]!;
    const field = p.field(fixes.with(k, changed(p.fixes[k]!, change)), true);
    moved.set(q * u.n + k, field);
    return field;
  };
  return (source) => {
    const i = intervalOf(p.fixes, source.time)!;
    const base = source.predict(now);
    const columns: number[] = [];
    const slopes: number[][] = [];
    for (let k = Math.max(0, i - 1); k <= i + 1; k++) {
      for (let q = 0; q < u.before.length; q++) {
        if (u.before[q] === 0 || !matters(p, k, q)) continue;
        columns.push(q * u.n + k);
        slopes.push(source.predict(trial(q, k)).map((v, m) => (v - base[m]!) / source.rows[m]!.error / (step * u.before[q]!)));
      }
    }
    return { columns, slopes };
  };
}

/**
 * For each row of a source, how much its value could differ from the track's only because the track is
 * uncertain: a variance, in squares of the row's own expected error.
 */
export function varianceFromTrack(p: Prepared): (source: Source) => number[] {
  const u = unknowns(p, new Set());
  const slopesOf = slopesAround(p, u, new Float64Array(u.size));
  return (source) => {
    const { columns, slopes } = slopesOf(source);
    return source.rows.map((_, m) => {
      const inZ = new Float64Array(u.size);
      columns.forEach((c, a) => {
        for (let b = 0; b < u.size; b++) inZ[b]! += slopes[a]![m]! * u.l[c * u.size + b]!;
      });
      return inZ.reduce((sum, v) => sum + v * v, 0);
    });
  };
}

function fit(p: Prepared, sources: readonly Source[], held: ReadonlySet<number>): Fit {
  const u = unknowns(p, held);
  const { before, n, size, l, at, fixesOf } = u;
  const rows = sources.flatMap((source) => source.rows);
  const toChanges = (z: Float64Array): Float64Array => {
    const x = new Float64Array(size);
    for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) x[a]! += l[a * size + b]! * z[b]!;
    return x;
  };
  const misfits = (x: Float64Array): Float64Array => {
    const field = p.field(fixesOf(x), true);
    const calculated = sources.flatMap((source) => source.predict(field));
    return Float64Array.from(rows, (r, i) => (r.observed - calculated[i]!) / r.error);
  };
  const groups = [...Map.groupBy(rows.keys(), (i) => rows[i]!.group).values()];
  /**
   * How many times larger than expected the squared misfit of a group is, at least 1. A station or pass
   * that disagrees more than expected counts for less, as a whole.
   */
  const factorOf = (list: readonly number[], e: Float64Array): number =>
    Math.max(1, list.reduce((sum, i) => sum + e[i]! ** 2, 0) / list.length);
  const weights = Float64Array.from(rows, (r) => 1 / r.repeats);
  const weigh = (e: Float64Array): void => {
    for (const list of groups) for (const i of list) weights[i] = 1 / (rows[i]!.repeats * factorOf(list, e));
  };
  /** What the fit makes as small as it can. With judge, large misfits grow as a logarithm, as the weights imply. */
  const cost = (z: Float64Array, e: Float64Array, judge: boolean): number => {
    let sum = 0;
    for (const v of z) sum += v * v;
    for (const list of groups) {
      const square = list.reduce((total, i) => total + e[i]! ** 2, 0) / list.length;
      sum += (list.length / rows[list[0]!]!.repeats) * (judge && square > 1 ? 1 + Math.log(square) : square);
    }
    return sum / 2;
  };

  let z = new Float64Array(size);
  let x = toChanges(z);
  let error = misfits(x);
  let normal = new Float64Array(size * size);
  let gradient = new Float64Array(size);

  /** Normal matrix and gradient at the present state. */
  const linearize = (): void => {
    const slopesOf = slopesAround(p, u, x);
    const inner = new Float64Array(size * size);
    const pull = new Float64Array(size);
    let firstRow = 0;
    for (const source of sources) {
      const { columns, slopes } = slopesOf(source);
      for (let m = 0; m < source.rows.length; m++) {
        const w = weights[firstRow + m]!;
        columns.forEach((c, a) => {
          pull[c]! += w * slopes[a]![m]! * error[firstRow + m]!;
          columns.forEach((d, b) => (inner[c * size + d]! += w * slopes[a]![m]! * slopes[b]![m]!));
        });
      }
      firstRow += source.rows.length;
    }
    // Change to the independent unknowns: L' N L + I.
    const half = new Float64Array(size * size);
    for (let a = 0; a < size; a++) {
      for (let k = 0; k < size; k++) {
        const v = inner[a * size + k]!;
        if (v !== 0) for (let b = 0; b <= k; b++) half[a * size + b]! += v * l[k * size + b]!;
      }
    }
    normal = new Float64Array(size * size);
    gradient = new Float64Array(size);
    for (let k = 0; k < size; k++) {
      for (let a = 0; a <= k; a++) {
        const v = l[k * size + a]!;
        if (v === 0) continue;
        gradient[a]! += v * pull[k]!;
        for (let b = 0; b < size; b++) normal[a * size + b]! += v * half[k * size + b]!;
      }
    }
    for (let a = 0; a < size; a++) {
      normal[a * size + a]! += 1;
      gradient[a]! -= z[a]!;
    }
  };

  /** Steps downhill until little is gained. */
  const descend = (judge: boolean): number => {
    let damping = 1e-3;
    let best = cost(z, error, judge);
    for (let round = 0; round < 100; round++) {
      if (judge) weigh(error);
      linearize();
      const from = best;
      for (; damping < 1e7; damping *= 10) {
        const damped = normal.slice();
        for (let i = 0; i < size; i++) damped[i * size + i]! *= 1 + damping;
        const d = solve(cholesky(damped, size), gradient);
        const nextZ = z.map((v, i) => v + d[i]!);
        const nextX = toChanges(nextZ);
        const nextError = misfits(nextX);
        const next = cost(nextZ, nextError, judge);
        if (next < best) {
          [z, x, error, best] = [nextZ, nextX, nextError, next];
          break;
        }
      }
      damping = Math.max(damping / 10, 1e-6);
      if (from - best <= 1e-5 * from) break;
    }
    return best;
  };
  // There can be more than one low point. One search starts from the track, and one from a fit in which
  // every source counts alike. The lower end is taken.
  const first = { cost: descend(true), z, x, error };
  [z, x, error] = [new Float64Array(size), new Float64Array(size), misfits(new Float64Array(size))];
  weights.forEach((_, i) => (weights[i] = 1 / rows[i]!.repeats));
  descend(false);
  if (descend(true) > first.cost) ({ z, x, error } = first);
  weigh(error);

  linearize();
  const factor = cholesky(normal, size);
  const deviations = p.fixes.map((_, i) =>
    before.map((_b, q) => {
      const row = l.slice((q * n + i) * size, (q * n + i + 1) * size);
      return Math.sqrt(forward(factor, row).reduce((sum, v) => sum + v * v, 0));
    }),
  );
  const factors = new Map(groups.map((list) => [rows[list[0]!]!.group, factorOf(list, error)]));
  return { changes: p.fixes.map((_, i) => at(x, i)), deviations, before, factors };
}

export interface LeftOutSource {
  readonly name: string;
  readonly satellite: boolean;
  readonly before: Misfit;
  readonly after: Misfit;
}

/** What happened to one value of one fix. */
export interface AdjustedValue {
  readonly fixIndex: number;
  readonly time: number;
  readonly quantity: Quantity;
  readonly from: number;
  readonly to: number;
  /** One standard deviation, in the unit of the quantity. */
  readonly uncertainty: number;
  /** Uncertainty over what was expected of the original. Near 1, the observations say little. */
  readonly remaining: number;
}

export interface Adjustment {
  /** The track with the adjustment as edits. The original values are still in it. */
  readonly track: Track;
  /** Every fitted value, including those that observations did not improve and were not changed. */
  readonly values: readonly AdjustedValue[];
  readonly before: Omit<Comparison, 'leftOut'>;
  /** With the values in the whole units that fort.22 holds. */
  readonly after: Omit<Comparison, 'leftOut'>;
  readonly leftOut: Comparison['leftOut'];
  readonly fitTo: FitTo;
  /** How many times larger than expected the squared misfit of each source is. At least 1. */
  readonly factors: ReadonlyMap<string, number>;
  /** Each station or pass compared with a track fitted to the others. Empty if there is only one. */
  readonly check: readonly LeftOutSource[];
  readonly checkBefore: Misfit;
  readonly checkAfter: Misfit;
  /**
   * True if, at sources that were left out, neither pressure nor wind got worse overall and the error of
   * one fell by 2 percent or more. Null if nothing was checked, as with a single source.
   */
  readonly supported: boolean | null;
}

/** A smaller gain at omitted sources is taken as none. */
const CLEAR_GAIN = 0.02;

/** What became of sources that were left out of the fit, for people. */
export function describeGain(a: Pick<Adjustment, 'checkBefore' | 'checkAfter'>): string {
  const parts = ([['pressure', 'pressureHpa'], ['wind', 'windMps']] as const).flatMap(([name, q]) => {
    const [before, after] = [a.checkBefore[q], a.checkAfter[q]];
    if (before === null || after === null) return [];
    const gain = 1 - after / before;
    return [`${name} ${gain < 0 ? 'got worse' : gain < CLEAR_GAIN ? 'stayed about the same' : 'improved'}`];
  });
  return parts.join(' and ');
}

/** Above this share of the expected error, a value is left as it was. */
const LITTLE_INFORMATION = 0.99;

export function adjustToObservations(track: Track, observed: ObservationSet, options: AdjustOptions = {}): Adjustment {
  const p = prepare(track, observed, options);
  const fitTo = options.fitTo ?? 'both';
  const used = only(fitTo, p.sources);
  if (used.length === 0) throw new AdjustmentError(`there is no usable ${fitTo} among the observations`);
  const held = new Set([...(options.maxWind === 'keep' ? [MAX_WIND] : []), ...(fitTo === 'wind' ? [DEFICIT] : [])]);
  const original = p.field(p.fixes);
  const apply = (f: Fit): Field => p.field(p.fixes.map((fix, i) => changed(fix, f.changes[i]!)));

  const f = fit(p, used, held);
  const groups = [...Map.groupBy(p.sources, (s) => s.name)];
  const fitted = new Set(used.map((s) => s.name));
  const check =
    groups.length < 2 || options.check === false || fitted.size < 2
      ? []
      : groups.map(([name, own]): LeftOutSource => {
          // A source that the fit did not use is left out already.
          const without = fitted.has(name) ? fit(p, used.filter((s) => s.name !== name), held) : f;
          return {
            name,
            satellite: own[0]!.satellite,
            before: compareSources(own, original).overall,
            after: compareSources(own, apply(without)).overall,
          };
        });
  const checkBefore = overallMisfit(check.map((c) => c.before));
  const checkAfter = overallMisfit(check.map((c) => c.after));
  const gains = (['pressureHpa', 'windMps'] as const).flatMap((q) =>
    checkBefore[q] === null || checkAfter[q] === null ? [] : [1 - checkAfter[q] / checkBefore[q]],
  );
  const supported = check.length === 0 ? null : gains.every((g) => g >= 0) && gains.some((g) => g >= CLEAR_GAIN);

  const values = adjustedValues(p, f);
  const names = `fitted to ${fitTo === 'both' ? '' : `${fitTo} only, at `}${[...fitted].join(', ')}`;
  let result = p.track;
  for (const v of values) {
    if (v.to === v.from) continue;
    result = editTrack(result, {
      fixIndex: v.fixIndex,
      quantity: v.quantity,
      value: v.to,
      origin: 'calculation',
      reason: v.quantity === 'maxWindMps' ? `suits ADCIRC's ${p.vortex} vortex, not an estimate of intensity; ${names}` : names,
      uncertainty: v.uncertainty,
    });
  }
  const all = allValues(result);
  const rounded = p.fixes.map((fix, k): GeneralizedFix => {
    const now = all[p.hourly[k]!]!;
    const tenth = (d: number): number => Math.round(d * 10) / 10;
    const whole = (v: number, unit: number): number => Math.round(v / unit) * unit;
    return {
      time: fix.time,
      latitudeDeg: tenth(now.latitudeDeg!),
      longitudeDeg: tenth(now.longitudeDeg! + 360 * Math.round((fix.longitudeDeg - now.longitudeDeg!) / 360)),
      maxWindMps: whole(now.maxWindMps ?? NaN, 1852 / 3600),
      centralPressureHpa: Math.round(now.centralPressureHpa ?? NaN),
      maxWindRadiusM: whole(now.maxWindRadiusM ?? NaN, 1852),
      radiiM: RADIUS_QUANTITIES.map((q) => whole(now[q] ?? 0, 1852)),
    };
  });
  return {
    track: result,
    values,
    before: compareSources(p.sources, original),
    after: compareSources(p.sources, p.field(rounded)),
    leftOut: p.leftOut,
    fitTo,
    factors: f.factors,
    check,
    checkBefore,
    checkAfter,
    supported,
  };
}

function adjustedValues(p: Prepared, f: Fit): AdjustedValue[] {
  const all = allValues(p.track);
  const first = p.fixes[0]!.time;
  const last = p.fixes.at(-1)!.time;
  return p.track.fixes.flatMap((fix, fixIndex): AdjustedValue[] => {
    if (fix.time < first || fix.time > last) return [];
    // ADCIRC does not read a fix between hours. It is moved with its neighbors, to stay in line.
    const k = intervalOf(p.fixes, fix.time)!;
    const part = (fix.time - p.fixes[k]!.time) / (p.fixes[k + 1]!.time - p.fixes[k]!.time);
    const mix = (list: readonly Change[]): number[] =>
      f.before.map((_, q) => list[k]![q]! + part * (list[k + 1]![q]! - list[k]![q]!));
    const x = mix(f.changes);
    const sd = mix(f.deviations);
    const now = all[fixIndex]!;
    const values: AdjustedValue[] = [];
    const add = (quantity: Quantity, q: number, to: (from: number) => number, slope: (to: number) => number): void => {
      const from = now[quantity];
      if (from === null || f.before[q] === 0) return;
      const remaining = sd[q]! / f.before[q]!;
      const value = remaining > LITTLE_INFORMATION ? from : to(from);
      values.push({ fixIndex, time: fix.time, quantity, from, to: value, uncertainty: sd[q]! * slope(value), remaining });
    };
    const perDegreeEast = METRES_PER_DEGREE * Math.cos((now.latitudeDeg! * Math.PI) / 180);
    add('latitudeDeg', 1, (v) => v + x[1]! / METRES_PER_DEGREE, () => 1 / METRES_PER_DEGREE);
    add('longitudeDeg', 0, (v) => v + x[0]! / perDegreeEast, () => 1 / perDegreeEast);
    add('maxWindMps', 2, (v) => v * Math.exp(x[2]!), (v) => v);
    if (now.centralPressureHpa !== null && now.centralPressureHpa < BACKGROUND) {
      add('centralPressureHpa', 3, (v) => BACKGROUND - (BACKGROUND - v) * Math.exp(x[3]!), (v) => BACKGROUND - v);
    }
    const radii = p.vortex === 'generalized' ? RADIUS_QUANTITIES.filter((q) => now[q]) : [];
    // The generalized vortex reads the radius of maximum winds only where there are no wind radii.
    if (radii.length === 0) add('maxWindRadiusM', 4, (v) => v * Math.exp(x[4]!), (v) => v);
    for (const q of radii) {
      const i = RADIUS_QUANTITIES.indexOf(q);
      const outer = values.find((v) => v.quantity === RADIUS_QUANTITIES[i - 4])?.to ?? Infinity;
      add(q, FIRST_RADIUS + i, (v) => Math.min(outer, v * Math.exp(x[FIRST_RADIUS + i]!)), (v) => v);
    }
    return values;
  });
}
