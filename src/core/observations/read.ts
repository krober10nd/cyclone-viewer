/** Reads wind and pressure measured at stations. */
import { parseDateTime } from '../custom/read.ts';
import { cellValue, parseCsv } from '../custom/csv.ts';
import { checkLatitude, MPS_PER_KNOT, normalizeLongitude } from '../units.ts';
import type { Position } from '../geometry.ts';

export interface Reading extends Position {
  readonly station: string;
  readonly time: number;
  /** Line of the file, counted from 1. */
  readonly line: number;
  readonly pressureHpa: number | null;
  /** As measured, at the height of the instrument. The direction is where the wind comes from. */
  readonly wind: { readonly fromDeg: number; readonly speedMps: number } | null;
  readonly gustMps: number | null;
  readonly heightM: number | null;
  /** Minutes over which the wind is averaged, if that is known. */
  readonly averagingMinutes: number | null;
  /** The wind is the highest such average within 10 minutes, and not one at a fixed time. */
  readonly windHighest: boolean;
  /** Wind on land is shown, but not compared with a vortex over the sea. */
  readonly onLand: boolean;
}

/** A value that was left out of use, and why. */
export interface LeftOut {
  readonly station: string;
  readonly time: number;
  readonly line: number;
  readonly what: 'pressure' | 'wind';
  readonly reason: string;
}

export interface Observations {
  readonly readings: readonly Reading[];
  readonly leftOut: readonly LeftOut[];
  readonly unusedColumns: readonly string[];
}

/** Values outside these are faults or codes for "missing", such as 99, 999 and 9999. */
export const PLAUSIBLE = { pressureHpa: [850, 1060], speedMps: [0, 90], heightM: [1, 200], averagingMinutes: [0.05, 10] } as const;

const COLUMNS: Readonly<Record<string, readonly [string, number]>> = {
  station: ['station', 1],
  latitude: ['latitude', 1],
  longitude: ['longitude', 1],
  datetime_utc: ['time', 1],
  sea_level_pressure_hpa: ['pressure', 1],
  wind_from_direction_deg: ['direction', 1],
  wind_speed_mps: ['speed', 1],
  wind_speed_kt: ['speed', MPS_PER_KNOT],
  gust_mps: ['gust', 1],
  gust_kt: ['gust', MPS_PER_KNOT],
  anemometer_height_m: ['height', 1],
  wind_averaging_minutes: ['averaging', 1],
  wind_highest_within_minutes: ['highest', 1],
};

/** Throws SyntaxError for a file that cannot be understood. Single bad values are left out. */
export function readObservations(text: string): Observations {
  const lines = parseCsv(text);
  const isBlank = (i: number): boolean => lines[i]!.cells.every((c) => c.trim() === '');
  const first = lines.findIndex((_, i) => !isBlank(i));
  if (first < 0) throw new SyntaxError('the observation file is empty');
  const headers = lines[first]!.cells.map((c, i) => cellValue(i === 0 ? c.replace(/^\uFEFF/, '') : c));
  const columns = new Map<string, { index: number; factor: number; header: string }>();
  const unusedColumns: string[] = [];
  headers.forEach((header, index) => {
    const name = header.toLowerCase();
    const known = Object.hasOwn(COLUMNS, name) ? COLUMNS[name]! : undefined;
    if (!known) return void unusedColumns.push(header);
    const other = columns.get(known[0]);
    if (other) throw new SyntaxError(`the columns ${other.header} and ${header} give the same thing`);
    columns.set(known[0], { index, factor: known[1], header });
  });
  const missing = ['station', 'latitude', 'longitude', 'datetime_utc'].filter((n) => !columns.has(COLUMNS[n]![0]));
  if (missing.length > 0) throw new SyntaxError(`the observation file has no column ${missing.join(', ')}`);
  if (columns.has('speed') !== columns.has('direction')) {
    throw new SyntaxError('wind needs both a speed and a wind_from_direction_deg column');
  }
  if (!columns.has('pressure') && !columns.has('speed')) {
    throw new SyntaxError('the observation file has neither sea_level_pressure_hpa nor wind');
  }

  const readings: Reading[] = [];
  const leftOut: LeftOut[] = [];
  const seen = new Map<string, number>();
  for (let i = first + 1; i < lines.length; i++) {
    if (isBlank(i)) continue;
    const line = i + 1;
    const fail = (why: string): SyntaxError => new SyntaxError(`line ${line} of the observations: ${why}`);
    const cells = lines[i]!.cells;
    if (cells.length !== headers.length) throw fail(`${cells.length} cells, and the header has ${headers.length}`);
    const cell = (name: string): string => {
      const column = columns.get(name);
      return column ? cellValue(cells[column.index]!) : '';
    };
    const number = (name: string): number | null => {
      const value = cell(name);
      if (/^(nan|na|null|mm)?$/i.test(value)) return null;
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) throw fail(`"${value}" in ${columns.get(name)!.header} is not a number`);
      return parsed * columns.get(name)!.factor;
    };

    const station = cell('station');
    if (station === '') throw fail('no station');
    const time = parseDateTime(cell('time'));
    if (time === null) throw fail(`unreadable time "${cell('time')}"`);
    const latitude = number('latitude');
    const longitude = number('longitude');
    if (latitude === null || longitude === null) throw fail('no position');
    let place: Position;
    try {
      place = { latitudeDeg: checkLatitude(latitude), longitudeDeg: normalizeLongitude(longitude) };
    } catch (error) {
      throw fail((error as Error).message);
    }
    const key = `${station} ${time}`;
    if (seen.has(key)) throw fail(`station ${station} has this time on line ${seen.get(key)} too`);
    seen.set(key, line);

    const drop = (what: LeftOut['what'], reason: string): null => {
      leftOut.push({ station, time, line, what, reason });
      return null;
    };
    const within = (value: number, [low, high]: readonly [number, number]): boolean => value >= low && value <= high;
    let pressureHpa = number('pressure');
    if (pressureHpa !== null && !within(pressureHpa, PLAUSIBLE.pressureHpa)) {
      pressureHpa = drop('pressure', 'not a plausible pressure');
    }
    const heightM = number('height');
    const speedMps = number('speed');
    const averagingMinutes = number('averaging');
    const highest = number('highest');
    const fromDeg = number('direction');
    let wind: Reading['wind'] = null;
    if (speedMps !== null && fromDeg !== null) {
      if (!within(speedMps, PLAUSIBLE.speedMps) || !within(fromDeg, [0, 360])) drop('wind', 'not a plausible wind');
      else if (heightM !== null && !within(heightM, PLAUSIBLE.heightM)) drop('wind', 'not a plausible instrument height');
      else if (averagingMinutes !== null && !within(averagingMinutes, PLAUSIBLE.averagingMinutes)) drop('wind', 'averaged over less than 3 seconds or more than 10 minutes');
      else if (highest !== null && (highest !== 10 || averagingMinutes === null)) drop('wind', 'the highest wind can only be used if it is the highest of 10 minutes, with a known averaging period');
      else wind = { fromDeg, speedMps };
    } else if (speedMps !== null || fromDeg !== null) drop('wind', 'speed or direction is missing');
    readings.push({ station, time, line, ...place, pressureHpa, wind, gustMps: number('gust'), heightM, averagingMinutes, windHighest: highest !== null, onLand: false });
  }
  if (readings.length === 0) throw new SyntaxError('the observation file has no rows below its header');
  readings.sort((a, b) => (a.station < b.station ? -1 : a.station > b.station ? 1 : a.time - b.time));
  return { readings, leftOut: [...leftOut, ...stuck(readings)], unusedColumns };
}

/** A wind, direction and gust that all repeat exactly are an instrument or a record that stopped. */
function stuck(readings: Reading[]): LeftOut[] {
  const found: LeftOut[] = [];
  let previous: Reading | null = null;
  readings.forEach((r, i) => {
    const same =
      previous?.station === r.station &&
      r.wind !== null &&
      previous.wind !== null &&
      r.gustMps !== null &&
      r.wind.speedMps > 0 &&
      r.wind.speedMps === previous.wind.speedMps &&
      r.wind.fromDeg === previous.wind.fromDeg &&
      r.gustMps === previous.gustMps;
    previous = r;
    if (!same) return;
    readings[i] = { ...r, wind: null };
    found.push({
      station: r.station,
      time: r.time,
      line: r.line,
      what: 'wind',
      reason: 'repeats the speed, direction and gust before it exactly',
    });
  });
  return found;
}
