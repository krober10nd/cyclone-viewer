/**
 * Chooses when a run starts and ends, from a storm and a mesh, with time for tides and wind to ramp up.
 *
 * ADCIRC multiplies each forcing by tanh(2 t / length), which reaches 0.96 at the end of its ramp.
 */
import type { Position } from '../geometry.ts';
import { distanceM } from '../geometry.ts';
import type { Track } from '../track.ts';
import { knotsToMps, MS_PER_HOUR } from '../units.ts';
import type { Vortex } from '../validate.ts';
import type { Control } from './control.ts';
import { fieldMaker, fixesOf } from './field.ts';
import { ForcingError, show } from './forcing.ts';
import type { Mesh } from './mesh.ts';

const MS_PER_DAY = 24 * MS_PER_HOUR;

export const PLAN = {
  /** Wind, in knots as a 10-minute average, from which the storm counts at a place. */
  galeKt: 34,
  /** The track is kept where the center is in the mesh, or within this distance of it. */
  bufferKm: 300,
  /** Used if fort.15 has no ramp of its own. */
  tideRampDays: 10,
  /** After the ramp of the tides, before the wind begins. */
  settleDays: 5,
  windRampDays: 0.5,
  /** Nodes at which the wind is calculated, of each kind. */
  samples: 1500,
} as const;

export interface PlanOptions {
  readonly vortex?: Vortex;
  /** When the storm's wind begins and the run ends, if not to be chosen here. */
  readonly start?: number;
  readonly end?: number;
  /** From the start of the run to that of the storm's wind, in whole days. */
  readonly spinUpDays?: number;
  readonly tideRampDays?: number;
  readonly windRampDays?: number;
  /** Distance around the mesh at which the track is clipped. */
  readonly bufferKm?: number;
  /** Clip at this area instead of the whole mesh. For a mesh of a whole ocean, which a storm may never leave. */
  readonly focus?: Position & { readonly radiusM: number };
}

export interface RunPlan {
  readonly coldStart: number;
  /** When the storm's wind begins. Always at a fix. */
  readonly stormStart: number;
  readonly end: number;
  readonly spinUpDays: number;
  readonly tideRampDays: number;
  readonly windRampDays: number;
  /** When the center comes within the buffer, and when it leaves it. Null if it never comes. */
  readonly inside: { readonly from: number; readonly to: number } | null;
  /** First and last hour with such wind over the water of the mesh, or of the area of interest. */
  readonly gales: { readonly from: number; readonly to: number } | null;
  readonly strongest: { readonly time: number; readonly windMps: number } | null;
  /** Why each time was chosen, for people. */
  readonly reasons: readonly string[];
  readonly notices: readonly string[];
}

/** At most so many of a list, evenly spread. */
const some = (list: readonly number[], most: number): number[] => {
  const step = Math.max(1, list.length / most);
  return Array.from({ length: Math.min(list.length, most) }, (_, k) => list[Math.floor(k * step)]!);
};

export function planRun(track: Track, mesh: Mesh, control: Control, options: PlanOptions = {}): RunPlan {
  const { fixes } = fixesOf(track);
  if (fixes.length < 2) throw new ForcingError('coverage', 'the track needs two fixes on whole hours');
  const vortex = options.vortex ?? 'symmetric';
  const field = fieldMaker(vortex, { averagingMinutes: track.windAveragingMinutes === 10 ? 10 : 1 })(fixes);

  const placeOf = (i: number): Position => ({ latitudeDeg: mesh.latitudeDeg[i]!, longitudeDeg: mesh.longitudeDeg[i]! });
  const { focus } = options;
  const inArea = (i: number): boolean => !focus || distanceM(placeOf(i), focus) <= focus.radiusM;
  const all = Array.from(mesh.depthM.keys()).filter(inArea);
  const wet = all.filter((i) => mesh.depthM[i]! > 0);
  if (wet.length === 0) throw new ForcingError('coverage', focus ? 'the mesh has no water in the area of interest' : 'the mesh has no water');

  // One node for each quarter of a degree stands for the extent of the mesh.
  const cells = new Map<number, Position>();
  for (const i of all) {
    const key = Math.floor(mesh.latitudeDeg[i]! * 4) * 10_000 + Math.floor(mesh.longitudeDeg[i]! * 4);
    if (!cells.has(key)) cells.set(key, placeOf(i));
  }
  const extent = [...cells.values()];
  const bufferKm = options.bufferKm ?? PLAN.bufferKm;
  if (!(bufferKm >= 0)) throw new ForcingError('period', `the buffer must be a distance, not ${bufferKm}`);
  const limit = bufferKm * 1000;

  const gale = knotsToMps(PLAN.galeKt);
  const places = some(wet, PLAN.samples).map(placeOf);
  const [first, last] = [fixes[0]!.time, fixes.at(-1)!.time];
  const [insideHours, galeHours]: [number[], number[]] = [[], []];
  let strongest: RunPlan['strongest'] = null;
  for (let time = first, k = 0; time <= last; time += MS_PER_HOUR) {
    while (k < fixes.length - 2 && time > fixes[k + 1]!.time) k++;
    const [a, b] = [fixes[k]!, fixes[k + 1]!];
    const part = (time - a.time) / (b.time - a.time);
    const center = {
      latitudeDeg: a.latitudeDeg + part * (b.latitudeDeg - a.latitudeDeg),
      longitudeDeg: a.longitudeDeg + part * (b.longitudeDeg - a.longitudeDeg),
    };
    if (extent.some((place) => distanceM(place, center) <= limit)) insideHours.push(time);
    let most = 0;
    for (const place of places) {
      const v = field.at(time, place);
      if (v) most = Math.max(most, Math.hypot(v.eastMps, v.northMps) || 0);
    }
    if (most >= gale) galeHours.push(time);
    if (most > (strongest?.windMps ?? 0)) strongest = { time, windMps: most };
  }
  const span = (hours: readonly number[]) => (hours.length === 0 ? null : { from: hours[0]!, to: hours.at(-1)! });
  const [inside, gales] = [span(insideHours), span(galeHours)];
  const area = focus ? 'the area of interest' : 'the mesh';
  if (!inside && (options.start === undefined || options.end === undefined)) {
    throw new ForcingError('coverage', `the storm never comes within ${bufferKm} km of ${area}. Is it the right mesh? Otherwise use a wider buffer, or give a start and an end`);
  }

  const reasons: string[] = [];
  const notices: string[] = [];
  const windRampDays = options.windRampDays ?? PLAN.windRampDays;
  const rampMs = windRampDays * MS_PER_DAY;

  // The storm's wind begins at a fix.
  let wish = options.start;
  if (wish === undefined) {
    wish = inside!.from;
    reasons.push(
      inside!.from === first
        ? `the track begins within ${bufferKm} km of ${area}`
        : `the center comes within ${bufferKm} km of ${area} at ${show(inside!.from)}`,
    );
    if (gales && gales.from - rampMs < wish) {
      wish = gales.from - rampMs;
      if (wish >= first) reasons.push(`the wind begins earlier, to ramp up before ${PLAN.galeKt} knots reach the water at ${show(gales.from)}`);
    }
  } else reasons.push('the start of the wind was given');
  const usable = fixes.filter((f) => f.time < last && Number.isFinite(f.centralPressureHpa) && Number.isFinite(f.maxWindMps));
  if (usable.length === 0) throw new ForcingError('unfit', 'no fix has the wind and pressure that a vortex needs');
  const stormStart = (usable.findLast((f) => f.time <= wish) ?? usable[0]!).time;
  const ramped = stormStart + rampMs;
  if (gales && ramped > gales.from) {
    notices.push(
      `${PLAN.galeKt} knots are over the water of ${area} at ${show(gales.from)}, before the wind has ramped up, at ${show(ramped)}. ` +
        'The model will miss part of the early wind. Use a track that starts earlier, or a shorter ramp',
    );
  }

  let end = options.end;
  if (end === undefined) {
    // Rounding in ADCIRC's clock could stop a run that ends exactly with its track.
    end = Math.min(inside!.to, last - MS_PER_HOUR);
    const stays = inside!.to > last - MS_PER_HOUR;
    reasons.push(
      stays
        ? `the center is still within ${bufferKm} km of ${area} when the track ends, so the run ends an hour before it`
        : `the center leaves that distance at ${show(inside!.to)}`,
    );
    if (stays && gales && last - gales.to < 12 * MS_PER_HOUR) {
      notices.push(`the track ends at ${show(last)} with ${PLAN.galeKt} knots still over the water of ${area}, or just after. Water may not have drained when the run ends`);
    }
  } else reasons.push('the end was given');
  if (end <= ramped) throw new ForcingError('period', `the run would end at ${show(end)}, before the wind has ramped up, at ${show(ramped)}`);

  // Tides, and rivers, need time before the storm.
  const own = (name: string): number => control.values[name]?.[0] ?? 0;
  const moving = (kinds: readonly string[]): boolean => control.constituents.some((c) => kinds.includes(c.kind));
  const tides = (own('NTIP') !== 0) || moving(['tidal potential', 'boundary tide']);
  const rivers = control.rivers !== 'none';
  const ramps = control.values['DRAMP']!;
  const nramp = own('NRAMP');
  const given = nramp >= 4 ? ramps[4]! : nramp >= 1 ? ramps[0]! : 0;
  const settling = nramp >= 2 ? ramps[2]! : 0;
  const before = tides || rivers || control.levelsFromFile;
  const tideRampDays = options.tideRampDays ?? (!before ? windRampDays : given > 0 ? given : PLAN.tideRampDays);
  const spinUpDays = options.spinUpDays ?? (before ? Math.ceil(settling + tideRampDays + PLAN.settleDays) : 0);
  if (!(Number.isInteger(spinUpDays) && spinUpDays >= 0)) throw new ForcingError('period', `the spin-up must be a whole number of days, not ${spinUpDays}`);
  if (before) {
    reasons.push(
      `${tides ? 'tides' : rivers ? 'rivers' : 'water levels'} ramp up over ${tideRampDays} days` +
        `${options.tideRampDays === undefined && given > 0 ? ', as in your fort.15' : ''}, in a spin-up of ${spinUpDays} days`,
    );
    if (spinUpDays < settling + tideRampDays) notices.push(`the spin-up of ${spinUpDays} days is shorter than the ramp of ${settling + tideRampDays} days, so tides are still growing when the storm begins`);
  } else if (spinUpDays === 0) reasons.push('there are no tides or rivers, so there is no spin-up');
  return {
    coldStart: stormStart - spinUpDays * MS_PER_DAY, stormStart, end, spinUpDays, tideRampDays, windRampDays,
    inside, gales, strongest, reasons, notices,
  };
}
