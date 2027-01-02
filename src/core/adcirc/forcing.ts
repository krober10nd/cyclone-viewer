/** What the exports for both vortices share: the period, the choice of fixes, and the rows. */
import { composeBestTrack, writeBestTrack, type Rounding } from '../best-track/write.ts';
import type { BestTrackSource } from '../best-track/read.ts';
import type { Track } from '../track.ts';
import { MS_PER_HOUR } from '../units.ts';
import { validateTrack, type Finding, type Vortex } from '../validate.ts';

/** Run period in milliseconds. The whole track if not given. */
export interface RunPeriod {
  /** When the storm's wind begins. */
  readonly start?: number;
  readonly end?: number;
  /**
   * When the run begins, if that is earlier. Until the wind begins there is calm air, while tides spin up.
   * The start must then be at a fix.
   */
  readonly coldStart?: number;
}

export type NoticeKind =
  | 'between-hours'
  | 'ends-with-run'
  | 'averaging-unknown'
  | 'edit-without-effect'
  | 'radii-fault'
  | 'no-radii'
  | 'filled-quadrants'
  | 'sharp-profile'
  | 'southern-hemisphere';

export interface Notice {
  readonly kind: NoticeKind;
  readonly message: string;
}

export type ForcingProblem =
  | 'period'
  | 'coverage'
  | 'unfit'
  | 'rounding'
  | 'new-year'
  | 'averaging'
  | 'columns'
  | 'start'
  | 'date-line'
  | 'profile';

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

export const show = (time: number): string => new Date(time).toISOString().slice(0, 16).replace('T', ' ');
export const yearOf = (time: number): number => new Date(time).getUTCFullYear();

export interface Choice {
  readonly start: number;
  readonly end: number;
  /** Fixes to write, as indexes into the track. */
  readonly chosen: readonly number[];
  readonly findings: readonly Finding[];
  readonly notices: readonly Notice[];
}

/** Checks when a run begins that has calm air before the storm. */
export function checkColdStart(coldStart: number | undefined, start: number): void {
  if (coldStart === undefined) return;
  if (coldStart % MS_PER_HOUR !== 0) throw new ForcingError('period', `the run must start on a whole hour, not ${show(coldStart)}`);
  if (!(coldStart <= start)) throw new ForcingError('period', `the run starts at ${show(coldStart)}, which is after the storm's wind, at ${show(start)}`);
}

/** The fixes on whole hours that cover the run, with one on each side. Throws if they cannot be used. */
export function chooseFixes(track: Track, period: RunPeriod, vortex: Vortex): Choice {
  const { findings } = validateTrack(track, vortex);
  const order = findings.filter((f) => f.check === 'time-order');
  if (order.length > 0) throw unfit(vortex, order, null);

  const hourly = track.fixes.flatMap((fix, i) => (fix.time % MS_PER_HOUR === 0 ? [i] : []));
  if (hourly.length < 2) throw new ForcingError('coverage', 'the track needs two fixes on whole hours');
  const timeOf = (i: number): number => track.fixes[i]!.time;
  const start = period.start ?? timeOf(hourly[0]!);
  const end = period.end ?? timeOf(hourly.at(-1)!);
  checkPeriod(start, end, timeOf(hourly[0]!), timeOf(hourly.at(-1)!));

  // The symmetric vortex does not read wind radii, and counts time from the start of a year.
  const symmetric = vortex === 'symmetric';
  const errors = new Map<number, Finding[]>();
  for (const finding of findings) {
    if (finding.grade !== 'error' || (symmetric && finding.check === 'radii-order')) continue;
    errors.set(finding.fixIndex, [...(errors.get(finding.fixIndex) ?? []), finding]);
  }

  const inside = hourly.filter((i) => timeOf(i) >= start && timeOf(i) <= end);
  const startsOnFix = inside.length > 0 && timeOf(inside[0]!) === start;
  if (!symmetric && !startsOnFix) {
    const near = [hourly.findLast((i) => timeOf(i) < start), hourly.find((i) => timeOf(i) > start)];
    const times = near.flatMap((i) => (i === undefined ? [] : [show(timeOf(i))])).join(' or ');
    throw new ForcingError('start', `for the generalized vortex the run must start on a fix, such as ${times}, not at ${show(start)}`);
  }
  const before = symmetric ? hourly.findLast((i) => timeOf(i) < start) : undefined;
  const after = hourly.find((i) => timeOf(i) > end);
  const spare = (i: number): boolean => !errors.has(i) && (!symmetric || yearOf(timeOf(i)) === yearOf(start));
  const endsOnFix = inside.length > 0 && timeOf(inside.at(-1)!) === end;
  const chosen = [
    ...(before !== undefined && (!startsOnFix || spare(before)) ? [before] : []),
    ...inside,
    ...(after !== undefined && (!endsOnFix || spare(after)) ? [after] : []),
  ];

  const faults = chosen.flatMap((i) => errors.get(i) ?? []);
  if (faults.length > 0) throw unfit(vortex, faults, longestUsable(hourly, errors, timeOf, symmetric));

  const notices: Notice[] = [];
  const [first, last] = [timeOf(chosen[0]!), timeOf(chosen.at(-1)!)];
  for (const fix of track.fixes) {
    if (fix.time % MS_PER_HOUR === 0 || fix.time < first || fix.time > last) continue;
    notices.push({
      kind: 'between-hours',
      message: `the fix at ${show(fix.time)} is left out, because ADCIRC reads whole hours only`,
    });
  }
  if (last === end) {
    notices.push({
      kind: 'ends-with-run',
      message:
        `the track ends exactly when the run does, at ${show(end)}. Rounding in ADCIRC's clock could stop the ` +
        'run at its last step. End the run a little earlier, or add a later fix',
    });
  }
  return { start, end, chosen, findings, notices };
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

function unfit(vortex: Vortex, findings: readonly Finding[], usable: { start: number; end: number } | null): ForcingError {
  const list = findings.map((f) => `  ${show(f.time)}: ${f.reason}`).join('\n');
  const advice = usable
    ? `\nThe longest period that can be exported is ${show(usable.start)} to ${show(usable.end)}`
    : '';
  return new ForcingError('unfit', `the track is not fit for the ${vortex} vortex:\n${list}${advice}`, {
    findings,
    usable,
  });
}

/** The longest run of sound fixes, within one year if they must be. */
function longestUsable(
  hourly: readonly number[],
  errors: ReadonlyMap<number, unknown>,
  timeOf: (i: number) => number,
  oneYear: boolean,
): { start: number; end: number } | null {
  let best: { start: number; end: number } | null = null;
  let start: number | null = null;
  for (const i of hourly) {
    const time = timeOf(i);
    if (errors.has(i)) {
      start = null;
      continue;
    }
    if (start === null || (oneYear && yearOf(start) !== yearOf(time))) start = time;
    if (time > start && (best === null || time - start > best.end - best.start)) best = { start, end: time };
  }
  return best;
}

export function composeRows(track: Track, part: Track<null>, chosen: readonly number[]): { text: string; roundings: readonly Rounding[] } {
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

