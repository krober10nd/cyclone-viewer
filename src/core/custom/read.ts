/** Reads custom comma-separated tracks. Refuses anything that it would otherwise have to guess. */
import {
  editTrack,
  makeValues,
  QUANTITIES,
  type Fix,
  type Quantity,
  type Track,
  type Values,
} from '../track.ts';
import {
  acceptedNames,
  knownColumn,
  normalizeName,
  TIME_COLUMN,
  TIME_PARTS,
  type ColumnUnit,
} from './columns.ts';
import { cellValue, parseCsv, type CsvLine } from './csv.ts';

export interface SourceColumn {
  readonly header: string;
  readonly index: number;
  readonly unit: ColumnUnit;
}

/** What is needed to write the file back with its own columns, order, units and text. */
export interface CustomSource {
  readonly format: 'custom';
  readonly lines: readonly CsvLine[];
  /** lines[lineOfFix[i]] holds fixes[i]. */
  readonly lineOfFix: readonly number[];
  readonly columns: ReadonlyMap<Quantity, readonly SourceColumn[]>;
}

export type CustomTrack = Track<CustomSource>;

export type CustomFileProblem =
  | 'empty'
  | 'repeated-column'
  | 'missing-column'
  | 'conflicting-columns'
  | 'no-times'
  | 'bad-time'
  | 'conflicting-times'
  | 'repeated-time'
  | 'bad-value'
  | 'faulty-2025-export';

export class CustomFileError extends Error {
  readonly problem: CustomFileProblem;
  /** Line of the file, counted from 1, if the problem is in one line. */
  readonly line: number | null;
  /** Columns involved. For conflicting columns, the ones to choose from. */
  readonly columns: readonly string[];
  readonly quantity: Quantity | null;
  constructor(
    problem: CustomFileProblem,
    message: string,
    details: { line?: number; columns?: readonly string[]; quantity?: Quantity } = {},
  ) {
    super(message);
    this.name = 'CustomFileError';
    this.problem = problem;
    this.line = details.line ?? null;
    this.columns = details.columns ?? [];
    this.quantity = details.quantity ?? null;
  }
}

export interface CustomReadOptions {
  /** Which column to use for a quantity that two columns describe differently. */
  readonly chooseColumns?: Readonly<Partial<Record<Quantity, string>>>;
  /** Averaging period of the winds in minutes, if the user knows it. */
  readonly windAveragingMinutes?: number | null;
}

export interface CustomFile {
  readonly track: CustomTrack;
  /** Columns that were kept but not used. */
  readonly unusedColumns: readonly string[];
}

export function readCustomFile(text: string, options: CustomReadOptions = {}): CustomFile {
  const lines = parseCsv(text);
  const headerLine = lines.findIndex((line) => !isBlank(line));
  if (headerLine < 0) throw new CustomFileError('empty', 'the file is empty');
  const headers = lines[headerLine]!.cells.map((cell, i) =>
    // A byte-order mark, which some spreadsheets add, is not part of the first name.
    cellValue(i === 0 ? cell.replace(/^\uFEFF/, '') : cell),
  );
  const dataLines = lines.flatMap((line, i) => (i > headerLine && !isBlank(line) ? [i] : []));
  if (dataLines.length === 0) throw new CustomFileError('empty', 'the file has no rows below its header');

  const columns = findColumns(headers);
  for (const i of dataLines) {
    const count = lines[i]!.cells.length;
    if (count !== headers.length) {
      throw new CustomFileError('bad-value', `line ${i + 1} has ${count} cells, and the header has ${headers.length}`, {
        line: i + 1,
      });
    }
  }
  const cell = (line: number, index: number): string => cellValue(lines[line]!.cells[index]!);
  refuseFaultyExport(headers, dataLines, cell);

  const readTime = timeReader(headers, cell);
  const number = (line: number, column: SourceColumn): number | null => {
    const value = cell(line, column.index);
    if (/^(nan|na|null)?$/i.test(value)) return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new CustomFileError('bad-value', `line ${line + 1}: "${value}" in ${column.header} is not a number`, {
        line: line + 1,
        columns: [column.header],
      });
    }
    return parsed * column.unit.factor;
  };

  // Where two columns give one quantity, the other column is the original and the chosen one an edit.
  const base = new Map<Quantity, SourceColumn>();
  const chosen = new Map<Quantity, SourceColumn>();
  for (const [quantity, found] of columns) {
    const clash = found.length > 1 ? firstConflict(found, dataLines, number) : null;
    if (!clash) {
      base.set(quantity, found[0]!);
      continue;
    }
    const wanted = options.chooseColumns?.[quantity];
    const pick = found.find((c) => wanted !== undefined && normalizeName(c.header) === normalizeName(wanted));
    if (!pick) {
      const names = found.map((c) => c.header);
      throw new CustomFileError(
        'conflicting-columns',
        `line ${clash + 1}: ${names.join(' and ')} give different values (` +
          `${found.map((c) => cell(clash, c.index) || 'blank').join(' and ')}); choose the column to use`,
        { line: clash + 1, columns: names, quantity },
      );
    }
    chosen.set(quantity, pick);
    base.set(quantity, found.find((c) => c !== pick)!);
  }

  const fixes: Fix[] = [];
  const lineAtTime = new Map<number, number>();
  const readValues = (line: number, from: ReadonlyMap<Quantity, SourceColumn>): Values => {
    const given: Partial<Record<Quantity, number | null>> = {};
    for (const [quantity, column] of from) given[quantity] = number(line, column);
    const { latitudeDeg, longitudeDeg } = given;
    for (const [quantity, value] of [
      ['latitudeDeg', latitudeDeg],
      ['longitudeDeg', longitudeDeg],
    ] as const) {
      if (value === null || value === undefined) {
        const header = from.get(quantity)!.header;
        throw new CustomFileError('bad-value', `line ${line + 1}: ${header} is blank`, {
          line: line + 1,
          columns: [header],
        });
      }
    }
    try {
      return makeValues({ ...given, latitudeDeg: latitudeDeg!, longitudeDeg: longitudeDeg! });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw new CustomFileError('bad-value', `line ${line + 1}: ${error.message}`, { line: line + 1 });
    }
  };
  for (const line of dataLines) {
    const time = readTime(line);
    const earlier = lineAtTime.get(time);
    if (earlier !== undefined) {
      throw new CustomFileError(
        'repeated-time',
        `lines ${earlier + 1} and ${line + 1} have the same time, ${new Date(time).toISOString()}`,
        { line: line + 1 },
      );
    }
    lineAtTime.set(time, line);
    fixes.push({ time, original: readValues(line, base) });
  }

  const nameColumn = headers.findIndex((h) => normalizeName(h) === 'name');
  let track: CustomTrack = {
    kind: 'custom',
    identity: {
      basin: null,
      cycloneNumber: null,
      technique: null,
      name: nameColumn >= 0 ? cell(dataLines[0]!, nameColumn) || null : null,
      startTime: null,
    },
    windAveragingMinutes: options.windAveragingMinutes ?? null,
    fixes,
    edits: [],
    source: { format: 'custom', lines, lineOfFix: dataLines, columns },
  };
  if (chosen.size > 0) {
    const preferred = new Map([...base, ...chosen]);
    dataLines.forEach((line, fixIndex) => {
      const values = readValues(line, preferred);
      for (const [quantity, column] of chosen) {
        if (values[quantity] === fixes[fixIndex]!.original[quantity]) continue;
        track = editTrack(track, {
          fixIndex,
          quantity,
          value: values[quantity],
          origin: 'column-choice',
          reason: `${column.header} was chosen over ${base.get(quantity)!.header}`,
        });
      }
    });
  }
  const used = new Set([...columns.values()].flat().map((c) => c.index));
  const timeNames: readonly string[] = [TIME_COLUMN, ...TIME_PARTS];
  const unusedColumns = headers.filter(
    (header, i) => !used.has(i) && i !== nameColumn && !timeNames.includes(normalizeName(header)),
  );
  return { track, unusedColumns };
}

const isBlank = (line: CsvLine): boolean => line.cells.every((cell) => cellValue(cell) === '');

function findColumns(headers: readonly string[]): Map<Quantity, SourceColumn[]> {
  const seen = new Set<string>();
  const columns = new Map<Quantity, SourceColumn[]>();
  headers.forEach((header, index) => {
    const name = normalizeName(header);
    const known = knownColumn(header);
    const isTime = name === TIME_COLUMN || (TIME_PARTS as readonly string[]).includes(name);
    if (!known && !isTime) return;
    if (seen.has(name)) {
      throw new CustomFileError('repeated-column', `there are two columns named ${header}`, { columns: [header] });
    }
    seen.add(name);
    if (!known) return;
    const column = { header, index, unit: known.unit };
    const found = columns.get(known.quantity);
    if (found) found.push(column);
    else columns.set(known.quantity, [column]);
  });
  for (const quantity of ['latitudeDeg', 'longitudeDeg'] as const) {
    if (!columns.has(quantity)) {
      const what = quantity === 'latitudeDeg' ? 'latitude' : 'longitude';
      throw new CustomFileError(
        'missing-column',
        `no ${what} column. Accepted names: ${acceptedNames(quantity).join(', ')}. ` +
          `Columns found: ${headers.join(', ')}`,
        { columns: headers, quantity },
      );
    }
  }
  // Keep the order of quantities fixed, whatever the order of columns.
  return new Map(QUANTITIES.flatMap((q) => (columns.has(q) ? [[q, columns.get(q)!]] : [])));
}

function firstConflict(
  found: readonly SourceColumn[],
  lines: readonly number[],
  number: (line: number, column: SourceColumn) => number | null,
): number | null {
  const first = found[0]!;
  for (const line of lines) {
    const expected = number(line, first);
    for (const other of found.slice(1)) {
      const value = number(line, other);
      if (value === expected) continue;
      // Two units cannot agree to the last digit, so allow for rounding between them.
      const tolerance = other.unit.factor === first.unit.factor ? 1e-9 : 1e-3;
      const scale = Math.max(Math.abs(value ?? 0), Math.abs(expected ?? 0));
      if (value === null || expected === null || Math.abs(value - expected) > tolerance * scale) return line;
    }
  }
  return null;
}

/**
 * The 2025 application wrote gusts as the radius of maximum winds when it exported a best track or
 * forecast. Those files are recognized by the columns that only it wrote together.
 */
function refuseFaultyExport(
  headers: readonly string[],
  lines: readonly number[],
  cell: (line: number, index: number) => string,
): void {
  const names = headers.map(normalizeName);
  const radius = names.indexOf('radius_of_maximum_winds_m');
  const isExport = ['storm_id', 'model', 'datetime', 'forecast_hour'].every((name) => names.includes(name));
  if (isExport && radius >= 0 && lines.some((line) => cell(line, radius) !== '')) {
    throw new CustomFileError(
      'faulty-2025-export',
      'this file was exported from a best track or forecast by the 2025 version, which wrote gusts as the ' +
        'radius of maximum winds. Load the original best-track file instead',
      { columns: [headers[radius]!] },
    );
  }
}

function timeReader(
  headers: readonly string[],
  cell: (line: number, index: number) => string,
): (line: number) => number {
  const names = headers.map(normalizeName);
  const whole = names.indexOf(TIME_COLUMN);
  const parts = TIME_PARTS.map((name) => names.indexOf(name));
  const hasParts = parts.slice(0, 4).every((i) => i >= 0);
  if (whole < 0 && !hasParts) {
    throw new CustomFileError(
      'no-times',
      `every row needs a time. Give ${TIME_COLUMN}, or ${TIME_PARTS.slice(0, 4).join(', ')} ` +
        `and optionally ${TIME_PARTS[4]}`,
    );
  }
  return (line) => {
    const bad = (text: string): CustomFileError =>
      new CustomFileError('bad-time', `line ${line + 1}: unreadable time "${text}"`, { line: line + 1 });
    let time: number | null = null;
    if (whole >= 0) {
      const text = cell(line, whole);
      time = parseDateTime(text);
      if (time === null) throw bad(text);
    }
    if (hasParts) {
      const texts = parts.map((i) => (i >= 0 ? cell(line, i) : ''));
      const fromParts = parseParts(texts);
      if (fromParts === null) throw bad(texts.join(' '));
      // Separate columns have no seconds.
      if (time !== null && Math.floor(time / 60_000) !== fromParts / 60_000) {
        throw new CustomFileError(
          'conflicting-times',
          `line ${line + 1}: ${headers[whole]} is ${new Date(time).toISOString()}, and the separate time ` +
            `columns give ${new Date(fromParts).toISOString()}`,
          { line: line + 1 },
        );
      }
      time ??= fromParts;
    }
    return time!;
  };
}

/** Accepts "2024-06-26 03:00[:00]" with a space or T, and an optional Z or +00:00. */
export function parseDateTime(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.0+)?)?(?:Z|\+00:?00)?$/.exec(text);
  return m ? utc(m.slice(1).map((v) => Number(v ?? 0))) : null;
}

function parseParts(texts: readonly string[]): number | null {
  const values = texts.map((t, i) => (i === 4 && t === '' ? 0 : t === '' ? NaN : Number(t)));
  return values.every(Number.isInteger) ? utc(values) : null;
}

/** Null unless every part is in its normal range. */
function utc(parts: readonly number[]): number | null {
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = parts;
  const d = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  const exact =
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day &&
    d.getUTCHours() === hour &&
    d.getUTCMinutes() === minute &&
    d.getUTCSeconds() === second;
  return exact ? d.getTime() : null;
}
