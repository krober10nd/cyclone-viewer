/**
 * Infrared satellite images of cloud tops, as grids of temperature, and the gray shades in which the
 * Dvorak technique reads them.
 *
 * Images come from the GridSat-B1 climate data record of the National Centers for Environmental
 * Information: the whole globe from 70 S to 70 N, every 3 hours since 1980, in steps of 0.07 degrees.
 * https://www.ncei.noaa.gov/products/gridded-geostationary-brightness-temperature
 */
import type { Position } from './geometry.ts';
import { MS_PER_HOUR, normalizeLongitude } from './units.ts';

export interface InfraredImage {
  readonly time: number;
  /** Centers of the first row and column. Rows go north and columns east, in equal steps. */
  readonly southDeg: number;
  readonly westDeg: number;
  readonly stepDeg: number;
  readonly columns: number;
  readonly rows: number;
  /** Temperature in kelvins, by rows. NaN where there is none. */
  readonly kelvin: Float64Array;
}

const KELVIN = 273.15;

/**
 * Steps of the "BD" enhancement (Dvorak, 1984, NOAA Technical Report NESDIS 11): from this temperature
 * in degrees Celsius down to the next, and the name that analysts use. Gray from 0 (black) to 255. The
 * two warmest steps run from the first gray to the second.
 */
export const DVORAK_SHADES = [
  { fromC: Infinity, name: 'warm medium gray', gray: [60, 200] },
  { fromC: 9, name: 'off white', gray: [109, 202] },
  { fromC: -30, name: 'dark gray', gray: [60, 60] },
  { fromC: -42, name: 'medium gray', gray: [110, 110] },
  { fromC: -54, name: 'light gray', gray: [160, 160] },
  { fromC: -64, name: 'black', gray: [0, 0] },
  { fromC: -70, name: 'white', gray: [255, 255] },
  { fromC: -76, name: 'cold medium gray', gray: [135, 135] },
  { fromC: -81, name: 'cold dark gray', gray: [85, 85] },
] as const;

export function dvorakShade(kelvin: number): { readonly name: string; readonly gray: number } {
  const celsius = kelvin - KELVIN;
  let k = 0;
  while (k + 1 < DVORAK_SHADES.length && celsius <= DVORAK_SHADES[k + 1]!.fromC) k++;
  const { name, gray } = DVORAK_SHADES[k]!;
  const [top, bottom] = k === 0 ? [30, 9] : [9, -30];
  const part = k > 1 ? 0 : Math.min(1, Math.max(0, (top - celsius) / (top - bottom)));
  return { name, gray: Math.round(gray[0] + part * (gray[1] - gray[0])) };
}

/** Temperature at a place, between the nearest four values. NaN outside the image. */
export function temperatureAt(image: InfraredImage, { latitudeDeg, longitudeDeg }: Position): number {
  const y = (latitudeDeg - image.southDeg) / image.stepDeg;
  let x = (longitudeDeg - image.westDeg) / image.stepDeg;
  const turn = 360 / image.stepDeg;
  x -= turn * Math.floor(x / turn);
  const [i, j] = [Math.floor(x), Math.floor(y)];
  if (!(i >= 0 && j >= 0 && i + 1 < image.columns && j + 1 < image.rows)) return NaN;
  const [u, v] = [x - i, y - j];
  const at = (di: number, dj: number): number => image.kelvin[(j + dj) * image.columns + i + di]!;
  return (1 - v) * ((1 - u) * at(0, 0) + u * at(1, 0)) + v * ((1 - u) * at(0, 1) + u * at(1, 1));
}

/** Reads the file that composeInfrared writes. */
export function readInfrared(text: string): InfraredImage[] {
  const fail = (why: string): SyntaxError => new SyntaxError(`the infrared file ${why}`);
  let file: { format?: unknown; images?: unknown };
  try {
    file = JSON.parse(text);
  } catch {
    throw fail('is not JSON');
  }
  if (file?.format !== 'infrared temperature' || !Array.isArray(file.images)) throw fail('has no images');
  return file.images.map((m): InfraredImage => {
    const time = Date.parse(m.time);
    const numbers = [m.southDeg, m.westDeg, m.stepDeg, m.columns, m.rows, time];
    if (!numbers.every(Number.isFinite) || !(m.stepDeg > 0) || typeof m.kelvin !== 'string') throw fail('has an image without a time or place');
    const kelvin = Float64Array.from(m.kelvin.split(' '), (cell: string) => (cell === '-' ? NaN : Number(cell)));
    if (kelvin.length !== m.columns * m.rows) throw fail(`has an image of ${kelvin.length} values, not ${m.columns} by ${m.rows}`);
    if (kelvin.some((v) => v < 150 || v > 350)) throw fail('has a temperature outside 150 to 350 kelvins');
    return { time, southDeg: m.southDeg, westDeg: m.westDeg, stepDeg: m.stepDeg, columns: m.columns, rows: m.rows, kelvin };
  }).sort((a, b) => a.time - b.time);
}

export function composeInfrared(images: readonly InfraredImage[], source: string): string {
  return JSON.stringify({
    format: 'infrared temperature',
    source,
    images: images.map((m) => ({
      ...m,
      time: new Date(m.time).toISOString(),
      kelvin: Array.from(m.kelvin, (v) => (Number.isNaN(v) ? '-' : String(Math.round(v * 10) / 10))).join(' '),
    })),
  });
}

const GRID = { south: -70, west: -180, step: 0.07, rows: 2000, columns: 5143, everyHours: 3 };

/** The address of the part of an archive image around a place, at the nearest time that has one. */
export function infraredRequest(time: number, center: Position, reachDeg = 8, stride = 2): { url: string; time: number } {
  const every = GRID.everyHours * MS_PER_HOUR;
  const at = Math.round(time / every) * every;
  const d = new Date(at).toISOString();
  const range = (middle: number, first: number, count: number): string => {
    const from = Math.max(0, Math.round((middle - reachDeg - first) / GRID.step));
    const to = Math.min(count - 1, Math.round((middle + reachDeg - first) / GRID.step));
    return `%5B${from}:${stride}:${to}%5D`;
  };
  const lat = range(center.latitudeDeg, GRID.south, GRID.rows);
  const lon = range(normalizeLongitude(center.longitudeDeg), GRID.west, GRID.columns);
  const name = `GRIDSAT-B1.${d.slice(0, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}.${d.slice(11, 13)}.v02r01.nc`;
  return {
    url: `https://www.ncei.noaa.gov/thredds/dodsC/cdr/gridsat/${d.slice(0, 4)}/${name}.ascii?irwin_cdr%5B0:1:0%5D${lat}${lon}`,
    time: at,
  };
}

/** Reads the text that the archive answers with. Its values are hundredths of a kelvin above 200. */
export function readInfraredReply(text: string): InfraredImage {
  const fail = (): SyntaxError => new SyntaxError('the archive did not answer with an infrared image');
  const size = /irwin_cdr\.irwin_cdr\[1\]\[(\d+)\]\[(\d+)\]/.exec(text);
  const numbers = (pattern: RegExp): number[] => (pattern.exec(text)?.[1] ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
  if (!size) throw fail();
  const [rows, columns] = [Number(size[1]), Number(size[2])];
  const values = [...text.matchAll(/^\[0\]\[\d+\],(.*)$/gm)].flatMap((m) => m[1]!.split(',').map(Number));
  const days = numbers(/irwin_cdr\.time\[1\]\s+([\d.]+)/)[0];
  const lat = numbers(/irwin_cdr\.lat\[\d+\]\s+([-\d.,\s]+)/);
  const lon = numbers(/irwin_cdr\.lon\[\d+\]\s+([-\d.,\s]+)/);
  if (values.length !== rows * columns || lat.length !== rows || lon.length !== columns || days === undefined || rows < 2) throw fail();
  return {
    // Hours since 1970.
    time: days * MS_PER_HOUR,
    southDeg: lat[0]!,
    westDeg: lon[0]!,
    stepDeg: (lat.at(-1)! - lat[0]!) / (rows - 1),
    columns,
    rows,
    // Values far below zero stand for "none".
    kelvin: Float64Array.from(values, (v) => (v < -4000 ? NaN : 200 + v / 100)),
  };
}
