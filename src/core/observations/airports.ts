/**
 * Reads airport weather reports (METAR) as the Iowa Environmental Mesonet archives them: a table with
 * the decoded values of each report, downloaded with "Latitude & Longitude" included.
 *
 * https://mesonet.agron.iastate.edu/request/download.phtml
 */
import { parseDateTime } from '../custom/read.ts';
import { parseCsv } from '../custom/csv.ts';
import { checkLatitude, knotsToMps, normalizeLongitude } from '../units.ts';
import { PLAUSIBLE, type LeftOut, type Observations, type Reading } from './read.ts';

const NEEDED = ['station', 'valid', 'lon', 'lat', 'drct', 'sknt', 'mslp'] as const;

/** Airport instruments stand 10 m above the ground. */
const HEIGHT_M = 10;
/** Reports give a 2-minute average. */
const AVERAGING_MINUTES = 2;

export function readAirportReports(text: string): Observations {
  // Lines that begin with # describe the download.
  const lines = parseCsv(text)
    .map((l, i) => ({ cells: l.cells.map((c) => c.trim()), line: i + 1 }))
    .filter((l) => l.cells.some((c) => c !== '') && !l.cells[0]!.startsWith('#'));
  const header = lines.shift();
  if (!header) throw new SyntaxError('the file of airport reports is empty');
  const at = (name: string): number => header.cells.indexOf(name);
  const missing = NEEDED.filter((name) => at(name) < 0);
  if (missing.length > 0) {
    throw new SyntaxError(
      `the file of airport reports has no column ${missing.join(', ')}. Download it with latitude and longitude, and with ` +
        'wind direction, wind speed in knots and sea level pressure',
    );
  }
  const readings: Reading[] = [];
  const leftOut: LeftOut[] = [];
  const seen = new Set<string>();
  for (const { cells, line } of lines) {
    const fail = (why: string): SyntaxError => new SyntaxError(`line ${line} of the airport reports: ${why}`);
    if (cells.length !== header.cells.length) throw fail(`${cells.length} cells, and the header has ${header.cells.length}`);
    const number = (name: string): number | null => {
      const value = at(name) < 0 ? '' : cells[at(name)]!;
      if (value === 'M' || value === '' || value === 'null') return null;
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) throw fail(`"${value}" in ${name} is not a number`);
      return parsed;
    };
    const station = cells[at('station')]!;
    const time = parseDateTime(cells[at('valid')]!);
    const [latitude, longitude] = [number('lat'), number('lon')];
    if (station === '') throw fail('no station');
    if (time === null) throw fail(`unreadable time "${cells[at('valid')]}"`);
    if (latitude === null || longitude === null) throw fail('no position');
    // A routine and a special report can share a minute. The first is kept.
    if (seen.has(`${station} ${time}`)) continue;
    seen.add(`${station} ${time}`);
    const drop = (what: LeftOut['what'], reason: string): null => {
      leftOut.push({ station, time, line, what, reason });
      return null;
    };
    const [low, high] = PLAUSIBLE.pressureHpa;
    let pressureHpa = number('mslp');
    if (pressureHpa !== null && !(pressureHpa >= low && pressureHpa <= high)) pressureHpa = drop('pressure', 'not a plausible pressure');
    const [fromDeg, knots, gust] = [number('drct'), number('sknt'), number('gust')];
    let wind: Reading['wind'] = null;
    if (knots !== null && fromDeg !== null) {
      if (fromDeg < 0 || fromDeg > 360 || knots < 0 || knotsToMps(knots) > PLAUSIBLE.speedMps[1]) drop('wind', 'not a plausible wind');
      else wind = { fromDeg, speedMps: knotsToMps(knots) };
    } else if (knots !== null) drop('wind', 'the direction varies or is missing');
    let place;
    try {
      place = { latitudeDeg: checkLatitude(latitude), longitudeDeg: normalizeLongitude(longitude) };
    } catch (error) {
      throw fail((error as Error).message);
    }
    readings.push({
      station, time, line, ...place, pressureHpa, wind,
      gustMps: gust === null ? null : knotsToMps(gust),
      heightM: HEIGHT_M,
      averagingMinutes: AVERAGING_MINUTES,
      windHighest: false,
      onLand: true,
    });
  }
  if (readings.length === 0) throw new SyntaxError('the file of airport reports has no rows below its header');
  readings.sort((a, b) => (a.station < b.station ? -1 : a.station > b.station ? 1 : a.time - b.time));
  return { readings, leftOut, unusedColumns: [] };
}

/** One set of readings from several files. */
export function joinObservations(parts: readonly Observations[]): Observations {
  const names = parts.map((p) => new Set(p.readings.map((r) => r.station)));
  const twice = [...(names[0] ?? [])].find((n) => names.slice(1).some((other) => other.has(n)));
  if (twice !== undefined) throw new SyntaxError(`station ${twice} is in two files`);
  return {
    readings: parts.flatMap((p) => p.readings),
    leftOut: parts.flatMap((p) => p.leftOut),
    unusedColumns: parts.flatMap((p) => p.unusedColumns),
  };
}
