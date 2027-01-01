/** Reads best-track and forecast files without dropping or moving anything. */
import {
  makeValues,
  QUADRANTS,

  radiusQuantity,
  THRESHOLDS_KT,
  type Fix,
  type Quantity,
  type Threshold,
  type Track,
  type Values,
} from '../track.ts';
import { knotsToMps, MS_PER_HOUR, nauticalMilesToMetres } from '../units.ts';
import { field, FIELDS, parseRow, RADIUS_FIELDS, type FieldName, type Row } from './fields.ts';

/** The rows behind each fix, in file order. rows[i] belongs to fixes[i]. */
export interface BestTrackSource {
  readonly format: 'best-track';
  readonly rows: readonly (readonly Row[])[];
}

export type BestTrack = Track<BestTrackSource>;

export type IssueKind = 'damaged' | 'no-position' | 'duplicate' | 'unsupported-threshold' | 'differs';

export interface RowIssue {
  readonly line: number;
  readonly kind: IssueKind;
  readonly reason: string;
}

export interface RefusedTrack {
  readonly technique: string;
  readonly startTime: number | null;
  readonly lines: readonly [number, number];
  readonly reason: string;
}

export interface BestTrackFile {
  readonly tracks: readonly BestTrack[];
  readonly issues: readonly RowIssue[];
  readonly refused: readonly RefusedTrack[];
  /** Every line of the file, including those in no track. */
  readonly rows: readonly Row[];
}

/** Basins whose best tracks come from United States agencies that use 1-minute winds. */
const ONE_MINUTE_BASINS = ['AL', 'EP', 'CP'];

/** Best-track rows this far apart belong to different storms that share a number. */
const NEW_STORM_GAP_MS = 60 * 24 * MS_PER_HOUR;

interface ParsedRow {
  readonly row: Row;
  readonly time: number;
  readonly startTime: number;
  readonly isBest: boolean;
  readonly technique: string;
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
}

export function readBestTrackFile(text: string): BestTrackFile {
  const rows = splitLines(text);
  const issues: RowIssue[] = [];
  const groups = new Map<string, ParsedRow[]>();
  const seen = new Map<string, number>();

  for (const row of rows) {
    const line = row.cells.join(',');
    if (line.trim() === '') continue;
    const parsed = parsePlacement(row);
    if ('reason' in parsed) {
      issues.push({ line: row.line, ...parsed });
      continue;
    }
    const first = seen.get(line);
    if (first !== undefined) {
      issues.push({ line: row.line, kind: 'duplicate', reason: `same as line ${first}` });
    } else seen.set(line, row.line);
    const key = [
      field(row, 'basin'),
      field(row, 'cycloneNumber'),
      parsed.technique,
      parsed.isBest ? '' : parsed.startTime,
    ].join(' ');
    const group = groups.get(key);
    if (group) group.push(parsed);
    else groups.set(key, [parsed]);
  }

  const tracks: BestTrack[] = [];
  const refused: RefusedTrack[] = [];
  for (const group of groups.values()) {
    for (const storm of splitStorms(group)) {
      const result = buildTrack(storm);
      if ('track' in result) {
        tracks.push(result.track);
        issues.push(...result.issues);
      } else refused.push(result);
    }
  }
  issues.sort((a, b) => a.line - b.line);
  return { tracks, issues, refused, rows };
}

function splitLines(text: string): Row[] {
  const rows: Row[] = [];
  for (const match of text.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)) {
    if (match[0] === '') continue;
    rows.push(parseRow(rows.length + 1, match[1]!, match[2]!));
  }
  return rows;
}

type Problem = { kind: IssueKind; reason: string };

function parsePlacement(row: Row): ParsedRow | Problem {
  const damaged = (reason: string): Problem => ({ kind: 'damaged', reason });
  if (row.cells.length < FIELDS.longitude.number) {
    return damaged(`only ${row.cells.length} fields, and a position needs ${FIELDS.longitude.number}`);
  }
  const technique = field(row, 'technique');
  if (!technique) return damaged('no technique');
  const isBest = technique === 'BEST';

  const startTime = parseStart(field(row, 'dateTime'));
  if (startTime === null) return damaged(`unreadable date "${field(row, 'dateTime')}"`);
  const hourText = field(row, 'forecastHour');
  if (!/^-?\d*$/.test(hourText)) return damaged(`unreadable forecast hour "${hourText}"`);
  let time = startTime + Number(hourText || 0) * MS_PER_HOUR;
  if (isBest) {
    const minutes = field(row, 'minutes');
    if (!/^\d{0,2}$/.test(minutes) || Number(minutes) > 59) {
      return damaged(`unreadable minutes "${minutes}"`);
    }
    time += Number(minutes || 0) * 60_000;
  }

  const latitude = parseCoordinate(field(row, 'latitude'), 'N', 'S', 90);
  const longitude = parseCoordinate(field(row, 'longitude'), 'E', 'W', 180);
  if (latitude === 0 && longitude === 0) {
    return { kind: 'no-position', reason: 'latitude and longitude are both zero' };
  }
  if (latitude === null) return damaged(`unreadable latitude "${field(row, 'latitude')}"`);
  if (longitude === null) return damaged(`unreadable longitude "${field(row, 'longitude')}"`);

  for (const name of NUMBER_FIELDS) {
    const value = field(row, name);
    if (value !== '' && !/^\d+(\.\d+)?$/.test(value)) return damaged(`unreadable ${name} "${value}"`);
  }
  return { row, time, startTime, isBest, technique, latitudeDeg: latitude, longitudeDeg: longitude };
}

const NUMBER_FIELDS: readonly FieldName[] = [
  'maxWind',
  'centralPressure',
  'threshold',
  ...RADIUS_FIELDS,
  'outerPressure',
  'outerRadius',
  'maxWindRadius',
  'gust',
];

function parseStart(text: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})$/.exec(text);
  if (!m) return null;
  const [year, month, day, hour] = m.slice(1).map(Number) as [number, number, number, number];
  const time = Date.UTC(year, month - 1, day, hour);
  const back = new Date(time);
  const valid = back.getUTCMonth() === month - 1 && back.getUTCDate() === day && hour < 24;
  return valid ? time : null;
}

/** "283N" is 28.3 and "945W" is -94.5. Tenths of a degree unless a decimal point is given. */
function parseCoordinate(text: string, plus: string, minus: string, limit: number): number | null {
  const m = /^(\d+(?:\.\d+)?)([NSEW])$/.exec(text.toUpperCase());
  if (!m || (m[2] !== plus && m[2] !== minus)) return null;
  const size = m[1]!.includes('.') ? Number(m[1]) : Number(m[1]) / 10;
  if (size > limit) return null;
  return m[2] === minus && size !== 0 ? -size : size;
}

/** A file can hold several years, and storms of different years share basin and number. */
function splitStorms(group: ParsedRow[]): ParsedRow[][] {
  if (!group[0]!.isBest) return [group];
  const ordered = [...group].sort((a, b) => a.time - b.time || a.row.line - b.row.line);
  const storms: ParsedRow[][] = [];
  let previous = -Infinity;
  for (const parsed of ordered) {
    if (parsed.time - previous > NEW_STORM_GAP_MS) storms.push([]);
    storms.at(-1)!.push(parsed);
    previous = parsed.time;
  }
  return storms;
}

const numberOrNull = (row: Row, name: FieldName): number | null => {
  const text = field(row, name);
  return text === '' || Number(text) === 0 ? null : Number(text);
};

/** Values that every row of one time should repeat. A conflict in the first group refuses the track. */
const SHARED: readonly { name: FieldName; quantity: Quantity; fatal: boolean; convert: (v: number) => number }[] = [
  { name: 'maxWind', quantity: 'maxWindMps', fatal: true, convert: knotsToMps },
  { name: 'centralPressure', quantity: 'centralPressureHpa', fatal: true, convert: (v) => v },
  { name: 'outerPressure', quantity: 'outerPressureHpa', fatal: false, convert: (v) => v },
  { name: 'outerRadius', quantity: 'outerRadiusM', fatal: false, convert: nauticalMilesToMetres },
  { name: 'maxWindRadius', quantity: 'maxWindRadiusM', fatal: false, convert: nauticalMilesToMetres },
  { name: 'gust', quantity: 'gustMps', fatal: false, convert: knotsToMps },
];

function buildTrack(group: ParsedRow[]): { track: BestTrack; issues: RowIssue[] } | RefusedTrack {
  const first = group[0]!;
  const byTime = new Map<number, ParsedRow[]>();
  for (const parsed of group) {
    const same = byTime.get(parsed.time);
    if (same) same.push(parsed);
    else byTime.set(parsed.time, [parsed]);
  }

  const issues: RowIssue[] = [];
  const fixes: Fix[] = [];
  const rows: Row[][] = [];
  for (const [time, same] of [...byTime].sort(([a], [b]) => a - b)) {
    const merged = mergeRows(same);
    if ('conflict' in merged) {
      return {
        technique: first.technique,
        startTime: first.isBest ? null : first.startTime,
        ...merged.conflict,
      };
    }
    issues.push(...merged.issues);
    fixes.push({ time, original: merged.values });
    rows.push(same.map((p) => p.row).sort((a, b) => a.line - b.line));
  }

  const basin = field(first.row, 'basin') || null;
  const number = Number(field(first.row, 'cycloneNumber'));
  const names = group.map((p) => field(p.row, 'stormName')).filter((name) => name !== '');
  const track: BestTrack = {
    kind: first.isBest ? 'best-track' : 'forecast',
    identity: {
      basin,
      cycloneNumber: Number.isInteger(number) && number > 0 ? number : null,
      technique: first.technique,
      name: names.at(-1) ?? null,
      startTime: first.isBest ? null : first.startTime,
    },
    windAveragingMinutes: basin && ONE_MINUTE_BASINS.includes(basin) ? 1 : null,
    fixes,
    edits: [],
    source: { format: 'best-track', rows },
  };
  return { track, issues };
}

type Conflict = { lines: readonly [number, number]; reason: string };

function mergeRows(same: ParsedRow[]): { values: Values; issues: RowIssue[] } | { conflict: Conflict } {
  const first = same[0]!;
  const issues: RowIssue[] = [];
  const given: Partial<Record<Quantity, number | null>> = {};
  const conflict = (other: Row, now: Row, what: string): { conflict: Conflict } => ({
    conflict: { lines: [other.line, now.line], reason: `two rows for one time disagree: ${what}` },
  });

  for (const { row, latitudeDeg, longitudeDeg } of same) {
    if (latitudeDeg !== first.latitudeDeg || longitudeDeg !== first.longitudeDeg) {
      const text = (r: Row): string => `${field(r, 'latitude')} ${field(r, 'longitude')}`;
      return conflict(first.row, row, `position ${text(first.row)} and ${text(row)}`);
    }
  }
  for (const { name, quantity, fatal, convert } of SHARED) {
    let from: { row: Row; value: number } | null = null;
    for (const { row } of same) {
      const value = numberOrNull(row, name);
      if (value === null) continue;
      if (from === null) {
        from = { row, value };
        given[quantity] = convert(value);
      } else if (from.value !== value) {
        const what = `${name} ${from.value} and ${value}`;
        if (fatal) return conflict(from.row, row, what);
        issues.push({
          line: row.line,
          kind: 'differs',
          reason: `${what}; the value from line ${from.row.line} is used`,
        });
      }
    }
  }

  const radiiFrom = new Map<Threshold, { row: Row; radii: (number | null)[] }>();
  for (const { row } of same) {
    const radii = readRadii(row);
    if (radii.every((r) => !r)) continue;
    const threshold = Number(field(row, 'threshold'));
    if (!THRESHOLDS_KT.includes(threshold as Threshold)) {
      issues.push({
        line: row.line,
        kind: 'unsupported-threshold',
        reason: `wind radii for ${threshold} knots are kept in the file but not used`,
      });
      continue;
    }
    const known = radiiFrom.get(threshold as Threshold);
    if (!known) {
      radiiFrom.set(threshold as Threshold, { row, radii });
      QUADRANTS.forEach((quadrant, i) => {
        given[radiusQuantity(threshold as Threshold, quadrant)] = 
          radii[i] == null ? null : nauticalMilesToMetres(radii[i]!);
      });
    } else if (known.radii.some((r, i) => r !== radii[i])) {
      return conflict(
        known.row,
        row,
        `${threshold}-knot radii ${show(known.radii)} and ${show(radii)}`,
      );
    }
  }
  const { latitudeDeg, longitudeDeg } = first;
  return { values: makeValues({ ...given, latitudeDeg, longitudeDeg }), issues };
}

const show = (radii: (number | null)[]): string => radii.map((r) => r ?? 'blank').join(', ');

/** In nautical miles. Blank is null, and a full-circle radius applies to all four quadrants. */
function readRadii(row: Row): (number | null)[] {
  const radii = RADIUS_FIELDS.map((name) => {
    const text = field(row, name);
    return text === '' ? null : Number(text);
  });
  return field(row, 'radiusCode') === 'AAA' ? radii.map(() => radii[0]!) : radii;
}

