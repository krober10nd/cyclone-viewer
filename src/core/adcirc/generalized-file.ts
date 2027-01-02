/**
 * The two files of ADCIRC's Generalized Asymmetric Holland Model, by character position.
 *
 * Written from the format statements of wind/aswip.F (labels 22 and 27) and of NWS20GET in
 * src/wind.F (label 27), at commit 452678a. The writer and the reader of the finished file follow
 * different statements, so that each can catch a mistake in the other.
 */
import { THRESHOLDS_KT } from '../track.ts';
import type { GeneralizedFix, SolvedFix, SolvedRow } from './generalized.ts';

type Numbers = readonly number[];
type Column = readonly [first: number, last: number];

/** A row of the track, as the preprocessor reads it. */
export interface TrackRow {
  readonly line: number;
  readonly stormNumber: number;
  readonly date: string;
  readonly technique: string;
  readonly hours: number;
  readonly latitudeTenths: number;
  readonly longitudeTenths: number;
  readonly windKt: number;
  readonly pressureHpa: number;
  readonly thresholdKt: number;
  readonly radiiNm: Numbers;
  readonly maxWindRadiusNm: number;
  readonly name: string;
}

/** Reads characters first to last, counted from 1, and fails on anything that is not as expected. */
function reader(content: string, line: number) {
  const cell = ([first, last]: Column): string => content.padEnd(last).slice(first - 1, last);
  const fail = (what: string): never => {
    throw new SyntaxError(`line ${line}: ${what} is not where ADCIRC reads it`);
  };
  const number = (column: Column, what: string, decimals = false): number => {
    const value = cell(column).trim();
    return (decimals ? /^-?\d+\.\d+$/ : /^-?\d*$/).test(value) ? Number(value) : fail(what);
  };
  const signed = (column: Column, what: string, positive: string, negative: string): number => {
    const letter = cell([column[1] + 1, column[1] + 1]);
    if (letter !== positive && letter !== negative) fail(what);
    return number(column, what) * (letter === negative ? -1 : 1) + 0;
  };
  return { cell, fail, number, signed };
}

const every = (first: number, step: number, width: number, count: number): Column[] =>
  Array.from({ length: count }, (_, k) => [first + k * step, first + k * step + width - 1] as const);

function linesOf(text: string): string[] {
  const lines = text.split(/\r\n|\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** Reads the input of the preprocessor. */
export function readTrackRows(text: string): TrackRow[] {
  return linesOf(text).map((content, i) => {
    const { cell, fail, number, signed } = reader(content, i + 1);
    const date = cell([9, 18]);
    if (!/^\d{10}$/.test(date)) fail('the date');
    if (cell([25, 28]) !== 'BEST') fail('the technique BEST');
    return {
      line: i + 1,
      stormNumber: number([4, 6], 'the storm number'),
      date,
      technique: cell([25, 28]),
      hours: number([30, 33], 'the hour of the run'),
      latitudeTenths: signed([36, 38], 'latitude', 'N', 'S'),
      longitudeTenths: signed([41, 45], 'longitude', 'E', 'W'),
      windKt: number([49, 51], 'the maximum wind'),
      pressureHpa: number([54, 57], 'the central pressure'),
      thresholdKt: number([64, 66], 'the wind threshold'),
      radiiNm: every(74, 6, 4, 4).map((c) => number(c, 'a wind radius')),
      maxWindRadiusNm: number([110, 112], 'the radius of maximum winds'),
      name: cell([150, 159]),
    };
  });
}

/** Puts the hour of the run where a best track has its forecast hour. */
export const withHours = (row: string, hours: number): string => row.slice(0, 29) + String(hours).padStart(4) + row.slice(33);

/** Writes what the preprocessor would write. */
export function composeGeneralized(rows: readonly (readonly TrackRow[])[], solved: readonly SolvedFix[]): string {
  const i = (value: number, width: number, zeros = 0): string => {
    const text = String(value).padStart(zeros, '0').padStart(width);
    if (text.length > width) throw new RangeError(`${value} does not fit in ${width} characters`);
    return text;
  };
  const f = (value: number, width: number, digits: number): string => {
    const text = value.toFixed(digits).padStart(width);
    if (text.length > width) throw new RangeError(`${text} does not fit in ${width} characters`);
    return text;
  };
  return solved
    .flatMap((fix, k) =>
      fix.rows.map((s, n) => {
        const t = rows[k]![n]!;
        const letter = (value: number, positive: string, negative: string): string => (value < 0 ? negative : positive);
        return [
          `AL, ${i(t.stormNumber, 2, 2)},${t.date.slice(0, 4).padStart(5)}${t.date.slice(4)},   , ${t.technique},`,
          `${i(t.hours, 4)},${i(Math.abs(t.latitudeTenths), 4)}${letter(t.latitudeTenths, 'N', 'S')},`,
          `${i(Math.abs(t.longitudeTenths), 5)}${letter(t.longitudeTenths, 'E', 'W')},`,
          `${i(t.windKt, 4)},${i(t.pressureHpa, 5)},   ,${i(t.thresholdKt, 4)}, NEQ,`,
          ...t.radiiNm.map((r) => `${i(r, 5)},`),
          `${i(fix.backgroundHpa, 5)},     ,${i(t.maxWindRadiusNm, 4)}, ${'    ,'.repeat(5)}`,
          `${i(fix.motionTowardDeg, 3)}, ${i(fix.motionKt, 3)},${t.name.padEnd(10)}  ,${i(k + 1, 4)},${i(fix.rows.length, 5)}, `,
          ...s.used.map((u) => `${i(u, 1)}, `),
          '  ',
          ...s.maxWindRadiusNm.map((r) => `${f(r, 6, 1)}, `),
          ' ',
          ...[fix.shape, ...s.shape, ...s.vortexWindKt].map((v, c) => f(v, 8, 4) + (c < 8 ? ', ' : '')),
          '\n',
        ].join('');
      }),
    )
    .join('');
}

/** What the model holds after reading the finished file. Times are counted from the start of the run. */
export function readGeneralizedForcing(text: string, start = 0): SolvedFix[] {
  const fixes: SolvedFix[] = [];
  let cycle = -1;
  linesOf(text).forEach((content, n) => {
    const { number, signed } = reader(content, n + 1);
    const list = (columns: readonly Column[], what: string, decimals = false): [number, number, number, number] =>
      columns.map((c) => number(c, what, decimals)) as [number, number, number, number];
    const thresholdKt = number([64, 66], 'the wind threshold');
    const radiiNm = list(every(74, 6, 4, 4), 'a wind radius');
    const row: SolvedRow = {
      thresholdKt,
      radiiNm,
      used: list(every(174, 3, 1, 4), 'a switch'),
      maxWindRadiusNm: list(every(188, 8, 6, 4), 'a radius of maximum winds', true),
      shape: list(every(231, 10, 8, 4), 'a shape', true),
      vortexWindKt: list(every(271, 10, 8, 4), 'a vortex wind', true),
    };
    const t = THRESHOLDS_KT.indexOf(thresholdKt as (typeof THRESHOLDS_KT)[number]);
    const own = (radii: Numbers): number[] => radii.map((r, k) => (t >= 0 && k >> 2 === t ? radiiNm[k % 4]! * 1852 : r));
    const now = number([162, 165], 'the count of fixes');
    const last = fixes.at(-1);
    if (now === cycle && last) {
      fixes[fixes.length - 1] = { ...last, fix: { ...last.fix, radiiM: own(last.fix.radiiM) }, rows: [...last.rows, row] };
      return;
    }
    cycle = now;
    const fix: GeneralizedFix = {
      time: start + number([31, 33], 'the hour of the run') * 3_600_000,
      latitudeDeg: signed([36, 38], 'latitude', 'N', 'S') * 0.1,
      longitudeDeg: signed([42, 45], 'longitude', 'E', 'W') * 0.1,
      maxWindMps: (number([49, 51], 'the maximum wind') * 1852) / 3600,
      centralPressureHpa: number([54, 57], 'the central pressure'),
      maxWindRadiusM: number([110, 112], 'the radius of maximum winds') * 1852 || NaN,
      radiiM: own(Array<number>(12).fill(0)),
    };
    fixes.push({
      time: fix.time,
      fix,
      backgroundHpa: number([98, 101], 'the background pressure'),
      motionTowardDeg: number([140, 142], 'the direction of motion'),
      motionKt: number([145, 147], 'the speed of motion'),
      shape: number([221, 228], 'the shape of the storm', true),
      rows: [row],
    });
  });
  return fixes;
}
