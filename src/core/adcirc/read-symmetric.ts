/**
 * Reads fort.22 as ADCIRC's symmetric vortex does: by character position, not by comma.
 *
 * Written from the format statement in readBestTrackData, src/nws08.F90, commit 452678a:
 *   8x,i4,i2,i2,i2,6x,a4,2x,i3,1x,i4,a1,2x,i4,a1,2x,i3,2x,i4,47x,i3,2x,i3
 * It shares no table with the writer, so that each can catch a mistake in the other.
 */

export interface AdcircFix {
  /** Line of the file, counted from 1. */
  readonly line: number;
  /** ADCIRC ignores minutes, so this is always a whole hour. */
  readonly time: number;
  readonly latitudeTenths: number;
  readonly longitudeTenths: number;
  readonly windKt: number;
  readonly pressureHpa: number;
  readonly maxWindRadiusNm: number;
}

/** Characters from first to last, counted from 1, as in Fortran. */
const COLUMNS = {
  year: [9, 12],
  month: [13, 14],
  day: [15, 16],
  hour: [17, 18],
  technique: [25, 28],
  latitude: [35, 38],
  northSouth: [39, 39],
  longitude: [42, 45],
  eastWest: [46, 46],
  wind: [49, 51],
  pressure: [54, 57],
  maxWindRadius: [110, 112],
} as const;

/** Throws on anything that would stop ADCIRC or give it a different meaning. Repeated hours are skipped. */
export function readSymmetricForcing(text: string): AdcircFix[] {
  const fixes: AdcircFix[] = [];
  const lines = text.split(/\r\n|\n/);
  if (lines.at(-1) === '') lines.pop();
  lines.forEach((content, i) => {
    const line = i + 1;
    const at = (name: keyof typeof COLUMNS): string => {
      const [first, last] = COLUMNS[name];
      return content.padEnd(last).slice(first - 1, last);
    };
    const fail = (what: string): never => {
      throw new SyntaxError(`line ${line}: ${what} is not where ADCIRC reads it`);
    };
    const number = (name: keyof typeof COLUMNS): number => {
      const value = at(name).trim();
      return /^-?\d*$/.test(value) ? Number(value) : fail(name);
    };
    if (at('technique') !== 'BEST') fail('the technique BEST');
    if (!/^\d{4}$/.test(at('year'))) fail('the date');
    const time = Date.UTC(number('year'), number('month') - 1, number('day'), number('hour'));
    const ns = at('northSouth');
    const ew = at('eastWest');
    if (!/[NS]/.test(ns)) fail('latitude');
    if (!/[EW]/.test(ew)) fail('longitude');
    if (fixes.at(-1)?.time === time) return;
    fixes.push({
      line,
      time,
      latitudeTenths: ns === 'S' ? -number('latitude') : number('latitude'),
      longitudeTenths: ew === 'W' ? -number('longitude') : number('longitude'),
      windKt: number('wind'),
      pressureHpa: number('pressure'),
      maxWindRadiusNm: number('maxWindRadius'),
    });
  });
  return fixes;
}
