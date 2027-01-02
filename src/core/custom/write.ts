/** Writes custom comma-separated tracks. */
import {
  allValues,
  QUANTITIES,
  QUADRANTS,
  radiusQuantity,
  THRESHOLDS_KT,
  type Quantity,
  type Track,
} from '../track.ts';
import { outputName, TIME_COLUMN, type ColumnUnit } from './columns.ts';
import { cellValue, lineText, quoteCell, type CsvLine } from './csv.ts';
import type { CustomTrack } from './read.ts';

/**
 * Writes a custom track with its own columns, order and units. Cells whose value did not change
 * keep their text. An edited quantity that the file has no column for gets a new column at the end.
 */
export function writeCustomFile(track: CustomTrack): string {
  const { lines, lineOfFix, columns } = track.source;
  const values = allValues(track);
  const edited = new Map(track.edits.map((e) => [`${e.fixIndex} ${e.quantity}`, e]));
  const added = [...new Set(track.edits.map((e) => e.quantity))]
    .filter((q) => !columns.has(q))
    .sort((a, b) => QUANTITIES.indexOf(a) - QUANTITIES.indexOf(b));
  const fixOfLine = new Map(lineOfFix.map((line, fixIndex) => [line, fixIndex]));
  const headerLine = lines.findIndex((line) => line.cells.some((c) => c.trim() !== ''));

  const usesEast360 = (columns.get('longitudeDeg') ?? []).some(({ index }) =>
    lineOfFix.some((line) => Number(cellValue(lines[line]!.cells[index]!)) >= 180),
  );

  const output = lines.map((line, i): CsvLine => {
    if (i === headerLine) return { ...line, cells: [...line.cells, ...added.map(outputName)] };
    const fixIndex = fixOfLine.get(i);
    if (fixIndex === undefined) return line;
    const cells = [...line.cells];
    for (const [quantity, sources] of columns) {
      if (!edited.has(`${fixIndex} ${quantity}`)) continue;
      // All columns for a quantity are updated, so that the file cannot disagree with itself.
      for (const { index, unit } of sources) {
        let value = values[fixIndex]![quantity];
        // A file that counts longitude to 360 keeps doing so.
        if (quantity === 'longitudeDeg' && value !== null && value < 0 && usesEast360) value += 360;
        cells[index] = formatNumber(value, unit);
      }
    }
    for (const quantity of added) cells.push(formatNumber(values[fixIndex]![quantity]));
    return { ...line, cells };
  });
  return output.map(lineText).join('');
}

/** Writes any track as a new custom file: one row for each time, in stored units. */
export function composeCustomFile(track: Track): string {
  const values = allValues(track);
  const isForecast = track.kind === 'forecast';
  const always: Quantity[] = [
    'latitudeDeg',
    'longitudeDeg',
    'maxWindMps',
    'centralPressureHpa',
    'outerPressureHpa',
    'maxWindRadiusM',
    'outerRadiusM',
  ];
  const optional: Quantity[] = values.some((v) => v.gustMps !== null) ? ['gustMps'] : [];
  const radii = THRESHOLDS_KT.flatMap((threshold) => {
    const names = QUADRANTS.map((q): Quantity => radiusQuantity(threshold, q));
    return values.some((v) => names.some((name) => v[name] !== null)) ? names : [];
  });
  const quantities = [...always, ...optional, ...radii];
  const { name, technique, startTime } = track.identity;
  const rows = track.fixes.map((fix, i) => [
    name ?? '',
    ...(isForecast ? [technique ?? '', startTime === null ? '' : formatTime(startTime)] : []),
    formatTime(fix.time),
    ...quantities.map((q) => formatNumber(values[i]![q])),
  ]);
  const header = [
    'name',
    ...(isForecast ? ['technique', 'start_time_utc'] : []),
    TIME_COLUMN,
    ...quantities.map(outputName),
  ];
  return [header, ...rows].map((row) => row.map(quoteCell).join(',') + '\n').join('');
}

/** Ten significant digits: far finer than any observation, and free of conversion noise. */
function formatNumber(value: number | null, unit?: ColumnUnit): string {
  if (value === null) return '';
  return String(Number((value / (unit?.factor ?? 1)).toPrecision(10)));
}

const formatTime = (time: number): string => new Date(time).toISOString().slice(0, 19).replace('T', ' ');
