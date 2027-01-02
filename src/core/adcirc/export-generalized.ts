/**
 * Writes the track file of ADCIRC's Generalized Asymmetric Holland Model (meteorological option NWS 20),
 * already as its preprocessor aswip would leave it.
 */
import type { Rounding } from '../best-track/write.ts';
import { allValues, listChanges, RADIUS_QUANTITIES, selectFixes, type Track, type Values } from '../track.ts';
import { metresToNauticalMiles, mpsToKnots, MS_PER_HOUR } from '../units.ts';
import { LIMITS } from '../validate.ts';
import { checkColdStart, chooseFixes, composeRows, ForcingError, show, type Notice, type NoticeKind, type RunPeriod } from './forcing.ts';
import { composeGeneralized, readGeneralizedForcing, readTrackRows, withHours, type TrackRow } from './generalized-file.ts';
import { solveGeneralized, type GeneralizedFix, type SolvedFix } from './generalized.ts';

export interface GeneralizedForcing {
  /** The content of fort.22, ready for the model. */
  readonly text: string;
  /** The same track as input for aswip, to run another version of it. */
  readonly trackText: string;
  /** What the model will read from fort.22. */
  readonly fixes: readonly SolvedFix[];
  readonly start: number;
  readonly end: number;
  /** For fort.15: run start, storm number, boundary layer factor, and a switch for the Coriolis force. */
  readonly windLine: string;
  /** For fort.15: RNDAY. */
  readonly runDays: number;
  readonly notices: readonly Notice[];
  readonly roundings: readonly Rounding[];
}

/** Above this, a storm's pressure falls unusually sharply. The symmetric vortex is limited to it. */
const SHARP = 2.5;

export function exportGeneralizedForcing(track: Track, period: RunPeriod = {}): GeneralizedForcing {
  const minutes = track.windAveragingMinutes;
  if (minutes !== null && minutes !== 1) {
    throw new ForcingError(
      'averaging',
      `ADCIRC's generalized vortex takes winds and wind radii as 1-minute averages, and these are ${minutes}-minute averages`,
    );
  }
  const { start, end, chosen, notices: found } = chooseFixes(track, period, 'generalized');
  const coldStart = period.coldStart ?? start;
  checkColdStart(period.coldStart, start);
  const part = selectFixes(track, chosen);
  const values = allValues(part);
  const hours = part.fixes.map((fix) => (fix.time - coldStart) / MS_PER_HOUR);
  if (hours.at(-1)! > 999) throw new ForcingError('period', 'the file has room for 999 hours from the start of the run');
  values.forEach((v, i) => {
    if (i > 0 && Math.abs(v.longitudeDeg! - values[i - 1]!.longitudeDeg!) > 180) {
      throw new ForcingError('date-line', `the track crosses the date line before ${show(part.fixes[i]!.time)}, which ADCIRC cannot follow`);
    }
  });

  const composed = composeRows(track, part, chosen);
  const trackText = rowsWithHours(composed.text, part.fixes.map((f) => f.time), hours);
  const rows = readRows(trackText, hours, values, part);
  const given = rows.map((group): GeneralizedFix => {
    const first = group[0]!;
    return {
      time: coldStart + first.hours * MS_PER_HOUR,
      latitudeDeg: first.latitudeTenths / 10,
      longitudeDeg: first.longitudeTenths / 10,
      maxWindMps: (first.windKt * 1852) / 3600,
      centralPressureHpa: first.pressureHpa,
      maxWindRadiusM: first.maxWindRadiusNm * 1852 || NaN,
      radiiM: [34, 50, 64].flatMap((t) => (group.find((r) => r.thresholdKt === t)?.radiiNm ?? [0, 0, 0, 0]).map((r) => r * 1852)),
    };
  });
  const solved = solveGeneralized(given);
  solved.forEach((s) => {
    const numbers = s.rows.flatMap((r) => [...r.maxWindRadiusNm, ...r.shape, ...r.vortexWindKt]);
    if (numbers.length > 0 && numbers.every((n) => Number.isFinite(n) && n >= 0 && n < 1000) && s.rows.every((r) => r.vortexWindKt.every((w) => w > 0))) return;
    throw new ForcingError('profile', `${show(s.fix.time)}: no vortex fits this wind, pressure and motion. ADCIRC would continue with wrong winds`);
  });
  const finished = composeGeneralized(rows, solved);
  const fixes = readBack(finished, coldStart, solved);
  const text = (coldStart < start ? calmRows(finished, coldStart, start) : '') + finished;

  const notices: Notice[] = [...found];
  const note = (kind: NoticeKind, message: string): number => notices.push({ kind, message });
  if (minutes === null) {
    note('averaging-unknown', 'the averaging period of the winds is unknown. ADCIRC will take them as 1-minute averages');
  }
  const bare = solved.filter((s) => s.fix.radiiM.every((r) => r === 0));
  if (bare.length > 0) {
    note('no-radii', `no wind radii at ${times(bare)}. ADCIRC uses the radius of maximum winds there, the same in every direction`);
  }
  const partly = solved.filter((s) => s.rows[0]!.thresholdKt > 0 && s.rows[0]!.radiiNm.some((r) => r === 0) && !bare.includes(s));
  if (partly.length > 0) {
    note('filled-quadrants', `a quadrant has no wind radius at ${times(partly)}. ADCIRC fills it with half the average of others`);
  }
  const sharp = solved.filter((s) => s.rows.some((r) => r.shape.some((b, q) => r.used[q] === 1 && b > SHARP)));
  if (sharp.length > 0) {
    const most = Math.max(...sharp.flatMap((s) => s.rows.flatMap((r) => r.shape)));
    note(
      'sharp-profile',
      `the exponent B of the pressure profile goes above ${SHARP}, up to ${most.toFixed(1)}, at ${times(sharp)}. ADCIRC ` +
        'limits it for the symmetric vortex but not here. The wind may be too strong for the pressure',
    );
  }
  const southern = solved.filter((s) => s.fix.latitudeDeg < 0);
  if (southern.length > 0) {
    note(
      'southern-hemisphere',
      "ADCIRC's preprocessor adds the storm's motion as if winds turned counterclockwise, also south of the equator. This " +
        'file agrees with it. Wind radii on the two sides of the track are therefore fitted less well',
    );
  }
  const idle = listChanges(part).filter(
    ({ quantity: q, fixIndex: i }) =>
      q === 'outerPressureHpa' || q === 'outerRadiusM' || q === 'gustMps' || (q === 'maxWindRadiusM' && !bare.includes(solved[i]!)),
  );
  for (const time of new Set(idle.map((c) => c.time))) {
    note(
      'edit-without-effect',
      `edits at ${show(time)} to outer pressure, outer radius, gusts or the radius of maximum winds have no effect: ADCIRC ` +
        `takes ${LIMITS.symmetricBackgroundHpa} hPa as background, and finds the radius of maximum winds from the wind radii`,
    );
  }

  const d = new Date(coldStart).toISOString();
  return {
    text,
    trackText,
    fixes,
    start,
    end,
    windLine: `${d.slice(0, 4)} ${d.slice(5, 7)} ${d.slice(8, 10)} ${d.slice(11, 13)} 1 0.9 1`,
    runDays: (end - coldStart) / (24 * MS_PER_HOUR),
    notices,
    roundings: composed.roundings,
  };
}

/**
 * Rows for calm air until the first fix. ADCIRC calls for calm air with the word CALM, but its generalized
 * vortex fails if that is in force when it is first called: NWS20GET then reads the whole file again at the
 * next time step. So the storm stands still for an hour first. That hour needs a ramp that is zero.
 */
function calmRows(finished: string, coldStart: number, start: number): string {
  const row = finished.slice(0, finished.indexOf('\n') + 1);
  const hours = (start - coldStart) / MS_PER_HOUR;
  return ['BEST', 'BEST', 'CALM']
    .slice(0, Math.min(3, hours))
    .map((technique, k) => {
      const d = new Date(coldStart + k * MS_PER_HOUR).toISOString();
      // Counts from 997 differ from those of the fixes, which begin at 1.
      return (
        `${row.slice(0, 8)}${d.slice(0, 4)}${d.slice(5, 7)}${d.slice(8, 10)}${d.slice(11, 13)}${row.slice(18, 24)}${technique},${String(k).padStart(4)},` +
        `${row.slice(34, 161)} ${997 + k},    1${row.slice(171)}`
      );
    })
    .join('');
}

function times(list: readonly SolvedFix[]): string {
  const some = list.slice(0, 2).map((s) => show(s.fix.time)).join(', ');
  return list.length > 2 ? `${list.length} fixes (${some}, ...)` : some;
}

/** Sets the hour of each row, and leaves out rows for 50 and 64 knots without any radius. */
function rowsWithHours(text: string, at: readonly number[], hours: readonly number[]): string {
  const kept = text.split('\n').flatMap((row) => {
    if (row === '') return [];
    const time = Date.parse(`${row.slice(8, 12)}-${row.slice(12, 14)}-${row.slice(14, 16)}T${row.slice(16, 18)}:00Z`);
    const k = at.indexOf(time);
    if (k < 0) throw new ForcingError('columns', `the rows do not fit ADCIRC's columns. There is no date in "${row.slice(0, 40)}"`);
    const empty = [73, 79, 85, 91].every((c) => Number(row.slice(c, c + 4)) === 0);
    return empty && Number(row.slice(63, 66)) > 34 ? [] : [withHours(row, hours[k]!)];
  });
  return `${kept.join('\n')}\n`;
}

/** Reads the rows as the preprocessor does, and checks them against what was meant. */
function readRows(text: string, hours: readonly number[], values: readonly Values[], part: Track): TrackRow[][] {
  const refuse = (what: string): ForcingError => new ForcingError('columns', `the rows do not fit ADCIRC's columns. ${what}`);
  let rows: TrackRow[];
  try {
    rows = readTrackRows(text);
  } catch (error) {
    if (error instanceof SyntaxError) throw refuse(`In the new file, ${error.message}`);
    throw error;
  }
  const groups = [...Map.groupBy(rows, (r) => r.hours).values()];
  if (groups.length !== hours.length) throw refuse('A fix is missing or extra');
  const miles = (v: number | null): number => (v === null ? 0 : Math.round(metresToNauticalMiles(v)));
  groups.forEach((group, k) => {
    const v = values[k]!;
    const lost = (what: string): ForcingError =>
      new ForcingError('rounding', `${show(part.fixes[k]!.time)}: ${what}, in the whole units that fort.22 holds`);
    const wind = Math.round(mpsToKnots(v.maxWindMps!));
    const pressure = Math.round(v.centralPressureHpa!);
    if (wind === 0) throw lost('the maximum wind rounds to 0 knots');
    if (pressure >= LIMITS.symmetricBackgroundHpa) throw lost(`the central pressure rounds to ${pressure} hPa, which is not below the background`);
    const radii = RADIUS_QUANTITIES.map((q) => miles(v[q]));
    if (RADIUS_QUANTITIES.some((q, i) => v[q] && radii[i] === 0)) throw lost('a wind radius rounds to 0 nautical miles');
    const bare = radii.every((r) => r === 0);
    if (bare && miles(v.maxWindRadiusM) === 0) throw lost('the radius of maximum winds rounds to 0 nautical miles');
    const thresholds = [34, 50, 64].filter((_, t) => radii.slice(4 * t, 4 * t + 4).some((r) => r > 0));
    const expected = bare ? [group[0]!.thresholdKt] : thresholds;
    group.forEach((r, n) => {
      const t = [34, 50, 64].indexOf(r.thresholdKt);
      const same =
        group.length === expected.length &&
        r.thresholdKt === expected[n] &&
        r.hours === hours[k] &&
        r.latitudeTenths === Math.sign(v.latitudeDeg!) * Math.round(Math.abs(v.latitudeDeg!) * 10) + 0 &&
        r.longitudeTenths === Math.sign(v.longitudeDeg!) * Math.round(Math.abs(v.longitudeDeg!) * 10) + 0 &&
        r.windKt === wind &&
        r.pressureHpa === pressure &&
        r.maxWindRadiusNm === miles(v.maxWindRadiusM) &&
        (bare || r.radiiNm.every((x, q) => x === radii[4 * t + q]));
      if (!same) throw refuse(`Line ${r.line} of the new file would not be read as it was meant`);
    });
  });
  return groups;
}

/** Reads the finished file as the model does, and checks it against what was meant. */
function readBack(text: string, start: number, solved: readonly SolvedFix[]): SolvedFix[] {
  let read: SolvedFix[];
  try {
    read = readGeneralizedForcing(text, start);
  } catch (error) {
    if (error instanceof SyntaxError) throw new ForcingError('columns', `in the finished file, ${error.message}`);
    throw error;
  }
  const flat = (list: readonly SolvedFix[]): string =>
    JSON.stringify(
      list.map((s) => [
        s.fix.time, Math.round(s.fix.latitudeDeg * 10), Math.round(s.fix.longitudeDeg * 10), Math.round(mpsToKnots(s.fix.maxWindMps)),
        s.fix.centralPressureHpa, s.fix.radiiM, s.backgroundHpa, s.motionKt, s.motionTowardDeg, s.shape,
        s.rows.map((r) => [r.radiiNm, r.used, r.maxWindRadiusNm, r.shape, r.vortexWindKt]),
      ]),
    );
  if (flat(read) !== flat(solved)) throw new ForcingError('columns', "the finished file would not be read as it was meant");
  return read;
}
