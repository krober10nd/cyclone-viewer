/** What new observations bring, and whether they change the storm in a way that matters. */
import type { Quantity } from '../track.ts';
import type { AdjustedValue } from './adjust.ts';
import { readingName, type ObservationSet } from './compare.ts';
import type { Pass, SatelliteFixes } from './fixes.ts';
import type { Observations, Reading } from './read.ts';

const passName = (p: Pass): string => `${p.type} ${new Date(p.time).toISOString().slice(0, 16)}Z`;

export interface Difference {
  /** Readings and passes that were not there before, by source. */
  readonly added: ReadonlyMap<string, number>;
  /** Names of those whose values are not what they were. */
  readonly changed: readonly string[];
  readonly removed: readonly string[];
}

/** Compares two sets of observations by station and time, or by satellite and time. */
export function compareObservationSets(before: ObservationSet, now: ObservationSet): Difference {
  const list = (set: ObservationSet): Map<string, { source: string; value: string }> =>
    new Map([
      ...(set.stations?.readings ?? []).map((r) => [readingName(r.station, r.time), { source: r.station, value: JSON.stringify([r.pressureHpa, r.wind, r.heightM]) }] as const),
      ...(set.satellites?.passes ?? []).map((p) => [passName(p), { source: p.type, value: JSON.stringify(p.values) }] as const),
    ]);
  const [a, b] = [list(before), list(now)];
  const added = new Map<string, number>();
  const changed: string[] = [];
  for (const [name, { source, value }] of b) {
    const old = a.get(name);
    if (!old) added.set(source, (added.get(source) ?? 0) + 1);
    else if (old.value !== value) changed.push(name);
  }
  return { added, changed, removed: [...a.keys()].filter((name) => !b.has(name)) };
}

/** Puts files of one kind together. Where two have the same station and time, the later file counts. */
export function mergeObservations(parts: readonly Observations[]): Observations {
  const readings = new Map<string, Reading>();
  for (const part of parts) for (const r of part.readings) readings.set(readingName(r.station, r.time), r);
  return {
    readings: [...readings.values()].sort((a, b) => (a.station < b.station ? -1 : a.station > b.station ? 1 : a.time - b.time)),
    leftOut: parts.flatMap((p) => p.leftOut),
    unusedColumns: [...new Set(parts.flatMap((p) => p.unusedColumns))],
  };
}

export function mergeFixes(parts: readonly SatelliteFixes[]): SatelliteFixes {
  const passes = new Map<string, Pass>();
  for (const part of parts) for (const p of part.passes) passes.set(passName(p), p);
  return { passes: [...passes.values()].sort((a, b) => a.time - b.time), leftOut: parts.flatMap((p) => p.leftOut) };
}

/** A change this many times its earlier uncertainty is one that the earlier fit did not expect. */
export const MEANINGFUL = 1;

export interface StormChange {
  readonly time: number;
  readonly quantity: Quantity;
  readonly from: number;
  readonly to: number;
  /** Size of the change over the uncertainty it had in the earlier fit. */
  readonly score: number;
}

export interface StormUpdate {
  /** True if a value moved by more than the earlier fit said it might. */
  readonly meaningful: boolean;
  /** Largest first. */
  readonly changes: readonly StormChange[];
}

/** Compares a fit with an earlier one of the same storm and vortex. */
export function compareFits(
  earlier: readonly Pick<AdjustedValue, 'time' | 'quantity' | 'to' | 'uncertainty'>[],
  now: readonly Pick<AdjustedValue, 'time' | 'quantity' | 'to'>[],
): StormUpdate {
  const old = new Map(earlier.map((v) => [`${v.time} ${v.quantity}`, v]));
  const changes = now
    .flatMap((v): StormChange[] => {
      const was = old.get(`${v.time} ${v.quantity}`);
      if (!was || was.to === v.to) return [];
      return [{ time: v.time, quantity: v.quantity, from: was.to, to: v.to, score: Math.abs(v.to - was.to) / was.uncertainty }];
    })
    .sort((a, b) => b.score - a.score);
  return { meaningful: (changes[0]?.score ?? 0) > MEANINGFUL, changes };
}
