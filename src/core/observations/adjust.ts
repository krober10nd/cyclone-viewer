/**
 * Fits a track to observations.
 *
 * One weighted least-squares fit over the whole period, held close to the original track and smooth
 * in time. See docs/observations.md and the design of the OpenSpec change adjust-to-observations.
 */
import { intervalOf, type VortexFix } from '../adcirc/vortex.ts';
import { allValues, editTrack, type Quantity, type Track } from '../track.ts';
import { MS_PER_HOUR } from '../units.ts';
import { LIMITS } from '../validate.ts';
import {
  compareSources,
  METRES_PER_DEGREE,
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

export interface AdjustOptions extends CompareOptions {
  /**
   * Whether to fit the maximum wind, which is the usual. In this vortex it also sets how sharply
   * pressure falls toward the center, so a fitted value suits the vortex and is not an estimate of
   * intensity.
   */
  readonly maxWind?: 'keep' | 'adjust';
  /** False leaves out the check on omitted sources, which takes one more fit for each source. */
  readonly check?: boolean;
}

const PARTS = ['east', 'north', 'maxWind', 'deficit', 'radius'] as const;

/** Changes at one fix: metres east and north, and logarithms of factors. */
type Change = [number, number, number, number, number];

function changed(fix: VortexFix, x: ArrayLike<number>): VortexFix {
  const background = LIMITS.symmetricBackgroundHpa;
  return {
    time: fix.time,
    latitudeDeg: fix.latitudeDeg + x[1]! / METRES_PER_DEGREE,
    longitudeDeg: fix.longitudeDeg + x[0]! / METRES_PER_DEGREE / Math.cos((fix.latitudeDeg * Math.PI) / 180),
    maxWindMps: fix.maxWindMps * Math.exp(x[2]!),
    centralPressureHpa: background - (background - fix.centralPressureHpa) * Math.exp(x[3]!),
    maxWindRadiusM: fix.maxWindRadiusM * Math.exp(x[4]!),
  };
}

interface Fit {
  /** By fix on a whole hour. */
  readonly changes: readonly Change[];
  readonly deviations: readonly Change[];
  readonly before: Change;
  /** How many times larger than expected the squared misfit of each source is. At least 1. */
  readonly factors: ReadonlyMap<string, number>;
}

function fit(p: Prepared, sources: readonly Source[], keepWind: boolean): Fit {
  const s = p.settings;
  const before: Change = [s.positionM, s.positionM, keepWind ? 0 : s.maxWindPart, s.pressureDeficitPart, s.maxWindRadiusPart];
  const n = p.fixes.length;
  const size = 5 * n;
  const rows = sources.flatMap((source) => source.rows);

  // Errors of neighboring fixes go together. The small term keeps the factor stable.
  const correlation = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const apart = (p.fixes[i]!.time - p.fixes[j]!.time) / MS_PER_HOUR / s.correlationHours;
      correlation[i * n + j] = Math.exp(-0.5 * apart * apart) + (i === j ? 1e-6 : 0);
    }
  }
  const smooth = cholesky(correlation, n);
  /** From independent unknowns z to changes in expected errors: one block for each of the five parts. */
  const toUnits = (z: Float64Array): Float64Array => {
    const x = new Float64Array(size);
    for (let q = 0; q < 5; q++) {
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = 0; j <= i; j++) sum += smooth[i * n + j]! * z[q * n + j]!;
        x[q * n + i] = sum;
      }
    }
    return x;
  };
  const at = (x: Float64Array, i: number): Change => before.map((b, q) => b * x[q * n + i]!) as Change;
  const fixesOf = (x: Float64Array): VortexFix[] => p.fixes.map((fix, i) => changed(fix, at(x, i)));
  const misfits = (fixes: readonly VortexFix[]): Float64Array => {
    const calculated = sources.flatMap((source) => source.predict(fixes));
    return Float64Array.from(rows, (r, i) => (r.observed - calculated[i]!) / r.error);
  };
  const weights = Float64Array.from(rows, (r) => 1 / r.repeats);
  const cost = (z: Float64Array, e: Float64Array): number => {
    let sum = 0;
    for (const v of z) sum += v * v;
    e.forEach((v, i) => (sum += weights[i]! * v * v));
    return sum / 2;
  };

  let z = new Float64Array(size);
  let x = toUnits(z);
  let error = misfits(fixesOf(x));
  let normal = new Float64Array(size * size);
  let gradient = new Float64Array(size);
  const factors = new Map<string, number>();

  /** Normal matrix and gradient at the present state. A value depends on three fixes at most. */
  const linearize = (): void => {
    const fixes = fixesOf(x);
    const inner = new Float64Array(size * size);
    const pull = new Float64Array(size);
    const step = 1e-4;
    let firstRow = 0;
    for (const source of sources) {
      const i = intervalOf(p.fixes, source.time)!;
      const now = source.predict(fixes);
      const columns: number[] = [];
      const slopes: number[][] = [];
      for (let k = Math.max(0, i - 1); k <= i + 1; k++) {
        for (let q = 0; q < 5; q++) {
          if (before[q] === 0) continue;
          const moved = at(x, k);
          moved[q]! += step * before[q]!;
          const trial = [...fixes];
          trial[k] = changed(p.fixes[k]!, moved);
          columns.push(q * n + k);
          slopes.push(source.predict(trial).map((value, m) => (value - now[m]!) / source.rows[m]!.error / step));
        }
      }
      for (let m = 0; m < source.rows.length; m++) {
        const w = weights[firstRow + m]!;
        columns.forEach((c, a) => {
          pull[c]! += w * slopes[a]![m]! * error[firstRow + m]!;
          columns.forEach((d, b) => (inner[c * size + d]! += w * slopes[a]![m]! * slopes[b]![m]!));
        });
      }
      firstRow += source.rows.length;
    }
    // Change to the independent unknowns, block by block: L' N L + I.
    normal = new Float64Array(size * size);
    for (let q = 0; q < 5; q++) {
      for (let r = 0; r < 5; r++) {
        const half = new Float64Array(n * n);
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            let sum = 0;
            for (let k = j; k < n; k++) sum += inner[(q * n + i) * size + r * n + k]! * smooth[k * n + j]!;
            half[i * n + j] = sum;
          }
        }
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            let sum = 0;
            for (let k = i; k < n; k++) sum += smooth[k * n + i]! * half[k * n + j]!;
            normal[(q * n + i) * size + r * n + j] = sum + (q === r && i === j ? 1 : 0);
          }
        }
      }
    }
    gradient = new Float64Array(size);
    for (let q = 0; q < 5; q++) {
      for (let j = 0; j < n; j++) {
        let sum = -z[q * n + j]!;
        for (let k = j; k < n; k++) sum += smooth[k * n + j]! * pull[q * n + k]!;
        gradient[q * n + j] = sum;
      }
    }
  };

  for (let round = 0; round < 40; round++) {
    let damping = 1e-3;
    let best = cost(z, error);
    for (let iteration = 0; iteration < 20; iteration++) {
      linearize();
      let gained = 0;
      for (; damping < 1e7; damping *= 10) {
        const damped = normal.slice();
        for (let i = 0; i < size; i++) damped[i * size + i]! *= 1 + damping;
        const d = solve(cholesky(damped, size), gradient);
        const nextZ = z.map((v, i) => v + d[i]!);
        const nextX = toUnits(nextZ);
        const nextError = misfits(fixesOf(nextX));
        const next = cost(nextZ, nextError);
        if (next < best) {
          gained = best - next;
          [z, x, error, best] = [nextZ, nextX, nextError, next];
          break;
        }
      }
      damping = Math.max(damping / 10, 1e-6);
      if (gained <= 1e-6 * best) break;
    }
    // A station or pass that disagrees more than expected counts for less, as a whole.
    let moved = 0;
    for (const [group, list] of Map.groupBy(rows.map((_, i) => i), (i) => rows[i]!.group)) {
      const factor = Math.max(1, list.reduce((sum, i) => sum + error[i]! ** 2, 0) / list.length);
      moved = Math.max(moved, Math.abs(factor / (factors.get(group) ?? 1) - 1));
      factors.set(group, factor);
      for (const i of list) weights[i] = 1 / (rows[i]!.repeats * factor);
    }
    if (moved < 1e-3) break;
  }

  linearize();
  const factor = cholesky(normal, size);
  const deviations = p.fixes.map((_, i) =>
    before.map((b, q) => {
      const row = new Float64Array(size);
      for (let j = 0; j <= i; j++) row[q * n + j] = smooth[i * n + j]!;
      return b * Math.sqrt(forward(factor, row).reduce((sum, v) => sum + v * v, 0));
    }) as Change,
  );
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
  /** How many times larger than expected the squared misfit of each source is. At least 1. */
  readonly factors: ReadonlyMap<string, number>;
  /** Each station or pass compared with a track fitted to the others. Empty if there is only one. */
  readonly check: readonly LeftOutSource[];
  readonly checkBefore: Misfit;
  readonly checkAfter: Misfit;
  /**
   * True if, at sources that were left out, neither pressure nor wind got worse overall and one got
   * better. Null if nothing was checked, as with a single source.
   */
  readonly supported: boolean | null;
}

/** Above this share of the expected error, a value is left as it was. */
const LITTLE_INFORMATION = 0.99;

export function adjustToObservations(track: Track, observed: ObservationSet, options: AdjustOptions = {}): Adjustment {
  const p = prepare(track, observed, options);
  const keepWind = options.maxWind === 'keep';
  const apply = (f: Fit): VortexFix[] => p.fixes.map((fix, i) => changed(fix, f.changes[i]!));

  const groups = [...Map.groupBy(p.sources, (s) => s.name)];
  const check =
    groups.length < 2 || options.check === false
      ? []
      : groups.map(([name, own]): LeftOutSource => {
          const others = p.sources.filter((s) => s.name !== name);
          return {
            name,
            satellite: own[0]!.satellite,
            before: compareSources(own, p.fixes).overall,
            after: compareSources(own, apply(fit(p, others, keepWind))).overall,
          };
        });
  const checkBefore = overallMisfit(check.map((c) => c.before));
  const checkAfter = overallMisfit(check.map((c) => c.after));
  const gains = (['pressureHpa', 'windMps'] as const).flatMap((q) =>
    checkBefore[q] === null || checkAfter[q] === null ? [] : [checkBefore[q] - checkAfter[q]],
  );
  const supported = check.length === 0 ? null : gains.every((g) => g >= 0) && gains.some((g) => g > 0);

  const f = fit(p, p.sources, keepWind);
  const values = adjustedValues(p, f);
  const names = `fitted to ${groups.map(([name]) => name).join(', ')}`;
  let result = p.track;
  for (const v of values) {
    if (v.to === v.from) continue;
    result = editTrack(result, {
      fixIndex: v.fixIndex,
      quantity: v.quantity,
      value: v.to,
      origin: 'calculation',
      reason: v.quantity === 'maxWindMps' ? `suits ADCIRC's symmetric vortex, not an estimate of intensity; ${names}` : names,
      uncertainty: v.uncertainty,
    });
  }
  const rounded = p.fixes.map((fix, k) => {
    const i = p.hourly[k]!;
    const now = allValues(result)[i]!;
    const tenth = (d: number): number => Math.round(d * 10) / 10;
    const whole = (v: number, unit: number): number => Math.round(v / unit) * unit;
    return {
      time: fix.time,
      latitudeDeg: tenth(now.latitudeDeg!),
      longitudeDeg: tenth(now.longitudeDeg! + 360 * Math.round((fix.longitudeDeg - now.longitudeDeg!) / 360)),
      maxWindMps: whole(now.maxWindMps ?? NaN, 1852 / 3600),
      centralPressureHpa: Math.round(now.centralPressureHpa ?? NaN),
      maxWindRadiusM: whole(now.maxWindRadiusM ?? NaN, 1852),
    };
  });
  return {
    track: result,
    values,
    before: compareSources(p.sources, p.fixes),
    after: compareSources(p.sources, rounded),
    leftOut: p.leftOut,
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
    const mix = (list: readonly Change[]): Change =>
      PARTS.map((_, q) => list[k]![q]! + part * (list[k + 1]![q]! - list[k]![q]!)) as Change;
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
    const background = LIMITS.symmetricBackgroundHpa;
    add('latitudeDeg', 1, (v) => v + x[1] / METRES_PER_DEGREE, () => 1 / METRES_PER_DEGREE);
    add('longitudeDeg', 0, (v) => v + x[0] / perDegreeEast, () => 1 / perDegreeEast);
    add('maxWindMps', 2, (v) => v * Math.exp(x[2]), (v) => v);
    if (now.centralPressureHpa !== null && now.centralPressureHpa < background) {
      add('centralPressureHpa', 3, (v) => background - (background - v) * Math.exp(x[3]), (v) => background - v);
    }
    add('maxWindRadiusM', 4, (v) => v * Math.exp(x[4]), (v) => v);
    return values;
  });
}
