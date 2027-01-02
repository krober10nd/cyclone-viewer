/** One way to ask either of ADCIRC's vortices for wind and pressure. */
import { continuousLongitudes, type Position } from '../geometry.ts';
import { allValues, RADIUS_QUANTITIES, type Track } from '../track.ts';
import { MS_PER_HOUR } from '../units.ts';
import { LIMITS, type Vortex } from '../validate.ts';
import { generalizedAt, peakRadiusM, solveGeneralized, type GeneralizedFix } from './generalized.ts';
import { intervalOf, vortexAt, type VortexOptions, type VortexValue } from './vortex.ts';

/** The wind and pressure of a track, whichever vortex makes them. */
export interface Field {
  readonly at: (time: number, place: Position) => VortexValue | null;
  readonly peakRadiusM: (time: number) => number;
  readonly fixes: readonly GeneralizedFix[];
}

/** The fixes of a track on whole hours as the vortices take them, and their indexes. What is missing is NaN. */
export function fixesOf(track: Track): { readonly hourly: readonly number[]; readonly fixes: GeneralizedFix[] } {
  const hourly = track.fixes.flatMap((fix, i) => (fix.time % MS_PER_HOUR === 0 ? [i] : []));
  const values = allValues(track);
  const positions = continuousLongitudes(
    hourly.map((i) => ({ latitudeDeg: values[i]!.latitudeDeg!, longitudeDeg: values[i]!.longitudeDeg! })),
  );
  const fixes = hourly.map((i, k): GeneralizedFix => {
    const pressure = values[i]!.centralPressureHpa;
    return {
      ...positions[k]!,
      time: track.fixes[i]!.time,
      maxWindMps: values[i]!.maxWindMps ?? NaN,
      centralPressureHpa: pressure !== null && pressure < LIMITS.symmetricBackgroundHpa ? pressure : NaN,
      maxWindRadiusM: values[i]!.maxWindRadiusM ?? NaN,
      radiiM: RADIUS_QUANTITIES.map((q) => values[i]![q] ?? 0),
    };
  });
  return { hourly, fixes };
}

/** With smooth, free of the steps and rounding in ADCIRC's preprocessor, so that a fit can follow slopes. */
export type FieldMaker = (fixes: readonly GeneralizedFix[], smooth?: boolean) => Field;

export function fieldMaker(vortex: Vortex, options: VortexOptions): FieldMaker {
  if (vortex === 'symmetric') {
    return (fixes) => ({
      fixes,
      at: (time, place) => vortexAt(fixes, time, place, options),
      peakRadiusM: (time) => stateAt(fixes, time, intervalOf(fixes, time)!).maxWindRadiusM,
    });
  }
  return (fixes, smooth = false) => {
    const solved = solveGeneralized(fixes, smooth);
    return {
      fixes,
      at: (time, place) => generalizedAt(solved, time, place),
      peakRadiusM: (time) => peakRadiusM(solved, time),
    };
  };
}

export interface State extends Position {
  readonly maxWindMps: number;
  readonly maxWindRadiusM: number;
}

/** The storm between two fixes. */
export function stateAt(fixes: readonly GeneralizedFix[], time: number, i: number): State {
  const a = fixes[i]!;
  const b = fixes[i + 1]!;
  const part = (time - a.time) / (b.time - a.time);
  const mix = (key: keyof State): number => a[key] + part * (b[key] - a[key]);
  return {
    latitudeDeg: mix('latitudeDeg'),
    longitudeDeg: mix('longitudeDeg'),
    maxWindMps: mix('maxWindMps'),
    maxWindRadiusM: mix('maxWindRadiusM'),
  };
}

export const METRES_PER_DEGREE = (Math.PI / 180) * 6_378_206.4;

/**
 * A wind radius is the farthest that a wind reaches anywhere in the quadrant. At that distance, the
 * strongest wind along the quadrant's arc is therefore the threshold itself.
 */
export function strongestInQuadrant(
  field: Field,
  time: number,
  center: Position,
  quadrant: number,
  radiusM: number,
): number {
  let strongest = 0;
  for (let k = 0; k <= 4; k++) {
    const bearing = ((quadrant * 90 + k * 22.5) * Math.PI) / 180;
    const place = {
      latitudeDeg: center.latitudeDeg + (radiusM * Math.cos(bearing)) / METRES_PER_DEGREE,
      longitudeDeg:
        center.longitudeDeg +
        (radiusM * Math.sin(bearing)) / METRES_PER_DEGREE / Math.cos((center.latitudeDeg * Math.PI) / 180),
    };
    const v = field.at(time, place)!;
    strongest = Math.max(strongest, Math.hypot(v.eastMps, v.northMps));
  }
  return strongest;
}
