/**
 * Fields of the Automated Tropical Cyclone Forecasting system's track format, numbered from 1 as in
 * https://science.nrlmry.navy.mil/atcf/docs/database/new/abrdeck.html
 *
 * Every read and write of a field goes through this table. Widths are those of the National
 * Hurricane Center's files, counted between commas.
 */
export const FIELDS = {
  basin: { number: 1, width: 2 },
  cycloneNumber: { number: 2, width: 3 },
  dateTime: { number: 3, width: 11 },
  /** Minutes in a best-track row, a sorting number in a forecast row. */
  minutes: { number: 4, width: 3 },
  technique: { number: 5, width: 5 },
  forecastHour: { number: 6, width: 4 },
  latitude: { number: 7, width: 5 },
  longitude: { number: 8, width: 6 },
  maxWind: { number: 9, width: 4 },
  centralPressure: { number: 10, width: 5 },
  stage: { number: 11, width: 3 },
  threshold: { number: 12, width: 4 },
  radiusCode: { number: 13, width: 4 },
  radiusNe: { number: 14, width: 5 },
  radiusSe: { number: 15, width: 5 },
  radiusSw: { number: 16, width: 5 },
  radiusNw: { number: 17, width: 5 },
  outerPressure: { number: 18, width: 5 },
  outerRadius: { number: 19, width: 5 },
  maxWindRadius: { number: 20, width: 4 },
  gust: { number: 21, width: 4 },
  eyeDiameter: { number: 22, width: 4 },
  subregion: { number: 23, width: 4 },
  maxSeas: { number: 24, width: 4 },
  initials: { number: 25, width: 4 },
  direction: { number: 26, width: 4 },
  speed: { number: 27, width: 4 },
  stormName: { number: 28, width: 11 },
  depth: { number: 29, width: 2 },
} as const;

export type FieldName = keyof typeof FIELDS;

export const RADIUS_FIELDS = ['radiusNe', 'radiusSe', 'radiusSw', 'radiusNw'] as const;

export const FIELD_NAMES = Object.keys(FIELDS) as FieldName[];

/** One line, split at commas with the spacing kept. */
export interface Row {
  /** Counted from 1. */
  readonly line: number;
  readonly cells: readonly string[];
  /** Line ending as read: "\n", "\r\n", or "" at the end of a file without one. */
  readonly ending: string;
}

export const parseRow = (line: number, text: string, ending: string): Row => ({
  line,
  cells: text.split(','),
  ending,
});

export const rowText = (row: Row): string => row.cells.join(',') + row.ending;

export const field = (row: Row, name: FieldName): string =>
  (row.cells[FIELDS[name].number - 1] ?? '').trim();

/** Replaces one field, right-aligned in its present width. Throws if the text does not fit. */
export function withField(row: Row, name: FieldName, text: string): Row {
  const index = FIELDS[name].number - 1;
  const cells = [...row.cells];
  // Short rows end early, often with a stub of spaces. Extend them with fields of normal width.
  while (cells.length <= index) {
    const last = cells.length - 1;
    cells[last] = widen(cells[last]!, last);
    cells.push('');
  }
  if (index === cells.length - 1) cells[index] = widen(cells[index]!, index);
  const width = cells[index]!.length;
  if (text.length > width) {
    throw new RangeError(`line ${row.line}: "${text}" does not fit the ${width} characters of ${name}`);
  }
  cells[index] = text.padStart(width);
  return { ...row, cells };
}

function widen(cell: string, index: number): string {
  const name = FIELD_NAMES[index];
  return name && cell.trim() === '' ? cell.padEnd(FIELDS[name].width) : cell;
}
