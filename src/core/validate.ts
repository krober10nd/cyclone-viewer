/** Finds faults that would stop a surge model or make its winds wrong. Never changes the track. */
import { distanceM } from './geometry.ts';
import {
  allValues,
  QUADRANTS,
  radiiOf,
  radiusQuantity,
  THRESHOLDS_KT,
  type Quantity,
  type Threshold,
  type Track,
  type Values,
} from './track.ts';
import { metresToNauticalMiles, mpsToKnots, MS_PER_HOUR } from './units.ts';

export type Vortex = 'symmetric' | 'generalized';

export type CheckName =
  | 'time-order'
  | 'time-gap'
  | 'missing-value'
  | 'no-pressure-deficit'
  | 'radii-order'
  | 'radii-beyond-outer-isobar'
  | 'radii-above-intensity'
  | 'radii-absent'
  | 'storm-motion';

export interface Finding {
  readonly grade: 'error' | 'warning';
  readonly check: CheckName;
  readonly fixIndex: number;
  readonly time: number;
  readonly quantity: Quantity | 'time' | 'position';
  /** In stored units. Null if the value is missing. Hours for a gap, m/s for motion. */
  readonly value: number | null;
  readonly reason: string;
  /** Set when the finding is about one threshold. */
  readonly threshold?: Threshold;
}

export interface ValidationReport {
  readonly vortex: Vortex;
  /** True when there are no errors. */
  readonly fit: boolean;
  readonly findings: readonly Finding[];
}

/** Limits that are judgments, in one place. */
export const LIMITS = {
  gapHours: 6,
  motionMps: 35,
  /** Fixed in ADCIRC's source for the symmetric vortex (PRBCKGRND). */
  symmetricBackgroundHpa: 1013,
} as const;

const REQUIRED: Readonly<Record<Vortex, readonly Quantity[]>> = {
  symmetric: ['maxWindMps', 'centralPressureHpa', 'maxWindRadiusM'],
  generalized: ['maxWindMps', 'centralPressureHpa', 'maxWindRadiusM', 'outerPressureHpa'],
};

const LABELS: Partial<Record<Quantity, string>> = {
  maxWindMps: 'maximum wind',
  centralPressureHpa: 'central pressure',
  maxWindRadiusM: 'radius of maximum winds',
  outerPressureHpa: 'outer pressure',
};

const QUADRANT_LABELS = { ne: 'northeast', se: 'southeast', sw: 'southwest', nw: 'northwest' } as const;

const nm = (metres: number): string => `${Math.round(metresToNauticalMiles(metres))} nautical miles`;

export function validateTrack(track: Track, vortex: Vortex): ValidationReport {
  const findings: Finding[] = [];
  const all = allValues(track);
  track.fixes.forEach((fix, fixIndex) => {
    const add = (finding: Omit<Finding, 'fixIndex' | 'time'>): void => {
      findings.push({ fixIndex, time: fix.time, ...finding });
    };
    const values = all[fixIndex]!;
    const previous = track.fixes[fixIndex - 1];
    if (previous) checkStep(previous.time, fix.time, all[fixIndex - 1]!, values, add);
    checkRequired(values, vortex, add);
    checkRadii(values, add);
  });
  return { vortex, fit: findings.every((f) => f.grade !== 'error'), findings };
}

type Add = (finding: Omit<Finding, 'fixIndex' | 'time'>) => void;

function checkStep(from: number, to: number, before: Values, after: Values, add: Add): void {
  const hours = (to - from) / MS_PER_HOUR;
  const since = new Date(from).toISOString().slice(0, 16).replace('T', ' ');
  if (hours <= 0) {
    add({
      grade: 'error',
      check: 'time-order',
      quantity: 'time',
      value: hours,
      reason: hours === 0 ? 'this time is repeated' : `this time is before the previous one, ${since}`,
    });
    return;
  }
  if (hours > LIMITS.gapHours) {
    add({
      grade: 'warning',
      check: 'time-gap',
      quantity: 'time',
      value: hours,
      reason: `there are ${Number(hours.toFixed(1))} hours since the previous fix, ${since}`,
    });
  }
  const place = (v: Values) => ({ latitudeDeg: v.latitudeDeg!, longitudeDeg: v.longitudeDeg! });
  const speed = distanceM(place(before), place(after)) / (hours * 3600);
  if (speed > LIMITS.motionMps) {
    add({
      grade: 'warning',
      check: 'storm-motion',
      quantity: 'position',
      value: speed,
      reason: `the storm would move at ${speed.toFixed(1)} m/s from the previous fix, ${since}`,
    });
  }
}

function checkRequired(values: Values, vortex: Vortex, add: Add): void {
  for (const quantity of REQUIRED[vortex]) {
    if (values[quantity] === null) {
      add({
        grade: 'error',
        check: 'missing-value',
        quantity,
        value: null,
        reason: `${LABELS[quantity]} is missing, and the ${vortex} vortex needs it`,
      });
    }
  }
  const central = values.centralPressureHpa;
  const background = vortex === 'symmetric' ? LIMITS.symmetricBackgroundHpa : values.outerPressureHpa;
  if (central !== null && background !== null && central >= background) {
    add({
      grade: 'error',
      check: 'no-pressure-deficit',
      quantity: 'centralPressureHpa',
      value: central,
      reason: `central pressure of ${central} hPa is not below the background of ${background} hPa`,
    });
  }
}

function checkRadii(values: Values, add: Add): void {
  const given = THRESHOLDS_KT.flatMap((threshold) => {
    const radii = radiiOf(values, threshold);
    return radii?.some((r) => r) ? [{ threshold, radii }] : [];
  });

  QUADRANTS.forEach((quadrant, i) => {
    for (let k = 1; k < given.length; k++) {
      const inner = given[k]!;
      const outer = given[k - 1]!;
      const innerRadius = inner.radii[i];
      const outerRadius = outer.radii[i];
      if (innerRadius == null || outerRadius == null || innerRadius <= outerRadius) continue;
      add({
        grade: 'error',
        check: 'radii-order',
        quantity: radiusQuantity(inner.threshold, quadrant),
        value: innerRadius,
        threshold: inner.threshold,
        reason:
          `in the ${QUADRANT_LABELS[quadrant]}, the ${inner.threshold}-knot radius of ${nm(innerRadius)} is ` +
          `beyond the ${outer.threshold}-knot radius of ${nm(outerRadius)}`,
      });
    }
  });

  const gale = given.find((g) => g.threshold === 34);
  const limit = values.outerRadiusM;
  if (gale && limit !== null) {
    const largest = Math.max(...gale.radii.map((r) => r ?? 0));
    if (largest > limit) {
      add({
        grade: 'warning',
        check: 'radii-beyond-outer-isobar',
        quantity: radiusQuantity(34, QUADRANTS[gale.radii.indexOf(largest)]!),
        value: largest,
        threshold: 34,
        reason: `a 34-knot radius of ${nm(largest)} is beyond the last closed isobar at ${nm(limit)}`,
      });
    }
  }

  if (values.maxWindMps === null) return;
  // Files convert knots with differing factors, so compare whole knots.
  const wind = Math.round(mpsToKnots(values.maxWindMps));
  for (const threshold of THRESHOLDS_KT) {
    const has = given.some((g) => g.threshold === threshold);
    if (has === wind >= threshold) continue;
    add({
      grade: 'warning',
      check: has ? 'radii-above-intensity' : 'radii-absent',
      quantity: 'maxWindMps',
      value: values.maxWindMps,
      threshold,
      reason: has
        ? `there are ${threshold}-knot radii, but the maximum wind is ${wind} knots`
        : `the maximum wind is ${wind} knots, but there are no ${threshold}-knot radii`,
    });
  }
}
