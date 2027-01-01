/** Writes best-track format. Rows that were not edited are written from the text that was read. */
import { distanceM } from '../geometry.ts';
import {
  listChanges,
  QUADRANTS,
  radiiOf,
  radiusQuantity,
  THRESHOLDS_KT,
  valuesAt,
  allValues,
  type Change,
  type Quantity,
  type Threshold,
  type Track,
  type Values,
} from '../track.ts';
import {
  knotsToMps,
  metresToNauticalMiles,
  mpsToKnots,
  MS_PER_HOUR,
  nauticalMilesToMetres,
  normalizeLongitude,
} from '../units.ts';
import {
  field,
  FIELD_NAMES,
  FIELDS,
  parseRow,
  RADIUS_FIELDS,
  rowText,
  withField,
  type FieldName,
  type Row,
} from './fields.ts';
import type { BestTrack, BestTrackFile } from './read.ts';

/** A value that the format cannot hold exactly. */
export interface Rounding {
  readonly time: number;
  readonly quantity: Quantity | 'position';
  /** In stored units. Null for a position, where only the shift is meaningful. */
  readonly requested: number | null;
  readonly written: number | null;
  /** Size of the change in stored units. Metres over the earth for a position. */
  readonly difference: number;
}

export interface Written {
  readonly text: string;
  readonly roundings: readonly Rounding[];
}

interface Format {
  readonly name: FieldName;
  /** Stored unit to the whole number in the file, and back. */
  readonly toFile: (value: number) => number;
  readonly fromFile: (value: number) => number;
}

const same = (value: number): number => value;
const FORMATS: Partial<Record<Quantity, Format>> = {
  maxWindMps: { name: 'maxWind', toFile: mpsToKnots, fromFile: knotsToMps },
  centralPressureHpa: { name: 'centralPressure', toFile: same, fromFile: same },
  outerPressureHpa: { name: 'outerPressure', toFile: same, fromFile: same },
  outerRadiusM: { name: 'outerRadius', toFile: metresToNauticalMiles, fromFile: nauticalMilesToMetres },
  maxWindRadiusM: { name: 'maxWindRadius', toFile: metresToNauticalMiles, fromFile: nauticalMilesToMetres },
  gustMps: { name: 'gust', toFile: mpsToKnots, fromFile: knotsToMps },
};
const SCALAR_QUANTITIES = Object.keys(FORMATS) as Quantity[];

/** Differences below this share of one file unit come from unit conversion, and are not reported. */
const NEGLIGIBLE = 0.01;

/** The rows of one track, in their original order. */
export function writeBestTrack(track: BestTrack): Written {
  const roundings: Rounding[] = [];
  const rows = editedRows(track, roundings);
  const ordered = [...rows.values()].flat().sort((a, b) => a.line - b.line);
  return { text: joinRows(ordered), roundings };
}

/** The whole file, with the edits of the given tracks applied. Lines in no track are kept. */
export function writeBestTrackFile(file: BestTrackFile, tracks: readonly BestTrack[]): Written {
  const roundings: Rounding[] = [];
  const replaced = new Map<number, readonly Row[]>();
  for (const track of tracks) {
    for (const [line, rows] of editedRows(track, roundings)) replaced.set(line, rows);
  }
  return { text: joinRows(file.rows.flatMap((row) => replaced.get(row.line) ?? [row])), roundings };
}

/** Gives every row but the last a line ending, in case rows were added after an unended last line. */
function joinRows(rows: readonly Row[]): string {
  const ending = rows.find((row) => row.ending !== '')?.ending ?? '\n';
  return rows
    .map((row, i) => rowText(row.ending === '' && i < rows.length - 1 ? { ...row, ending } : row))
    .join('');
}

/** Rows of every fix after edits, by the line they came from. A line can give none or several. */
function editedRows(track: BestTrack, roundings: Rounding[]): Map<number, Row[]> {
  const result = new Map<number, Row[]>();
  for (const rows of track.source.rows) for (const row of rows) result.set(row.line, [row]);

  const byFix = Map.groupBy(listChanges(track), (change) => change.fixIndex);
  for (const [fixIndex, changes] of byFix) {
    const real = changes.filter((c) => c.edit.value !== c.original);
    if (real.length === 0) continue;
    const time = track.fixes[fixIndex]!.time;
    const values = valuesAt(track, fixIndex);
    let rows = track.source.rows[fixIndex]!.map((row) => ({ from: row.line, row }));

    const cells = new Map<FieldName, string>();
    formatPosition(real, track.fixes[fixIndex]!.original, values, time, cells, roundings);
    for (const quantity of SCALAR_QUANTITIES) {
      if (!real.some((c) => c.quantity === quantity)) continue;
      const format = FORMATS[quantity]!;
      cells.set(format.name, formatValue(format, quantity, values[quantity], time, roundings));
    }
    rows = rows.map(({ from, row }) => ({
      from,
      row: [...cells].reduce((r, [name, text]) => withField(r, name, text), row),
    }));
    for (const threshold of THRESHOLDS_KT) {
      const names = QUADRANTS.map((q) => radiusQuantity(threshold, q) as Quantity);
      if (real.some((c) => names.includes(c.quantity))) {
        rows = withThreshold(rows, threshold, values, time, roundings);
      }
    }
    for (const row of track.source.rows[fixIndex]!) result.set(row.line, []);
    for (const { from, row } of rows) result.get(from)!.push(row);
  }
  return result;
}

const tenths = (degrees: number): number => Math.round(Math.abs(degrees) * 10);
const latitudeText = (deg: number): string => `${tenths(deg)}${deg < 0 ? 'S' : 'N'}`;
const longitudeText = (deg: number): string => `${tenths(deg)}${deg < 0 ? 'W' : 'E'}`;

function formatPosition(
  changes: readonly Change[],
  original: Values,
  values: Values,
  time: number,
  cells: Map<FieldName, string>,
  roundings: Rounding[],
): void {
  const moved = (q: Quantity): boolean => changes.some((c) => c.quantity === q);
  if (!moved('latitudeDeg') && !moved('longitudeDeg')) return;
  const wanted = { latitudeDeg: values.latitudeDeg!, longitudeDeg: values.longitudeDeg! };
  const written = { latitudeDeg: original.latitudeDeg!, longitudeDeg: original.longitudeDeg! };
  if (moved('latitudeDeg')) {
    cells.set('latitude', latitudeText(wanted.latitudeDeg));
    written.latitudeDeg = (Math.sign(wanted.latitudeDeg) * tenths(wanted.latitudeDeg)) / 10;
  }
  if (moved('longitudeDeg')) {
    cells.set('longitude', longitudeText(wanted.longitudeDeg));
    written.longitudeDeg = (Math.sign(wanted.longitudeDeg) * tenths(wanted.longitudeDeg)) / 10;
  }
  notePosition(wanted, written, time, roundings);
}

function notePosition(
  wanted: { latitudeDeg: number; longitudeDeg: number },
  written: { latitudeDeg: number; longitudeDeg: number },
  time: number,
  roundings: Rounding[],
): void {
  const difference = distanceM(wanted, written);
  if (difference > 1) {
    roundings.push({ time, quantity: 'position', requested: null, written: null, difference });
  }
}

function formatValue(
  format: Format,
  quantity: Quantity,
  value: number | null,
  time: number,
  roundings: Rounding[],
): string {
  if (value === null) return '';
  const exact = format.toFile(value);
  const rounded = Math.round(exact);
  if (Math.abs(exact - rounded) > NEGLIGIBLE) {
    const written = format.fromFile(rounded);
    roundings.push({
      time,
      quantity,
      requested: value,
      written,
      difference: Math.abs(written - value),
    });
  }
  return String(rounded);
}

const radiusFormat = (name: FieldName): Format => ({
  name,
  toFile: metresToNauticalMiles,
  fromFile: nauticalMilesToMetres,
});

function withRadii(
  row: Row,
  threshold: Threshold,
  values: Values,
  time: number,
  roundings: Rounding[] | null,
): Row {
  let next = withField(row, 'threshold', String(threshold));
  next = withField(next, 'radiusCode', 'NEQ');
  QUADRANTS.forEach((quadrant, i) => {
    const name = RADIUS_FIELDS[i]!;
    const quantity = radiusQuantity(threshold, quadrant);
    const text = formatValue(radiusFormat(name), quantity, values[quantity], time, roundings ?? []);
    next = withField(next, name, text);
  });
  return next;
}

type PlacedRow = { from: number; row: Row };

/** Changes, adds or removes the rows of one threshold at one time. */
function withThreshold(
  rows: PlacedRow[],
  threshold: Threshold,
  values: Values,
  time: number,
  roundings: Rounding[],
): PlacedRow[] {
  const isThis = ({ row }: PlacedRow): boolean => Number(field(row, 'threshold')) === threshold;
  const noRadii = ({ row }: PlacedRow): boolean => RADIUS_FIELDS.every((name) => !Number(field(row, name)));
  const radii = radiiOf(values, threshold);

  if (radii === null || radii.every((r) => !r)) {
    const rest = rows.filter((r) => !isThis(r));
    if (rest.length > 0) return rest;
    // The only row of this time still carries its position, so keep it with no threshold.
    return rows.map(({ from, row }) => ({
      from,
      row: RADIUS_FIELDS.reduce((r, name) => withField(r, name, '0'), withField(row, 'threshold', '0')),
    }));
  }
  if (rows.some(isThis)) {
    let reported = false;
    return rows.map((placed) => {
      if (!isThis(placed)) return placed;
      const row = withRadii(placed.row, threshold, values, time, reported ? null : roundings);
      reported = true;
      return { from: placed.from, row };
    });
  }
  // Use a row that has no radii, or copy one, and keep thresholds in increasing order.
  const free = rows.findIndex(noRadii);
  if (free >= 0) {
    return rows.map((placed, i) =>
      i === free ? { from: placed.from, row: withRadii(placed.row, threshold, values, time, roundings) } : placed,
    );
  }
  const after = rows.findLastIndex(({ row }) => Number(field(row, 'threshold')) < threshold);
  const model = rows[Math.max(after, 0)]!;
  const added = { from: model.from, row: withRadii(model.row, threshold, values, time, roundings) };
  return [...rows.slice(0, after + 1), added, ...rows.slice(after + 1)];
}

export interface BestTrackIdentity {
  readonly basin?: string | null;
  readonly cycloneNumber?: number | null;
  readonly technique?: string | null;
  readonly name?: string | null;
}

/** Thrown when a custom track cannot be written as a best track. Names every item missing. */
export class MissingIdentityError extends Error {
  readonly missing: readonly string[];
  constructor(missing: readonly string[]) {
    super(`to write a best track, give its ${missing.join(', ')}`);
    this.name = 'MissingIdentityError';
    this.missing = missing;
  }
}

/**
 * Writes any track as new best-track rows. Identity comes from the track unless given here. Values
 * that the track lacks are left blank.
 */
export function composeBestTrack(track: Track, identity: BestTrackIdentity = {}): Written {
  const basin = identity.basin ?? track.identity.basin;
  const number = identity.cycloneNumber ?? track.identity.cycloneNumber;
  const technique = identity.technique ?? track.identity.technique;
  const name = identity.name ?? track.identity.name;
  const missing = [
    ...(basin ? [] : ['basin']),
    ...(number === null ? ['cyclone number'] : []),
    ...(technique ? [] : ['technique']),
  ];
  if (missing.length > 0) throw new MissingIdentityError(missing);

  const isBest = technique === 'BEST';
  const startTime = isBest ? null : (track.identity.startTime ?? track.fixes[0]?.time ?? 0);
  const roundings: Rounding[] = [];
  const lines: string[] = [];
  const all = allValues(track);
  track.fixes.forEach((fix, i) => {
    const values = all[i]!;
    const cells = new Map<FieldName, string>([
      ['basin', basin!],
      ['cycloneNumber', String(number).padStart(2, '0')],
      ['technique', technique!],
      ...timeCells(fix.time, startTime),
      ['latitude', latitudeText(values.latitudeDeg!)],
      ['longitude', longitudeText(values.longitudeDeg!)],
      ['stormName', (name ?? '').toUpperCase().slice(0, FIELDS.stormName.width - 1)],
    ]);
    const position = { latitudeDeg: values.latitudeDeg!, longitudeDeg: values.longitudeDeg! };
    const placed = {
      latitudeDeg: (Math.sign(position.latitudeDeg) * tenths(position.latitudeDeg)) / 10,
      longitudeDeg: normalizeLongitude((Math.sign(position.longitudeDeg) * tenths(position.longitudeDeg)) / 10),
    };
    notePosition(position, placed, fix.time, roundings);
    for (const quantity of SCALAR_QUANTITIES) {
      const format = FORMATS[quantity]!;
      cells.set(format.name, formatValue(format, quantity, values[quantity], fix.time, roundings));
    }
    const blank = parseRow(i, FIELD_NAMES.map((n) => ' '.repeat(FIELDS[n].width)).join(',') + ', ', '\n');
    const row = [...cells].reduce((r, [n, text]) => withField(r, n, text), blank);
    const given = THRESHOLDS_KT.filter((t) => radiiOf(values, t)?.some((r) => r));
    if (given.length === 0) lines.push(rowText(withField(row, 'threshold', '0')));
    for (const threshold of given) {
      lines.push(rowText(withRadii(row, threshold, values, fix.time, roundings)));
    }
  });
  return { text: lines.join(''), roundings };
}

function timeCells(time: number, startTime: number | null): [FieldName, string][] {
  const stamp = (t: number): string => {
    const d = new Date(t).toISOString();
    return d.slice(0, 4) + d.slice(5, 7) + d.slice(8, 10) + d.slice(11, 13);
  };
  if (startTime === null) {
    const minute = new Date(time).getUTCMinutes();
    return [
      ['dateTime', stamp(time)],
      ['minutes', minute === 0 ? '' : String(minute).padStart(2, '0')],
      ['forecastHour', '0'],
    ];
  }
  const hours = (time - startTime) / MS_PER_HOUR;
  if (!Number.isInteger(hours) || startTime % MS_PER_HOUR !== 0) {
    throw new RangeError('forecast rows hold whole hours only, and this track has times between hours');
  }
  return [
    ['dateTime', stamp(startTime)],
    ['forecastHour', String(hours)],
  ];
}
