/**
 * Wind and pressure of ADCIRC's Generalized Asymmetric Holland Model at any point and time.
 *
 * Two parts of ADCIRC work together. A preprocessor (wind/aswip.F) finds, for every wind radius, the
 * radius of maximum winds and shape for which the vortex has that wind at that distance. The model
 * (NWS20GET in src/wind.F, uvpr in wind/vortex.F) then mixes these between quadrants, thresholds and
 * times. Both are followed here as at commit 452678a, with their default settings.
 * tests/reference/generalized.json holds values calculated from that source text.
 *
 * Knots, nautical miles and degrees are used inside, as in ADCIRC.
 */
import type { Position } from '../geometry.ts';
import { THRESHOLDS_KT } from '../track.ts';
import {
  AIR_DENSITY,
  BACKGROUND_HPA,
  EARTH_RADIUS_M,
  EARTH_ROTATION,
  haversine,
  intervalOf,
  motion,
  ONE_TO_TEN_MINUTES,
  RADIANS,
  type VortexFix,
  type VortexValue,
} from './vortex.ts';

const KNOT = 1852 / 3600;
const MILE = 1852;
/** Wind at 10 m over wind above the boundary layer. Fixed for this vortex. */
const LAYER = 0.9;

/** A fix with its wind radii: 34 knots northeast to northwest, then 50, then 64. Zero where there is none. */
export interface GeneralizedFix extends VortexFix {
  readonly radiiM: readonly number[];
}

type Four = [number, number, number, number];

/** One line of the file for one threshold, with what the preprocessor adds to it. */
export interface SolvedRow {
  /** Zero if the fix has no wind radii. */
  readonly thresholdKt: number;
  readonly radiiNm: Readonly<Four>;
  /** Whether the model uses the values of a quadrant. */
  readonly used: Readonly<Four>;
  readonly maxWindRadiusNm: Readonly<Four>;
  /** Exponent of the pressure profile, B. */
  readonly shape: Readonly<Four>;
  /** Largest wind of the vortex above the boundary layer, without the storm's motion. */
  readonly vortexWindKt: Readonly<Four>;
}

export interface SolvedFix {
  readonly time: number;
  readonly fix: GeneralizedFix;
  readonly backgroundHpa: number;
  readonly motionKt: number;
  readonly motionTowardDeg: number;
  /** B of the whole storm, before the Coriolis force is allowed for. */
  readonly shape: number;
  /** Empty if the fix lacks a value that the vortex needs. */
  readonly rows: readonly SolvedRow[];
}

const four = (f: (i: number) => number): Four => [f(0), f(1), f(2), f(3)];

/** Inflow angle in degrees across the circles around the center. */
const inflow = (r: number, peak: number): number =>
  r < peak ? (10 * r) / peak : r < 1.2 * peak ? 10 + 75 * (r / peak - 1) : 25;

/** Wind in m/s above the boundary layer at distance r, for a peak wind v at distance peak. Nautical miles. */
function profile(v: number, peak: number, shape: number, scale: number, r: number, f: number): number {
  const ratio = (peak / r) ** shape;
  const half = (r * MILE * f) / 2;
  return Math.sqrt((v * v + v * peak * MILE * f) * ratio * Math.exp(scale * (1 - ratio)) + half * half) - half;
}

interface Peak {
  readonly radius: number;
  readonly shape: number;
}

/**
 * The radius of maximum winds for which the wind is `wind` at distance r. ADCIRC marches in steps down
 * to 0.0001 nautical miles and lets the shape stop within 0.01 of a first guess, so its answer moves in
 * small jumps.
 * With smooth, both are found to rounding error, as a fit needs.
 */
function findPeak(v: number, wind: number, r: number, f: number, deficitPa: number, first: number, smooth: boolean): Peak {
  const scaleOf = (shape: number, turn: number): number => 1 + turn / (shape * (v * v + turn));
  const shapeOf = (scale: number, turn: number): number =>
    ((v * v + turn) * AIR_DENSITY * Math.exp(scale)) / (scale * deficitPa);
  let shape = first;
  if (smooth) {
    // Shape and scale follow from the radius, so that one search finds all three.
    const settle = (peak: number): number => {
      const turn = v * peak * MILE * f;
      for (let k = 0; k < 400; k++) {
        const last = shape;
        shape = shapeOf(scaleOf(last, turn), turn);
        if (Math.abs(shape - last) <= 1e-13 * shape) break;
      }
      return scaleOf(shape, turn);
    };
    const radius = smoothRoot((peak) => {
      const scale = settle(peak);
      return profile(v, peak, shape, scale, r, f) - wind;
    }, r);
    settle(radius);
    return { radius, shape };
  }
  let scale = 1;
  let radius = r;
  let next = shape;
  for (let round = 0; round < 400; round++) {
    radius = march((peak) => profile(v, peak, shape, scale, r, f) - wind, r);
    const turn = v * radius * MILE * f;
    let nextScale = scaleOf(shape, turn);
    next = shapeOf(nextScale, turn);
    for (let k = 0; k < 400; k++) {
      const last = next;
      nextScale = scaleOf(next, turn);
      next = shapeOf(nextScale, turn);
      if (Math.abs(next - last) <= 0.01) break;
    }
    if (!(Math.abs(shape - next) > 0.01)) break;
    shape = next;
    scale = nextScale;
  }
  return { radius, shape: next };
}

/** findRoot of wind/vortex.F, called three times with finer steps. Without a root, the distance itself. */
function march(f: (x: number) => number, r: number): number {
  let from = 1;
  let step = 1;
  let root = -1;
  for (let pass = 0; pass < 3; pass++) {
    const start = from;
    let a = start;
    let fa = f(a);
    root = -99999;
    for (let k = 1; k <= 400; k++) {
      const b = start + k * step;
      const fb = f(b);
      // At the last step the original finds a root and then discards it.
      if (fa * fb < 0 || Math.abs(fb) > Math.abs(fa)) {
        if (k < 400) root = Math.abs(fb) > Math.abs(fa) ? a : b;
        break;
      }
      a = b;
      fa = fb;
    }
    from = a;
    step *= 0.01;
  }
  return root < 0 ? r : root;
}

/** The wind at r grows with the radius of maximum winds until that reaches r, where it is the peak itself. */
function smoothRoot(f: (x: number) => number, r: number): number {
  let [a, b] = [Math.min(1, r), r];
  let [fa, fb] = [f(a), f(b)];
  if (!(fb > 0)) return r;
  if (fa >= 0) return a;
  let side = 0;
  for (let k = 0; k < 100 && b - a > 1e-12 * r; k++) {
    const x = k % 4 === 3 ? (a + b) / 2 : (a * fb - b * fa) / (fb - fa);
    const fx = f(x);
    if (fx === 0) return x;
    if (fx > 0) {
      [b, fb] = [x, fx];
      if (side === 1) fa /= 2;
      side = 1;
    } else {
      [a, fa] = [x, fx];
      if (side === -1) fb /= 2;
      side = -1;
    }
  }
  return (a + b) / 2;
}

/** Directions of the middle of each quadrant, counterclockwise from east. */
const MIDDLE = four((i) => (45 - 90 * i) * RADIANS);

/** Radii for quadrants where there is none, from those where there is. ADCIRC keeps whole miles. */
function filled(given: Readonly<Four>, whole: (x: number) => number): Four {
  const count = given.filter((r) => r > 0).length;
  const sum = given.reduce((a, b) => a + b, 0);
  return four((i) => {
    if (given[i]! > 0) return given[i]!;
    if (count === 3) return whole(0.5 * (given[(i + 1) % 4]! + given[(i + 3) % 4]!));
    return whole(count === 2 ? 0.25 * sum : 0.5 * sum);
  });
}

/** Solved quadrants, in the smooth version only. */
const quadrants = new Map<string, Peak & { readonly wind: number }>();

function solveFix(fix: GeneralizedFix, speed: number, toward: number, smooth: boolean): SolvedFix {
  const maxWind = fix.maxWindMps / KNOT;
  const background = fix.centralPressureHpa > BACKGROUND_HPA - 1 ? fix.centralPressureHpa + 1 : BACKGROUND_HPA;
  const deficitPa = (background - fix.centralPressureHpa) * 100;
  const f = Math.abs(2 * EARTH_ROTATION * Math.sin(fix.latitudeDeg * RADIANS));
  const carried = 1.5 * speed ** 0.63;
  const east = Math.sin(toward * RADIANS) * carried;
  const north = Math.cos(toward * RADIANS) * carried;
  const peakWind = (maxWind - carried) / LAYER;
  const shape = ((peakWind * KNOT) ** 2 * AIR_DENSITY * Math.E) / deficitPa;
  const rounded = (x: number, digits: number): number => (smooth ? x : Number(x.toFixed(digits)));

  const present = THRESHOLDS_KT.flatMap((thresholdKt, t) => {
    const radii = four((i) => fix.radiiM[4 * t + i]! / MILE);
    return radii.some((r) => r > 0) ? [{ thresholdKt: thresholdKt as number, radii }] : [];
  });
  const common = {
    time: fix.time,
    fix,
    backgroundHpa: background,
    motionKt: smooth ? speed : Math.round(speed),
    motionTowardDeg: smooth ? toward : Math.round(toward),
    shape: rounded(shape, 4),
  };
  if (!(peakWind > 0 && deficitPa > 0) || (present.length === 0 && !(fix.maxWindRadiusM > 0))) return { ...common, rows: [] };
  if (present.length === 0) present.push({ thresholdKt: 0, radii: [0, 0, 0, 0] });

  let innermost: Four = [0, 0, 0, 0];
  const solved = present.toReversed().map(({ thresholdKt, radii }, k) => {
    const wind = thresholdKt === 0 ? maxWind : thresholdKt;
    const r = thresholdKt === 0 ? four(() => fix.maxWindRadiusM / MILE) : filled(radii, smooth ? (x) => x : Math.trunc);
    /** Share of the storm's motion at this wind, so that wind and motion fall off together. */
    const share = (u: number, v: number): number => {
      const along = 2 * u * east + 2 * v * north;
      const rest = carried * carried - (peakWind * LAYER) ** 2;
      const part = (along - Math.sqrt(along * along - 4 * rest * wind * wind)) / (2 * rest);
      return Math.max(Math.min(part, 1), 0);
    };
    const over: boolean[] = [false, false, false, false];
    const vortexWind: Four = [0, 0, 0, 0];
    const radiusWind: Four = [0, 0, 0, 0];
    /** Finds the peak of one quadrant for an inflow angle in degrees. */
    const solveQuadrant = (i: number, angle: number, first: boolean): Peak => {
      const along = MIDDLE[i]! + (90 + angle) * RADIANS;
      if (first || !over[i]) {
        const actual = Math.atan2(peakWind * Math.sin(along) + north, peakWind * Math.cos(along) + east);
        const [u, v] = [wind * Math.cos(actual), wind * Math.sin(actual)];
        const part = share(u, v);
        radiusWind[i] = Math.hypot(u - part * east, v - part * north) / LAYER;
      }
      vortexWind[i] = peakWind;
      if (radiusWind[i]! > peakWind || over[i]) {
        // The wind at the radius is stronger than the maximum leaves room for.
        if (first) over[i] = true;
        if (radii[i]! > 0) {
          const head = east * Math.cos(along) + north * Math.sin(along);
          radiusWind[i] = (-2 * head + Math.sqrt(4 * head * head - 4 * (carried * carried - wind * wind))) / 2 / LAYER;
          vortexWind[i] = radiusWind[i]!;
        } else {
          // The sine is used for both parts in wind/aswip.F.
          const both = wind * Math.sin(toward * RADIANS);
          radiusWind[i] = (wind - share(both, both) * carried) / LAYER;
        }
      }
      return findPeak(vortexWind[i]! * KNOT, radiusWind[i]! * KNOT, r[i]!, f, deficitPa, shape, smooth);
    };

    let peaks: Peak[] = [];
    if (smooth) {
      for (let i = 0; i < 4; i++) {
        // A fit asks for the same quadrant again and again while it changes another.
        const key = [peakWind, wind, r[i], radii[i]! > 0, f, deficitPa, speed, toward, i, innermost[i]].join();
        let known = quadrants.get(key);
        if (!known) {
          let angle = k === 0 ? 25 : inflow(r[i]!, innermost[i]!);
          let peak = solveQuadrant(i, angle, true);
          for (let round = 2; k === 0 && round <= 60; round++) {
            const next = inflow(r[i]!, peak.radius);
            if (Math.abs(next - angle) <= 1e-7) break;
            angle = next;
            peak = solveQuadrant(i, angle, false);
          }
          known = { ...peak, wind: vortexWind[i]! };
          if (quadrants.size >= 20_000) quadrants.clear();
          quadrants.set(key, known);
        }
        peaks.push(known);
        vortexWind[i] = known.wind;
      }
      if (k === 0) innermost = four((i) => peaks[i]!.radius);
    } else {
      let waiting: number[] = [...radii];
      let angle = k === 0 ? four(() => 25) : four((i) => inflow(r[i]!, innermost[i]!));
      for (let round = 1; ; round++) {
        peaks = [0, 1, 2, 3].map((i) => solveQuadrant(i, angle[i]!, round === 1));
        if (k === 0) innermost = four((i) => peaks[i]!.radius);
        const next = four((i) => inflow(r[i]!, innermost[i]!));
        const moving = next.map((a, i) => Math.abs(a - angle[i]!) > 0.2);
        if (!moving.some(Boolean) || round >= (k === 0 ? 300 : 1)) break;
        angle = next;
        waiting = waiting.map((w, i) => (moving[i] ? w : 0));
        if (round === 2 && waiting.every((w) => w === 0)) break;
      }
    }
    return {
      thresholdKt,
      radiiNm: radii,
      maxWindRadiusNm: four((i) => (thresholdKt > 34 && radii[i] === 0 ? 0 : rounded(peaks[i]!.radius, 1))),
      shape: four((i) => rounded(peaks[i]!.shape, 4)),
      vortexWindKt: four((i) => rounded(vortexWind[i]!, 4)),
    };
  });
  const rows = solved.toReversed().map((row, n, all): SolvedRow => ({
    ...row,
    // The outermost threshold always counts, unless two others have a radius in the quadrant.
    used: four((i) => (row.radiiNm[i]! > 0 || (n === 0 && all.filter((o) => o.radiiNm[i]! > 0).length < 2) ? 1 : 0)),
  }));
  return { ...common, rows };
}

/** Solved fixes are kept, because a fit changes one fix at a time. */
const kept = new WeakMap<GeneralizedFix, SolvedFix[]>();

/**
 * Does the preprocessor's work for a whole track. With smooth, without its stepping and rounding, for
 * use in a fit.
 */
export function solveGeneralized(fixes: readonly GeneralizedFix[], smooth = false): SolvedFix[] {
  let toward = 0;
  return fixes.map((fix, i) => {
    const m = motion(fixes, i);
    const [a, b] = [fixes[Math.max(1, i) - 1]!, fixes[Math.max(1, i)]!];
    const apart = haversine(
      (b.longitudeDeg - a.longitudeDeg) * RADIANS,
      (b.latitudeDeg - a.latitudeDeg) * RADIANS,
      a.latitudeDeg,
      b.latitudeDeg,
    );
    let speed = apart / ((b.time - a.time) / 1000) / KNOT;
    if (speed < 1) speed = 1;
    else {
      toward = Math.atan2(m.east, m.north) / RADIANS;
      if (toward < 0) toward += 360;
    }
    if (!smooth) return solveFix(fix, speed, toward, false);
    const known = kept.get(fix) ?? [];
    const same = known.find((s) => s.motionKt === speed && s.motionTowardDeg === toward);
    if (same) return same;
    const solved = solveFix(fix, speed, toward, true);
    kept.set(fix, [...known, solved]);
    return solved;
  });
}

type RowQuantity = 'maxWindRadiusNm' | 'shape' | 'vortexWindKt';

/** Between the thresholds of one quadrant, by distance. */
function byDistance(rows: readonly SolvedRow[], q: number, r: number, what: RowQuantity): number {
  const used = rows.filter((row) => row.used[q] === 1);
  for (let k = 0; k < used.length; k++) {
    const outer = used[k]!;
    const inner = used[k + 1];
    if (!inner || r > outer.radiiNm[q]!) return outer[what][q]!;
    if (r > inner.radiiNm[q]!) {
      const part = (r - inner.radiiNm[q]!) / (outer.radiiNm[q]! - inner.radiiNm[q]!);
      return outer[what][q]! * part + inner[what][q]! * (1 - part);
    }
  }
  return NaN;
}

/** Between the middles of two quadrants, by bearing. */
function byBearing(rows: readonly SolvedRow[], bearing: number, r: number, what: RowQuantity): number {
  const q = bearing <= 45 ? 3 : Math.min(3, Math.ceil((bearing - 45) / 90) - 1);
  const past = bearing <= 45 ? 45 + bearing : bearing - 45 - 90 * q;
  const at = (k: number): number => byDistance(rows, k % 4, r, what);
  if (past < 1) return at(q);
  if (past > 89) return at(q + 1);
  return (at(q) / past ** 2 + at(q + 1) / (90 - past) ** 2) / (1 / past ** 2 + 1 / (90 - past) ** 2);
}

/**
 * The vortex at a place and time, as vortexAt is for the symmetric vortex. Winds of the track are taken
 * as 1-minute averages, because ADCIRC has no setting for others here.
 */
export function generalizedAt(solved: readonly SolvedFix[], time: number, place: Position): VortexValue | null {
  const i = intervalOf(solved, time);
  if (i === null) return null;
  const [a, b] = [solved[i]!, solved[i + 1]!];
  const part = (time - a.fix.time) / (b.fix.time - a.fix.time);
  const mix = (from: number, to: number): number => from + part * (to - from);
  const latitude = mix(a.fix.latitudeDeg, b.fix.latitudeDeg);
  const center = mix(a.fix.centralPressureHpa, b.fix.centralPressureHpa);
  const deficit = mix(a.backgroundHpa, b.backgroundHpa) - center;

  let degreesEast = place.longitudeDeg - mix(a.fix.longitudeDeg, b.fix.longitudeDeg);
  degreesEast -= 360 * Math.round(degreesEast / 360);
  const dx = RADIANS * EARTH_RADIUS_M * degreesEast * Math.cos(latitude * RADIANS);
  const dy = RADIANS * EARTH_RADIUS_M * (place.latitudeDeg - latitude);
  const distanceM = Math.hypot(dx, dy);
  const r = distanceM / MILE;
  const toward = Math.atan2(dx, dy) / RADIANS;
  const bearing = toward > 0 ? toward : toward + 360;

  const value = (what: RowQuantity, at: number): number =>
    mix(byBearing(a.rows, bearing, at, what), byBearing(b.rows, bearing, at, what));
  const peak = value('maxWindRadiusNm', r);
  const shape = value('shape', r);
  const wind = value('vortexWindKt', r) * KNOT;
  const f = Math.abs(2 * EARTH_ROTATION * Math.sin(latitude * RADIANS));
  const turn = wind * peak * MILE * f;
  const scale = 1 + turn / (shape * (wind * wind + turn));
  if (Number.isNaN(peak + shape + wind + center)) return null;
  if (r < 1) return { eastMps: 0, northMps: 0, pressureHpa: center, distanceM, centralPressureHpa: center };

  const speed = profile(wind, peak, shape, scale, r, f);
  const part2 = (s: SolvedFix, trig: (x: number) => number): number => trig(s.motionTowardDeg * RADIANS) * s.motionKt;
  const east = mix(part2(a, Math.sin), part2(b, Math.sin));
  const north = mix(part2(a, Math.cos), part2(b, Math.cos));
  const storm = Math.hypot(east, north);
  const carried = storm === 0 ? 0 : (1.5 * storm ** 0.63 * KNOT * Math.abs(speed / wind)) / storm;
  const turned = latitude < 0 ? -1 : 1;
  const angle = turned * inflow(r, value('maxWindRadiusNm', 1)) * RADIANS;
  const u = -turned * speed * LAYER * Math.cos(bearing * RADIANS);
  const v = turned * speed * LAYER * Math.sin(bearing * RADIANS);
  return {
    eastMps: (u * Math.cos(angle) - v * Math.sin(angle) + carried * east) * ONE_TO_TEN_MINUTES,
    northMps: (u * Math.sin(angle) + v * Math.cos(angle) + carried * north) * ONE_TO_TEN_MINUTES,
    pressureHpa: center + deficit * Math.exp(-scale * (peak / r) ** shape),
    distanceM,
    centralPressureHpa: center,
  };
}

/** Radius of maximum winds that the vortex ends up with at a time, averaged over the quadrants. */
export function peakRadiusM(solved: readonly SolvedFix[], time: number): number {
  const i = intervalOf(solved, time)!;
  const [a, b] = [solved[i]!, solved[i + 1]!];
  const mean = (s: SolvedFix): number => four((q) => byDistance(s.rows, q, 1, 'maxWindRadiusNm')).reduce((x, y) => x + y, 0) / 4;
  const part = (time - a.fix.time) / (b.fix.time - a.fix.time);
  return (mean(a) + part * (mean(b) - mean(a))) * MILE;
}
