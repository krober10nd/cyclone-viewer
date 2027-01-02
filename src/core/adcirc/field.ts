/** One way to ask either of ADCIRC's vortices for wind and pressure. */
import type { Position } from '../geometry.ts';
import type { Vortex } from '../validate.ts';
import { generalizedAt, peakRadiusM, solveGeneralized, type GeneralizedFix } from './generalized.ts';
import { intervalOf, vortexAt, type VortexOptions, type VortexValue } from './vortex.ts';

/** The wind and pressure of a track, whichever vortex makes them. */
export interface Field {
  readonly at: (time: number, place: Position) => VortexValue | null;
  readonly peakRadiusM: (time: number) => number;
  readonly fixes: readonly GeneralizedFix[];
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
