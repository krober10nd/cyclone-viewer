/**
 * Compares a track with observations of wind and pressure, using either of ADCIRC's vortices.
 *
 * Station readings and satellite passes become the same thing here: a source, with some observed
 * values and a way to calculate them from a track.
 */
import { fieldMaker, stateAt, strongestInQuadrant, type Field, type FieldMaker } from '../adcirc/field.ts';
import type { GeneralizedFix } from '../adcirc/generalized.ts';
import { intervalOf, ONE_TO_TEN_MINUTES, type VortexOptions } from '../adcirc/vortex.ts';
import { continuousLongitudes } from '../geometry.ts';
import { allValues, RADIUS_QUANTITIES, revertOrigin, type Track } from '../track.ts';
import { knotsToMps, metresToNauticalMiles, MS_PER_HOUR } from '../units.ts';
import { LIMITS, type Vortex } from '../validate.ts';
import type { FixLeftOut, Pass, PassValue, SatelliteFixes } from './fixes.ts';
import { factorTo10M, type LeftOut, type Observations } from './read.ts';

/**
 * Expected errors, as one standard deviation, and rules for using readings. Agreed first guesses, apart
 * from those of wind radii, which the National Hurricane Center's specialists estimated for hurricanes
 * with aircraft in a survey (Landsea and Franklin, 2013).
 */
export const DEFAULT_SETTINGS = {
  /** Of the original track. */
  positionM: 20_000,
  maxWindPart: 0.1,
  pressureDeficitPart: 0.1,
  maxWindRadiusPart: 0.35,
  windRadius34Part: 0.25,
  windRadius50Part: 0.35,
  windRadius64Part: 0.4,
  /** How far errors of wind radii go together: in neighboring quadrants, and at neighboring thresholds. */
  quadrantCorrelation: 0.5,
  thresholdCorrelation: 0.7,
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
  /** The symmetric vortex if not given. */
  readonly vortex?: Vortex;
  readonly settings?: Partial<Settings>;
  /** Height in metres for readings that do not give one. Without it their wind is not used. */
  readonly anemometerHeightM?: number;
  /**
   * Observations to leave out: a source by its name, such as 41004, or one of its readings, such as
   * 41004@2019-09-05T12:00.
   */
  readonly discard?: readonly string[];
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

/** How one reading of a source is named, such as 41004@2019-09-05T12:00. */
export const readingName = (source: string, time: number): string => `${source}@${new Date(time).toISOString().slice(0, 16)}`;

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
  readonly predict: (field: Field) => readonly number[];
}

export interface Prepared {
  readonly track: Track;
  /** Whole hours only, as ADCIRC reads them. */
  readonly hourly: readonly number[];
  readonly fixes: readonly GeneralizedFix[];
  readonly vortex: Vortex;
  readonly field: FieldMaker;
  readonly sources: readonly Source[];
  readonly leftOut: readonly (LeftOut | FixLeftOut)[];
  /** Names to discard that are not among the observations used. */
  readonly unknown: readonly string[];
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
  const vortex = options.vortex ?? 'symmetric';
  if (vortex === 'generalized' && minutes !== 1) {
    throw new AdjustmentError("ADCIRC's generalized vortex takes winds as 1-minute averages, and these are 10-minute averages");
  }
  if (vortex === 'generalized' && (options.boundaryLayerFactor ?? 0.9) !== 0.9) {
    throw new AdjustmentError("the boundary layer factor of ADCIRC's generalized vortex is fixed at 0.9");
  }
  const field = fieldMaker(vortex, { ...options, averagingMinutes: minutes });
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
  for (let k = 1; k < fixes.length; k++) {
    if (!(fixes[k]!.time > fixes[k - 1]!.time)) throw new AdjustmentError('the fixes are not in order of time');
  }

  const original = field(fixes);
  const stations = observed.stations
    ? stationSources(observed.stations, original, settings, options.anemometerHeightM ?? null)
    : { sources: [], leftOut: [] };
  const passes = observed.satellites
    ? passSources(observed.satellites, original, minutes, settings)
    : { sources: [], leftOut: [] };
  const discard = new Set(options.discard);
  const unknown = [...discard].filter((d) => ![...stations.sources, ...passes.sources].some((s) => s.name === d || readingName(s.name, s.time) === d));
  const [sources, gone] = [stations.sources, passes.sources].flat().reduce<[Source[], Source[]]>(
    ([use, drop], s) => ((discard.has(s.name) || discard.has(readingName(s.name, s.time)) ? drop : use).push(s), [use, drop]),
    [[], []],
  );
  const leftOut = [
    ...stations.leftOut,
    ...passes.leftOut,
    ...gone.flatMap((s): (LeftOut | FixLeftOut)[] => {
      const reason = 'discarded by the user';
      if (s.satellite) return [{ line: 0, type: s.name, time: s.time, reason }];
      const what = [...(s.rows.some((r) => r.kind === 'pressure') ? ['pressure' as const] : []), ...(s.rows.some((r) => r.kind === 'east') ? ['wind' as const] : [])];
      return what.map((w) => ({ station: s.name, time: s.time, line: 0, what: w, reason }));
    }),
  ];
  if (sources.length === 0) {
    const why = [...Map.groupBy(leftOut, (l) => l.reason)].map(([reason, list]) => `  ${list.length} values: ${reason}`);
    throw new AdjustmentError(['no observation can be compared with this track', ...why].join('\n'));
  }
  return { track, hourly, fixes, vortex, field, sources, leftOut, unknown, settings };
}

interface Found {
  readonly sources: Source[];
  readonly leftOut: (LeftOut | FixLeftOut)[];
}

const OUTSIDE = 'outside the time of the track';
const INCOMPLETE = 'the track has no wind, pressure or radius at this time';

function stationSources(
  observations: Observations,
  original: Field,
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
    const there = original.at(time, reading);
    if (!there) {
      drop('both', intervalOf(original.fixes, time) === null ? OUTSIDE : INCOMPLETE);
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
    if (reading.wind && reading.onLand) drop('wind', 'measured on land, where the wind is weaker than over the sea');
    else if (reading.wind && height === null) drop('wind', 'the height of the instrument is not known');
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
          const v = now.at(time, place)!;
          return rows.map((r) => (r.kind === 'pressure' ? v.pressureHpa : r.kind === 'east' ? v.eastMps : v.northMps));
        },
      });
    }
  }
  return { sources, leftOut };
}

function passSources(fixes: SatelliteFixes, original: Field, minutes: 1 | 10, s: Settings): Found {
  const leftOut: FixLeftOut[] = [...fixes.leftOut];
  const groups: { pass: Pass; values: PassValue[] }[][] = [];
  for (const pass of fixes.passes) {
    const drop = (reason: string): void => void leftOut.push({ line: 0, type: pass.type, time: pass.time, reason });
    const i = intervalOf(original.fixes, pass.time);
    if (i === null) {
      drop(OUTSIDE);
      continue;
    }
    const peak = original.peakRadiusM(pass.time);
    if (Number.isNaN(peak) || !original.at(pass.time, stateAt(original.fixes, pass.time, i))) {
      drop(INCOMPLETE);
      continue;
    }
    const values = pass.values.filter((v) => {
      if (v.kind === 'radius' || peak >= pass.sensor.footprintM) return true;
      drop(
        `${v.kind === 'max-wind' ? 'maximum wind' : 'radius of maximum winds'}: the ring of strongest wind ` +
          `(${Math.round(metresToNauticalMiles(peak))} nautical miles) is smaller than the area that one value covers`,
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
      const trackFactor = minutes === 10 ? factor : ONE_TO_TEN_MINUTES * factor;
      return {
        name,
        satellite: true,
        time: pass.time,
        rows,
        predict: (now) => {
          const state = stateAt(now.fixes, pass.time, intervalOf(now.fixes, pass.time)!);
          return values.map((v) => {
            if (v.kind === 'max-wind') return state.maxWindMps * trackFactor;
            if (v.kind === 'max-wind-radius') return Math.log(now.peakRadiusM(pass.time));
            return factor * strongestInQuadrant(now, pass.time, state, v.quadrant, v.radiusM);
          });
        },
      };
    });
  });
  return { sources, leftOut };
}

const rms = (values: readonly number[]): number | null =>
  values.length === 0 ? null : Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length);
const known = (values: readonly (number | null)[]): number[] => values.filter((v) => v !== null);

export function compareSources(sources: readonly Source[], field: Field): Omit<Comparison, 'leftOut'> {
  const compared = [...Map.groupBy(sources, (s) => s.name)].map(([name, list]): SourceComparison => {
    const pressures: { seen: number; calc: number }[] = [];
    const winds: { seen: number; calc: number }[] = [];
    for (const source of list) {
      const calc = source.predict(field);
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
  return { ...compareSources(p.sources, p.field(p.fixes)), leftOut: p.leftOut };
}

/** Names in the option discard that no observation in use has, such as a misspelled station. */
export function unknownDiscards(track: Track, observed: ObservationSet, options: CompareOptions = {}): readonly string[] {
  return prepare(track, observed, options).unknown;
}
