/** Comma-separated text that remembers exactly how each cell was written. */

export interface CsvLine {
  /** Cells as written, with any quotes. */
  readonly cells: readonly string[];
  readonly ending: string;
}

/** Splits text at commas and line ends that are not inside quotes. Throws on an unclosed quote. */
export function parseCsv(text: string): CsvLine[] {
  const lines: CsvLine[] = [];
  let cells: string[] = [];
  let start = 0;
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === ',') {
      cells.push(text.slice(start, i));
      start = i + 1;
    } else if (!quoted && (c === '\n' || c === '\r')) {
      const ending = c === '\r' && text[i + 1] === '\n' ? '\r\n' : c;
      cells.push(text.slice(start, i));
      lines.push({ cells, ending });
      cells = [];
      i += ending.length;
      start = i;
      continue;
    }
    i++;
  }
  if (quoted) throw new SyntaxError('the file has a quotation mark that is never closed');
  if (start < text.length || cells.length > 0) {
    cells.push(text.slice(start));
    lines.push({ cells, ending: '' });
  }
  return lines;
}

/** The value of a cell, without quotes or outer spaces. */
export function cellValue(cell: string): string {
  const trimmed = cell.trim();
  return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')
    ? trimmed.slice(1, -1).replaceAll('""', '"').trim()
    : trimmed;
}

export const quoteCell = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

export const lineText = (line: CsvLine): string => line.cells.join(',') + line.ending;
