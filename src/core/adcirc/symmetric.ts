/**
 * Writes the track file of ADCIRC's symmetric vortex (meteorological option NWS 8).
 *
 * Statements about ADCIRC come from its source at commit 452678a. See the design of the OpenSpec
 * change export-symmetric-forcing.
 */
import { writeBestTrack, composeBestTrack, type Rounding } from '../best-track/write.ts';
import type { BestTrackSource } from '../best-track/read.ts';
import { allValues, listChanges, selectFixes, type Track, type Values } from '../track.ts';
import { metresToNauticalMiles, mpsToKnots, MS_PER_HOUR } from '../units.ts';
import { LIMITS, validateTrack, type Finding } from '../validate.ts';
import { readSymmetricForcing, type AdcircFix } from './read-symmetric.ts';

export interface SymmetricOptions {
  /** Run period in milliseconds. The whole track if not given. */
  readonly start?: number;
  readonly end?: number;
  /** Ratio of the wind at 10 m to the wind above the boundary layer: BLAdj in ADCIRC. */
  readonly boundaryLayerFactor?: number;
}

export type NoticeKind =
  | 'between-hours'
  | 'ends-with-run'
  | 'averaging-unknown'
  | 'edit-without-effect'
  | 'radii-fault';

export interface Notice {
  readonly kind: NoticeKind;
  readonly message: string;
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

export type ForcingProblem =
  | 'period'
  | 'coverage'
  | 'unfit'
  | 'rounding'
  | 'new-year'
  | 'averaging'
  | 'columns';

export class ForcingError extends Error {
  readonly problem: ForcingProblem;
  readonly findings: readonly Finding[];
  /** The longest period that could be exported, if there is one. */
  readonly usable: { readonly start: number; readonly end: number } | null;
  constructor(
    problem: ForcingProblem,
    message: string,
    details: { findings?: readonly Finding[]; usable?: { start: number; end: number } | null } = {},
  ) {
    super(message);
    this.name = 'ForcingError';
    this.problem = problem;
    this.findings = details.findings ?? [];
    this.usable = details.usable ?? null;
  }
}

const show = (time: number): string => new Date(time).toISOString().slice(0, 16).replace('T', ' ');
const yearOf = (time: number): number => new Date(time).getUTCFullYear();

export function exportSymmetricForcing(track: Track, options: SymmetricOptions = {}): SymmetricForcing {
  const factor = options.boundaryLayerFactor ?? 0.9;
  if (!(factor > 0 && factor <= 1)) {
    throw new ForcingError('period', `the boundary layer factor must be above 0 and at most 1, not ${factor}`);
  }
  const minutes = track.windAveragingMinutes;
  if (minutes !== null && minutes !== 1 && minutes !== 10) {
    throw new ForcingError('averaging', `ADCIRC takes 1- or 10-minute winds, and these are ${minutes}-minute averages`);
  }

  const order = validateTrack(track, 'symmetric').findings.filter((f) => f.check === 'time-order');
  if (order.length > 0) throw unfit(order, null);

  const hourly = track.fixes.flatMap((fix, i) => (fix.time % MS_PER_HOUR === 0 ? [i] : []));
  if (hourly.length < 2) throw new ForcingError('coverage', 'the track needs two fixes on whole hours');
  const timeOf = (i: number): number => track.fixes[i]!.time;
  const start = options.start ?? timeOf(hourly[0]!);
  const end = options.end ?? timeOf(hourly.at(-1)!);
  checkPeriod(start, end, timeOf(hourly[0]!), timeOf(hourly.at(-1)!));

  // Errors by fix, leaving aside wind radii, which this vortex does not read.
  const findings = validateTrack(track, 'symmetric').findings;
  const errors = new Map<number, Finding[]>();
  for (const finding of findings) {
    if (finding.grade !== 'error' || finding.check === 'radii-order') continue;
    errors.set(finding.fixIndex, [...(errors.get(finding.fixIndex) ?? []), finding]);
  }

  const inside = hourly.filter((i) => timeOf(i) >= start && timeOf(i) <= end);
  const before = hourly.findLast((i) => timeOf(i) < start);
  const after = hourly.find((i) => timeOf(i) > end);
  const spare = (i: number): boolean => !errors.has(i) && yearOf(timeOf(i)) === yearOf(start);
  const startsOnFix = inside.length > 0 && timeOf(inside[0]!) === start;
  const endsOnFix = inside.length > 0 && timeOf(inside.at(-1)!) === end;
  const chosen = [
    ...(before !== undefined && (!startsOnFix || spare(before)) ? [before] : []),
    ...inside,
    ...(after !== undefined && (!endsOnFix || spare(after)) ? [after] : []),
  ];

  const faults = chosen.flatMap((i) => errors.get(i) ?? []);
  if (faults.length > 0) throw unfit(faults, longestUsable(hourly, errors, timeOf));
  if (chosen.some((i) => yearOf(timeOf(i)) !== yearOf(start))) {
    throw new ForcingError(
      'new-year',
      'the run crosses New Year. ADCIRC counts the time of each row from the start of its own year, so it ' +
        'would place the January fixes before the December ones',
    );
  }

  const part = selectFixes(track, chosen);
  const expected = part.fixes.map((fix, i) => rounded(fix.time, allValues(part)[i]!));
  const { text, roundings } = compose(track, part, chosen);
  const fixes = readBack(text, expected);

  const notices: Notice[] = [];
  const note = (kind: NoticeKind, message: string): number => notices.push({ kind, message });
  track.fixes.forEach((fix) => {
    if (fix.time % MS_PER_HOUR !== 0 && fix.time >= timeOf(chosen[0]!) && fix.time <= timeOf(chosen.at(-1)!)) {
      note('between-hours', `the fix at ${show(fix.time)} is left out, because ADCIRC reads whole hours only`);
    }
  });
  if (timeOf(chosen.at(-1)!) === end) {
    note(
      'ends-with-run',
      `the track ends exactly when the run does, at ${show(end)}. Rounding in ADCIRC's clock could stop the ` +
        'run at its last step. End the run a little earlier, or add a later fix',
    );
  }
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

function checkPeriod(start: number, end: number, first: number, last: number): void {
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new ForcingError('period', 'the run period is not a time');
  if (start % MS_PER_HOUR !== 0) {
    throw new ForcingError('period', `the run must start on a whole hour, not ${show(start)}`);
  }
  if (end <= start) throw new ForcingError('period', `the run ends at ${show(end)}, which is not after its start`);
  const problems = [
    ...(first > start ? [`the run starts at ${show(start)}, and the track at ${show(first)}`] : []),
    ...(last < end ? [`the run ends at ${show(end)}, and the track at ${show(last)}`] : []),
  ];
  if (problems.length > 0) {
    throw new ForcingError('coverage', `the track does not cover the run: ${problems.join('; ')}`);
  }
}

function unfit(findings: readonly Finding[], usable: { start: number; end: number } | null): ForcingError {
  const list = findings.map((f) => `  ${show(f.time)}: ${f.reason}`).join('\n');
  const advice = usable
    ? `\nThe longest period that can be exported is ${show(usable.start)} to ${show(usable.end)}`
    : '';
  return new ForcingError('unfit', `the track is not fit for the symmetric vortex:\n${list}${advice}`, {
    findings,
    usable,
  });
}

/** The longest run of sound fixes within one year. */
function longestUsable(
  hourly: readonly number[],
  errors: ReadonlyMap<number, unknown>,
  timeOf: (i: number) => number,
): { start: number; end: number } | null {
  let best: { start: number; end: number } | null = null;
  let start: number | null = null;
  for (const i of hourly) {
    const time = timeOf(i);
    if (errors.has(i)) {
      start = null;
      continue;
    }
    if (start === null || yearOf(start) !== yearOf(time)) start = time;
    if (time > start && (best === null || time - start > best.end - best.start)) best = { start, end: time };
  }
  return best;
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

function compose(track: Track, part: Track<null>, chosen: readonly number[]): { text: string; roundings: readonly Rounding[] } {
  const source = track.source as BestTrackSource | null;
  if (track.kind === 'best-track' && source?.format === 'best-track') {
    const rows = chosen.map((i) => source.rows[i]!);
    const written = writeBestTrack({ ...part, source: { format: 'best-track', rows } });
    // Every row ends the same way, and there is no blank line, which would stop ADCIRC.
    return { ...written, text: written.text.replace(/\r\n?|\n/g, '\n').replace(/\n*$/, '\n') };
  }
  // ADCIRC skips the basin and number, so an unknown identity is marked as such and not asked for.
  return composeBestTrack(
    { ...part, identity: { ...part.identity, startTime: null } },
    { basin: part.identity.basin ?? 'XX', cycloneNumber: part.identity.cycloneNumber ?? 0, technique: 'BEST' },
  );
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
