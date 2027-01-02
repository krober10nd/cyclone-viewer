/**
 * Brings a wind measured at a station to what the vortices give: a 10-minute average at 10 m over the sea.
 *
 * Height: the logarithmic law over the open sea.
 *
 * Averaging: Harper, Kepert and Ginger (2010, World Meteorological Organization, TD 1555), section 1.3 and
 * table 1.1. Averages over any period at a fixed time all estimate the same mean wind, so they are not
 * converted. Shorter ones only scatter more. What must be converted is the highest such average within a
 * longer period, such as a "maximum 1-minute sustained wind", because the highest is above the mean.
 */
import type { Reading } from './read.ts';

/** Roughness of the open sea in metres, which makes a wind at 5 m 8 percent weaker than at 10 m. */
const SEA_ROUGHNESS_M = 0.001;

/** Factor from the wind at a height over the sea to the wind at 10 m, by the logarithmic law. */
export const factorTo10M = (heightM: number): number =>
  Math.log(10 / SEA_ROUGHNESS_M) / Math.log(heightM / SEA_ROUGHNESS_M);

/** Highest average of so many minutes within 10 minutes, over the 10-minute mean, at sea. From table 1.1. */
const PEAKS: readonly (readonly [minutes: number, factor: number])[] = [[0.05, 1.23], [1, 1.05], [2, 1.02], [3, 1], [10, 1]];

/** Factor from the highest average of some minutes within 10 minutes to the mean of those 10 minutes. */
export function factorFromPeak(minutes: number): number {
  const k = PEAKS.findIndex(([m]) => m >= minutes);
  if (k < 0 || minutes < PEAKS[0]![0]) return NaN;
  const [m, g] = PEAKS[k]!;
  if (m === minutes || k === 0) return 1 / g;
  const [a, b] = PEAKS[k - 1]!;
  return 1 / (b + (Math.log(minutes / a) / Math.log(m / a)) * (g - b));
}

export interface WindSteps {
  readonly measuredMps: number;
  readonly fromDeg: number;
  /** Null if neither the file nor the user gives it. */
  readonly heightM: number | null;
  readonly heightFactor: number;
  readonly averagingMinutes: number | null;
  /** True if it is the highest such average within 10 minutes, and not one at a fixed time. */
  readonly highest: boolean;
  readonly averagingFactor: number;
  /** As a 10-minute average at 10 m. */
  readonly speedMps: number;
  /** Why it is not fitted, or null if it is. */
  readonly unused: string | null;
}

export function convertWind(reading: Reading, usualHeightM: number | null = null): WindSteps | null {
  const { wind } = reading;
  if (!wind) return null;
  const heightM = reading.heightM ?? usualHeightM;
  const highest = reading.windHighest && reading.averagingMinutes !== null;
  const heightFactor = reading.onLand || heightM === null ? 1 : factorTo10M(heightM);
  const averagingFactor = highest ? factorFromPeak(reading.averagingMinutes!) : 1;
  return {
    measuredMps: wind.speedMps,
    fromDeg: wind.fromDeg,
    heightM,
    heightFactor,
    averagingMinutes: reading.averagingMinutes,
    highest,
    averagingFactor,
    speedMps: wind.speedMps * heightFactor * averagingFactor,
    unused: reading.onLand
      ? 'measured on land, where the wind is weaker than over the sea'
      : heightM === null
        ? 'the height of the instrument is not known'
        : null,
  };
}
