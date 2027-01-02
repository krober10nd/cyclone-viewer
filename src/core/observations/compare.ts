/**
 * Compares a track with observations of wind and pressure, using ADCIRC's symmetric vortex.
 *
 * Station readings and satellite passes become the same thing here: a source, with some observed
 * values and a way to calculate them from a track.
 */
import { intervalOf, ONE_TO_TEN_MINUTES, vortexAt, type VortexFix, type VortexOptions } from '../adcirc/vortex.ts';
import { continuousLongitudes } from '../geometry.ts';
import { allValues, revertOrigin, type Track } from '../track.ts';
import { knotsToMps, metresToNauticalMiles, MS_PER_HOUR } from '../units.ts';
import { LIMITS } from '../validate.ts';
import type { FixLeftOut, Pass, PassValue, SatelliteFixes } from './fixes.ts';
import { factorTo10M, type LeftOut, type Observations } from './read.ts';

/** Expected errors, as one standard deviation, and rules for using readings. Agreed first guesses. */
export const DEFAULT_SETTINGS = {
  /** Of the original track. */
  positionM: 20_000,
  maxWindPart: 0.1,
  pressureDeficitPart: 0.1,
  maxWindRadiusPart: 0.35,
  correlationHours: 12,
  /** Of a station reading, including what the vortex cannot represent. Wind: the larger of the two. */
  pressureHpa: 1,
  windMps: 2.5,
  windPart: 0.1,
  /** Of the vortex wind at the distance of an observed wind radius. */
  radiusWindMps: 3,
  /** Of a strongest wind seen by satellite, the larger of the two, and of its radius. */
  peakWindMps: 5,
  peakWindPart: 0.1,
  peakRadiusPart: 0.25,
  /** Readings at one station within this time count as one. */
  independentHours: 6,
  /** Satellite passes closer together than this are treated as one. */
  samePassHours: 3,
  /** All values of a pass together count as this many. */
  independentPerPass: 3,
  /** Farther from the center, other weather matters more than the storm at a station. */
  maxDistanceM: 300_000,
  /** A station pressure this far below the center of the storm is a fault. */
  belowCenterHpa: 20,
};
export type Settings = typeof DEFAULT_SETTINGS;

export interface ObservationSet {
  readonly stations?: Observations | undefined;
  readonly satellites?: SatelliteFixes | undefined;
}

export interface CompareOptions extends VortexOptions {
  readonly settings?: Partial<Settings>;
  /** Height in metres for readings that do not give one. Without it their wind is not used. */
  readonly anemometerHeightM?: number;
}

/** Root mean square errors of a track at one source. Null where nothing was compared. */
export interface Misfit {
  readonly pressureHpa: number | null;
  readonly windMps: number | null;
}

export interface SourceComparison extends Misfit {
  /** A station, or the satellite passes of one time. */
  readonly name: string;
  readonly satellite: boolean;
  readonly pressures: number;
  /** Wind readings at a station. Wind radii and strongest winds in a pass. */
  readonly winds: number;
  readonly lowestPressureHpa: { readonly observed: number; readonly vortex: number } | null;
  readonly strongestWindMps: { readonly observed: number; readonly vortex: number } | null;
  /** Mean of vortex less observed. */
  readonly windBiasMps: number | null;
}

export interface Comparison {
  readonly sources: readonly SourceComparison[];
  /** Root mean square over sources, each counting once. */
  readonly overall: Misfit;
  readonly leftOut: readonly (LeftOut | FixLeftOut)[];
}

export class AdjustmentError extends Error {}

type RowKind = 'pressure' | 'east' | 'north' | PassValue['kind'];

/** One observed number. Winds in m/s at 10 m, pressure in hPa, and radii as logarithms. */
export interface Row {
  readonly kind: RowKind;
  readonly observed: number;
  readonly error: number;
  /** Rows that are weighed together. */
  readonly group: string;
  /** How many rows like this count as one. */
  readonly repeats: number;
}

export interface Source {
  readonly name: string;
  readonly satellite: boolean;
  readonly time: number;
  readonly rows: readonly Row[];
  /** What the vortex gives for each row. */
  readonly predict: (fixes: readonly VortexFix[]) => readonly number[];
}

export interface Prepared {
  readonly track: Track;
  /** Whole hours only, as ADCIRC reads them. */
  readonly hourly: readonly number[];
  readonly fixes: readonly VortexFix[];
  readonly sources: readonly Source[];
  readonly leftOut: readonly (LeftOut | FixLeftOut)[];
  readonly settings: Settings;
}

export function prepare(given: Track, observed: ObservationSet, options: CompareOptions): Prepared {
  // A second adjustment starts from the track as it was before the first.
  const track = revertOrigin(given, 'calculation');
  const settings = { ...DEFAULT_SETTINGS, ...options.settings };
  const minutes = options.averagingMinutes ?? track.windAveragingMinutes ?? 1;
  if (minutes !== 1 && minutes !== 10) {
    throw new AdjustmentError(`ADCIRC takes 1- or 10-minute winds, and these are ${minutes}-minute averages`);
  }
  const vortex: VortexOptions = { ...options, averagingMinutes: minutes };
  const hourly = track.fixes.flatMap((fix, i) => (fix.time % MS_PER_HOUR === 0 ? [i] : []));
  const values = allValues(track);
  const positions = continuousLongitudes(
    hourly.map((i) => ({ latitudeDeg: values[i]!.latitudeDeg!, longitudeDeg: values[i]!.longitudeDeg! })),
  );
  const fixes = hourly.map((i, k): VortexFix => {
    const pressure = values[i]!.centralPressureHpa;
    return {
      ...positions[k]!,
      time: track.fixes[i]!.time,
      maxWindMps: values[i]!.maxWindMps ?? NaN,
      centralPressureHpa: pressure !== null && pressure < LIMITS.symmetricBackgroundHpa ? pressure : NaN,
      maxWindRadiusM: values[i]!.maxWindRadiusM ?? NaN,
    };
  });
  for (let k = 1; k < fixes.length; k++) {
    if (!(fixes[k]!.time > fixes[k - 1]!.time)) throw new AdjustmentError('the fixes are not in order of time');
  }

  const stations = observed.stations
    ? stationSources(observed.stations, fixes, vortex, settings, options.anemometerHeightM ?? null)
    : { sources: [], leftOut: [] };
  const passes = observed.satellites
    ? passSources(observed.satellites, fixes, vortex, settings)
    : { sources: [], leftOut: [] };
  const sources = [...stations.sources, ...passes.sources];
  const leftOut = [...stations.leftOut, ...passes.leftOut];
  if (sources.length === 0) {
    const why = [...Map.groupBy(leftOut, (l) => l.reason)].map(([reason, list]) => `  ${list.length} values: ${reason}`);
    throw new AdjustmentError(['no observation can be compared with this track', ...why].join('\n'));
  }
  return { track, hourly, fixes, sources, leftOut, settings };
}

interface Found {
  readonly sources: Source[];
  readonly leftOut: (LeftOut | FixLeftOut)[];
}

const OUTSIDE = 'outside the time of the track';
const INCOMPLETE = 'the track has no wind, pressure or radius at this time';

function stationSources(
  observations: Observations,
  fixes: readonly VortexFix[],
  vortex: VortexOptions,
  s: Settings,
  usualHeight: number | null,
): Found {
  const leftOut: LeftOut[] = [...observations.leftOut];
  interface Used { time: number; place: { latitudeDeg: number; longitudeDeg: number }; pressure: number | null; wind: { east: number; north: number } | null }
  const used = new Map<string, Used[]>();
  for (const reading of observations.readings) {
    const { station, time, line } = reading;
    const drop = (what: 'wind' | 'both', reason: string): void => {
      if (what === 'both' && reading.pressureHpa !== null) leftOut.push({ station, time, line, what: 'pressure', reason });
      if (reading.wind !== null) leftOut.push({ station, time, line, what: 'wind', reason });
    };
    const there = vortexAt(fixes, time, reading, vortex);
    if (!there) {
      drop('both', intervalOf(fixes, time) === null ? OUTSIDE : INCOMPLETE);
      continue;
    }
    if (there.distanceM > s.maxDistanceM) {
      drop('both', `more than ${Math.round(s.maxDistanceM / 1000)} km from the center`);
      continue;
    }
    if (reading.pressureHpa !== null && reading.pressureHpa < there.centralPressureHpa - s.belowCenterHpa) {
      // The same fault can spoil the wind, as at a station that sends zeros.
      drop('both', `the pressure is more than ${s.belowCenterHpa} hPa below the center of the storm`);
      continue;
    }
    let wind: Used['wind'] = null;
    const height = reading.heightM ?? usualHeight;
    if (reading.wind && height === null) drop('wind', 'the height of the instrument is not known');
    else if (reading.wind) {
      const speed = reading.wind.speedMps * factorTo10M(height!);
      const from = (reading.wind.fromDeg * Math.PI) / 180;
      wind = { east: -speed * Math.sin(from), north: -speed * Math.cos(from) };
    }
    if (reading.pressureHpa === null && !wind) continue;
    used.set(station, [...(used.get(station) ?? []), { time, place: reading, pressure: reading.pressureHpa, wind }]);
  }

  const sources: Source[] = [];
  for (const [name, list] of used) {
    const repeats = (times: readonly number[]): number => {
      const gaps = times.slice(1).map((t, i) => (t - times[i]!) / MS_PER_HOUR).sort((a, b) => a - b);
      return Math.max(1, s.independentHours / (gaps[gaps.length >> 1] ?? s.independentHours));
    };
    const pressureRepeats = repeats(list.filter((u) => u.pressure !== null).map((u) => u.time));
    const windRepeats = repeats(list.filter((u) => u.wind).map((u) => u.time));
    for (const { time, place, pressure, wind } of list) {
      const rows: Row[] = [];
      if (pressure !== null) {
        rows.push({ kind: 'pressure', observed: pressure, error: s.pressureHpa, group: `${name} pressure`, repeats: pressureRepeats });
      }
      if (wind) {
        const error = Math.max(s.windMps, s.windPart * Math.hypot(wind.east, wind.north));
        const common = { error, group: `${name} wind`, repeats: windRepeats };
        rows.push({ kind: 'east', observed: wind.east, ...common }, { kind: 'north', observed: wind.north, ...common });
      }
      sources.push({
        name,
        satellite: false,
        time,
        rows,
        predict: (now) => {
          const v = vortexAt(now, time, place, vortex)!;
          return rows.map((r) => (r.kind === 'pressure' ? v.pressureHpa : r.kind === 'east' ? v.eastMps : v.northMps));
        },
      });
    }
  }
  return { sources, leftOut };
}

function passSources(fixes: SatelliteFixes, track: readonly VortexFix[], vortex: VortexOptions, s: Settings): Found {
  const leftOut: FixLeftOut[] = [...fixes.leftOut];
  const groups: { pass: Pass; values: PassValue[] }[][] = [];
  for (const pass of fixes.passes) {
    const drop = (reason: string): void => void leftOut.push({ line: 0, type: pass.type, time: pass.time, reason });
    const i = intervalOf(track, pass.time);
    if (i === null) {
      drop(OUTSIDE);
      continue;
    }
    const state = stateAt(track, pass.time, i);
    if (Number.isNaN(state.maxWindMps + state.centralPressureHpa + state.maxWindRadiusM)) {
      drop(INCOMPLETE);
      continue;
    }
    const values = pass.values.filter((v) => {
      if (v.kind === 'radius' || state.maxWindRadiusM >= pass.sensor.footprintM) return true;
      drop(
        `${v.kind === 'max-wind' ? 'maximum wind' : 'radius of maximum winds'}: the ring of strongest wind ` +
          `(${Math.round(metresToNauticalMiles(state.maxWindRadiusM))} nautical miles) is smaller than the area that one value covers`,
      );
      return false;
    });
    if (values.length === 0) continue;
    const last = groups.at(-1);
    const near = last && pass.time - last[0]!.pass.time < s.samePassHours * MS_PER_HOUR;
    if (near) last.push({ pass, values });
    else groups.push([{ pass, values }]);
  }

  const sources = groups.flatMap((group) => {
    const first = new Date(group[0]!.pass.time).toISOString();
    const types = [...new Set(group.map((g) => g.pass.type))].join('+');
    const name = `${types} ${first.slice(5, 10)} ${first.slice(11, 16)}`;
    const count = group.reduce((n, g) => n + g.values.length, 0);
    const common = { group: name, repeats: Math.max(1, count / s.independentPerPass) };
    return group.map(({ pass, values }): Source => {
      const rows = values.map((v): Row => {
        if (v.kind === 'radius') return { kind: v.kind, observed: knotsToMps(v.thresholdKt), error: s.radiusWindMps, ...common };
        if (v.kind === 'max-wind') {
          return { kind: v.kind, observed: v.speedMps, error: Math.max(s.peakWindMps, s.peakWindPart * v.speedMps), ...common };
        }
        return { kind: v.kind, observed: Math.log(v.radiusM), error: s.peakRadiusPart, ...common };
      });
      /** From the vortex's 10-minute wind to the wind that the sensor's values stand for. */
      const factor = pass.sensor.averagingMinutes === 1 ? 1 / ONE_TO_TEN_MINUTES : 1;
      const trackFactor = vortex.averagingMinutes === 10 ? factor : ONE_TO_TEN_MINUTES * factor;
      return {
        name,
        satellite: true,
        time: pass.time,
        rows,
        predict: (now) => {
          const state = stateAt(now, pass.time, intervalOf(now, pass.time)!);
          return values.map((v) => {
            if (v.kind === 'max-wind') return state.maxWindMps * trackFactor;
            if (v.kind === 'max-wind-radius') return Math.log(state.maxWindRadiusM);
            return factor * strongestInQuadrant(now, pass.time, state, v.quadrant, v.radiusM, vortex);
          });
        },
      };
    });
  });
  return { sources, leftOut };
}

function stateAt(fixes: readonly VortexFix[], time: number, i: number): VortexFix {
  const a = fixes[i]!;
  const b = fixes[i + 1]!;
  const part = (time - a.time) / (b.time - a.time);
  const mix = (key: Exclude<keyof VortexFix, 'time'>): number => a[key] + part * (b[key] - a[key]);
  return {
    time,
    latitudeDeg: mix('latitudeDeg'),
    longitudeDeg: mix('longitudeDeg'),
    maxWindMps: mix('maxWindMps'),
    centralPressureHpa: mix('centralPressureHpa'),
    maxWindRadiusM: mix('maxWindRadiusM'),
  };
}

export const METRES_PER_DEGREE = (Math.PI / 180) * 6_378_206.4;

/**
 * A wind radius is the farthest that a wind reaches anywhere in the quadrant. At that distance, the
 * strongest wind along the quadrant's arc is therefore the threshold itself.
 */
function strongestInQuadrant(
  fixes: readonly VortexFix[],
  time: number,
  center: VortexFix,
  quadrant: number,
  radiusM: number,
  vortex: VortexOptions,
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
    const v = vortexAt(fixes, time, place, vortex)!;
    strongest = Math.max(strongest, Math.hypot(v.eastMps, v.northMps));
  }
  return strongest;
}

const rms = (values: readonly number[]): number | null =>
  values.length === 0 ? null : Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length);
const known = (values: readonly (number | null)[]): number[] => values.filter((v) => v !== null);

export function compareSources(sources: readonly Source[], fixes: readonly VortexFix[]): Omit<Comparison, 'leftOut'> {
  const compared = [...Map.groupBy(sources, (s) => s.name)].map(([name, list]): SourceComparison => {
    const pressures: { seen: number; calc: number }[] = [];
    const winds: { seen: number; calc: number }[] = [];
    for (const source of list) {
      const calc = source.predict(fixes);
      const at = (kind: RowKind): number => source.rows.findIndex((r) => r.kind === kind);
      const [p, e, n] = [at('pressure'), at('east'), at('north')];
      if (p >= 0) pressures.push({ seen: source.rows[p]!.observed, calc: calc[p]! });
      if (e >= 0) {
        winds.push({
          seen: Math.hypot(source.rows[e]!.observed, source.rows[n]!.observed),
          calc: Math.hypot(calc[e]!, calc[n]!),
        });
      }
      source.rows.forEach((r, i) => {
        if (r.kind === 'radius' || r.kind === 'max-wind') winds.push({ seen: r.observed, calc: calc[i]! });
      });
    }
    const satellite = list[0]!.satellite;
    return {
      name,
      satellite,
      pressures: pressures.length,
      winds: winds.length,
      pressureHpa: rms(pressures.map((x) => x.calc - x.seen)),
      windMps: rms(winds.map((x) => x.calc - x.seen)),
      lowestPressureHpa:
        pressures.length === 0
          ? null
          : { observed: Math.min(...pressures.map((x) => x.seen)), vortex: Math.min(...pressures.map((x) => x.calc)) },
      strongestWindMps:
        winds.length === 0
          ? null
          : { observed: Math.max(...winds.map((x) => x.seen)), vortex: Math.max(...winds.map((x) => x.calc)) },
      windBiasMps: winds.length === 0 ? null : winds.reduce((s, x) => s + x.calc - x.seen, 0) / winds.length,
    };
  });
  return { sources: compared, overall: overallMisfit(compared) };
}

export const overallMisfit = (list: readonly Misfit[]): Misfit => ({
  pressureHpa: rms(known(list.map((s) => s.pressureHpa))),
  windMps: rms(known(list.map((s) => s.windMps))),
});

/** How well a track, as it is, agrees with observations. Changes nothing. */
export function compareWithObservations(track: Track, observed: ObservationSet, options: CompareOptions = {}): Comparison {
  const p = prepare(track, observed, options);
  return { ...compareSources(p.sources, p.fixes), leftOut: p.leftOut };
}
