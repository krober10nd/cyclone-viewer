/**
 * Writes the track file of ADCIRC's symmetric vortex (meteorological option NWS 8).
 *
 * Statements about ADCIRC come from its source at commit 452678a. See the design of the OpenSpec
 * change export-symmetric-forcing.
 */
import type { Rounding } from '../best-track/write.ts';
import { allValues, listChanges, selectFixes, type Track, type Values } from '../track.ts';
import { metresToNauticalMiles, mpsToKnots, MS_PER_HOUR } from '../units.ts';
import { LIMITS } from '../validate.ts';
import { chooseFixes, composeRows, ForcingError, show, yearOf, type Notice, type NoticeKind, type RunPeriod } from './forcing.ts';
import { readSymmetricForcing, type AdcircFix } from './read-symmetric.ts';

export interface SymmetricOptions extends RunPeriod {
  /** Ratio of the wind at 10 m to the wind above the boundary layer: BLAdj in ADCIRC. */
  readonly boundaryLayerFactor?: number;
}

export interface SymmetricForcing {
  /** The content of fort.22. */
  readonly text: string;
  /** What ADCIRC will read from it. */
  readonly fixes: readonly AdcircFix[];
  readonly start: number;
  readonly end: number;
  /** For fort.15: year, month, day and hour of the run start, storm number, boundary layer factor. */
  readonly windLine: string;
  /** For fort.15: RNDAY. */
  readonly runDays: number;
  /** For the end of fort.15, if the winds are not 1-minute averages. */
  readonly controlLine: string | null;
  readonly notices: readonly Notice[];
  readonly roundings: readonly Rounding[];
}

export function exportSymmetricForcing(track: Track, options: SymmetricOptions = {}): SymmetricForcing {
  const factor = options.boundaryLayerFactor ?? 0.9;
  if (!(factor > 0 && factor <= 1)) {
    throw new ForcingError('period', `the boundary layer factor must be above 0 and at most 1, not ${factor}`);
  }
  const minutes = track.windAveragingMinutes;
  if (minutes !== null && minutes !== 1 && minutes !== 10) {
    throw new ForcingError('averaging', `ADCIRC takes 1- or 10-minute winds, and these are ${minutes}-minute averages`);
  }

  const { start, end, chosen, findings, notices: found } = chooseFixes(track, options, 'symmetric');
  const timeOf = (i: number): number => track.fixes[i]!.time;
  if (chosen.some((i) => yearOf(timeOf(i)) !== yearOf(start))) {
    throw new ForcingError(
      'new-year',
      'the run crosses New Year. ADCIRC counts the time of each row from the start of its own year, so it ' +
        'would place the January fixes before the December ones',
    );
  }

  const part = selectFixes(track, chosen);
  const expected = part.fixes.map((fix, i) => rounded(fix.time, allValues(part)[i]!));
  const { text, roundings } = composeRows(track, part, chosen);
  const fixes = readBack(text, expected);

  const notices: Notice[] = [...found];
  const note = (kind: NoticeKind, message: string): number => notices.push({ kind, message });
  if (minutes === null) {
    note('averaging-unknown', 'the averaging period of the winds is unknown. ADCIRC will take them as 1-minute averages');
  }
  const unused = listChanges(part).filter(
    ({ quantity: q }) => q.startsWith('windRadius') || q === 'outerPressureHpa' || q === 'outerRadiusM' || q === 'gustMps',
  );
  for (const time of new Set(unused.map((c) => c.time))) {
    note(
      'edit-without-effect',
      `edits at ${show(time)} to wind radii, outer pressure, outer radius or gusts have no effect on the symmetric vortex`,
    );
  }
  for (const f of findings) {
    if (f.check === 'radii-order' && chosen.includes(f.fixIndex)) {
      note('radii-fault', `${show(f.time)}: ${f.reason}. The symmetric vortex does not use wind radii`);
    }
  }

  const d = new Date(start).toISOString();
  return {
    text,
    fixes,
    start,
    end,
    windLine: `${d.slice(0, 4)} ${d.slice(5, 7)} ${d.slice(8, 10)} ${d.slice(11, 13)} 1 ${factor}`,
    runDays: (end - start) / (24 * MS_PER_HOUR),
    controlLine: minutes === 10 ? '&nws08Control windspeed_averaging_minute=10 /' : null,
    notices,
    roundings,
  };
}

type Expected = Omit<AdcircFix, 'line'>;

/** What the file should hold for a fix. Refuses a value that rounding would make useless. */
function rounded(time: number, values: Values): Expected {
  const fix = {
    time,
    latitudeTenths: Math.sign(values.latitudeDeg!) * Math.round(Math.abs(values.latitudeDeg!) * 10),
    longitudeTenths: Math.sign(values.longitudeDeg!) * Math.round(Math.abs(values.longitudeDeg!) * 10),
    windKt: Math.round(mpsToKnots(values.maxWindMps!)),
    pressureHpa: Math.round(values.centralPressureHpa!),
    maxWindRadiusNm: Math.round(metresToNauticalMiles(values.maxWindRadiusM!)),
  };
  const lost = (what: string): ForcingError =>
    new ForcingError('rounding', `${show(time)}: ${what}, in the whole units that fort.22 holds`);
  if (fix.windKt === 0) throw lost('the maximum wind rounds to 0 knots');
  if (fix.maxWindRadiusNm === 0) throw lost('the radius of maximum winds rounds to 0 nautical miles');
  if (fix.pressureHpa >= LIMITS.symmetricBackgroundHpa) {
    throw lost(`the central pressure rounds to ${fix.pressureHpa} hPa, which is not below the background`);
  }
  return fix;
}

/** Checks the finished text against what was meant. */
function readBack(text: string, expected: readonly Expected[]): AdcircFix[] {
  let fixes: AdcircFix[];
  try {
    fixes = readSymmetricForcing(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new ForcingError('columns', `the rows do not fit ADCIRC's columns. In the new file, ${error.message}`);
  }
  for (let i = 0; i < Math.max(fixes.length, expected.length); i++) {
    const got = fixes[i];
    const want = expected[i];
    const wrong =
      got && want && (Object.keys(want) as (keyof Expected)[]).find((key) => got[key] + 0 !== want[key] + 0);
    if (!got || !want || wrong) {
      const where = got ? `line ${got.line}` : 'the end';
      const what = wrong ? `${wrong} would be read as ${got![wrong]}, not ${want![wrong]}` : 'a fix is missing or extra';
      throw new ForcingError('columns', `the rows do not fit ADCIRC's columns. At ${where} of the new file, ${what}`);
    }
  }
  return fixes;
}
