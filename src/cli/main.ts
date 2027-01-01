/** The command line. It reads files, calls the library and prints. No track logic belongs here. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  allValues,
  composeBestTrack,
  composeCustomFile,
  CustomFileError,
  exportSymmetricForcing,
  ForcingError,
  knownColumn,
  metresToNauticalMiles,
  MissingIdentityError,
  mpsToKnots,
  readBestTrackFile,
  readCustomFile,
  validateTrack,
  type Quantity,
  type Rounding,
  type Track,
  type Vortex,
} from '../core/index.ts';

export const USAGE = `Usage: node src/cli/cyclone.ts COMMAND FILE [options]

Commands
  inspect   Show what a file holds
  check     Look for faults that matter to a surge model
  convert   Write a track as a custom file or a best track
  export    Write fort.22 for ADCIRC's symmetric vortex (NWS 8)

Choosing a track
  --technique CODE         Technique, such as BEST or OFCL
  --forecast-start TIME    Start of the forecast
  --use-column NAME        For custom files: use this column where two disagree. Can be repeated
  --averaging MINUTES      For custom files: averaging period of the winds

check
  --vortex NAME            symmetric (usual) or generalized

convert
  --to FORMAT              custom or best-track
  --basin CODE, --number N, --name NAME
                           Identity of a best track, if the file does not give it

export
  --start TIME, --end TIME Period of the run. The whole track if not given
  --boundary-layer FACTOR  Wind at 10 m over wind above the boundary layer (usually 0.9)

Writing
  --out PATH               File to write
  --overwrite              Replace it if it exists

Times are in Coordinated Universal Time, like 2024-10-05T00:00.
Exit codes: 0 done, 1 the track or file was refused, 2 wrong use.`;

export interface Output {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

/** Wrong use of the command line, as opposed to a fault in a track. */
class UsageError extends Error {}
/** A file or track that cannot be used. */
class RefusedError extends Error {}

const OPTIONS = {
  technique: { type: 'string' },
  'forecast-start': { type: 'string' },
  'use-column': { type: 'string', multiple: true },
  averaging: { type: 'string' },
  vortex: { type: 'string' },
  to: { type: 'string' },
  basin: { type: 'string' },
  number: { type: 'string' },
  name: { type: 'string' },
  start: { type: 'string' },
  end: { type: 'string' },
  'boundary-layer': { type: 'string' },
  out: { type: 'string' },
  overwrite: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

type OptionName = keyof typeof OPTIONS;
type Options = { [K in OptionName]?: string | boolean | string[] | undefined };

const CHOICE: readonly OptionName[] = ['technique', 'forecast-start', 'use-column', 'averaging'];
const COMMANDS: Readonly<Record<string, { run: (path: string, o: Options, io: Output) => number; options: readonly OptionName[] }>> = {
  inspect: { run: inspect, options: CHOICE },
  check: { run: check, options: [...CHOICE, 'vortex'] },
  convert: { run: convert, options: [...CHOICE, 'to', 'basin', 'number', 'name', 'out', 'overwrite'] },
  export: { run: exportForcing, options: [...CHOICE, 'start', 'end', 'boundary-layer', 'out', 'overwrite'] },
};

/** Runs one command and returns its exit code. */
export function main(args: readonly string[], io: Output): number {
  try {
    const { values, positionals } = parse(args);
    if (values.help || positionals.length === 0) {
      io.out(USAGE);
      return values.help ? 0 : 2;
    }
    const [name, path, ...rest] = positionals;
    const command = Object.hasOwn(COMMANDS, name!) ? COMMANDS[name!]! : undefined;
    if (!command) throw new UsageError(`there is no command "${name}"`);
    if (path === undefined) throw new UsageError(`${name} needs a file`);
    if (rest.length > 0) throw new UsageError(`${name} takes one file, and "${rest[0]}" is extra`);
    for (const option of Object.keys(values) as OptionName[]) {
      if (!command.options.includes(option)) throw new UsageError(`${name} has no option --${option}`);
    }
    return command.run(path, values, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(`${error.message}\n\n${USAGE}`);
      return 2;
    }
    if (error instanceof CustomFileError && error.problem === 'conflicting-columns') {
      io.err(`${error.message}.\nUse ${error.columns.map((c) => `--use-column ${c}`).join(' or ')}`);
      return 1;
    }
    if (error instanceof MissingIdentityError) {
      io.err(`${error.message}. Use --basin, --number and --technique`);
      return 1;
    }
    const expected = [RefusedError, CustomFileError, ForcingError, RangeError, SyntaxError];
    if (expected.some((type) => error instanceof type)) {
      io.err((error as Error).message);
      return 1;
    }
    throw error;
  }
}

function parse(args: readonly string[]): { values: Options; positionals: string[] } {
  try {
    return parseArgs({ args: [...args], options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

const text = (o: Options, name: OptionName): string | undefined => o[name] as string | undefined;

function numberOption(o: Options, name: OptionName): number | undefined {
  const value = text(o, name);
  if (value === undefined) return undefined;
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number)) throw new UsageError(`--${name} needs a number, not "${value}"`);
  return number;
}

function timeOption(o: Options, name: OptionName): number | undefined {
  const value = text(o, name);
  if (value === undefined) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?Z?$/.exec(value);
  const time = m ? Date.parse(`${m[1]}T${m[2] ?? '00:00'}:00Z`) : NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== m![1]) {
    throw new UsageError(`--${name} needs a time like 2024-10-05T00:00, not "${value}"`);
  }
  return time;
}

interface Loaded {
  readonly tracks: readonly Track[];
  /** Things the user should know about the file. */
  readonly notes: readonly string[];
}

const TRACK_ROW = /^\s*[A-Z]{2}\s*,\s*\w{1,3}\s*,\s*\d{10}\s*,/;

function load(path: string, o: Options): Loaded {
  let content: string;
  try {
    content = readFileSync(path, 'utf8');
  } catch (error) {
    throw new RefusedError(`cannot read ${path}: ${(error as NodeJS.ErrnoException).code ?? 'unknown error'}`);
  }
  if (content.split(/\r?\n/, 50).some((line) => TRACK_ROW.test(line))) {
    for (const name of ['use-column', 'averaging'] as const) {
      if (o[name] !== undefined) throw new UsageError(`--${name} is for custom files, and this is a best-track or forecast file`);
    }
    const file = readBestTrackFile(content);
    const notes = file.refused.map(
      (r) => `refused ${r.technique}${r.startTime === null ? '' : ` ${show(r.startTime)}`}, lines ${r.lines.join(' and ')}: ${r.reason}`,
    );
    const counts = Map.groupBy(file.issues, (i) => i.kind);
    for (const [kind, issues] of counts) {
      const some = issues.slice(0, 3).map((i) => `line ${i.line}: ${i.reason}`).join('; ');
      notes.push(`${plural(issues.length, 'row')} ${ISSUE_TEXT[kind]} (${some}${issues.length > 3 ? '; ...' : ''})`);
    }
    return { tracks: file.tracks, notes };
  }

  const chooseColumns: Partial<Record<Quantity, string>> = {};
  for (const name of (o['use-column'] as string[] | undefined) ?? []) {
    const known = knownColumn(name);
    if (!known) throw new UsageError(`"${name}" is not a column name that can be used`);
    chooseColumns[known.quantity] = name;
  }
  const windAveragingMinutes = numberOption(o, 'averaging') ?? null;
  const { track, unusedColumns } = readCustomFile(content, { chooseColumns, windAveragingMinutes });
  return { tracks: [track], notes: unusedColumns.length > 0 ? [`columns not used: ${unusedColumns.join(', ')}`] : [] };
}

const ISSUE_TEXT = {
  damaged: 'could not be read',
  'no-position': 'without a position',
  duplicate: 'repeated',
  'unsupported-threshold': 'with an unsupported wind threshold',
  differs: 'that differ from others of the same time',
} as const;

function select(loaded: Loaded, o: Options): Track[] {
  const technique = text(o, 'technique');
  const start = timeOption(o, 'forecast-start');
  const found = loaded.tracks.filter(
    (t) =>
      (technique === undefined || t.identity.technique === technique) &&
      (start === undefined || t.identity.startTime === start),
  );
  if (found.length === 0) {
    const why = loaded.tracks.length === 0 ? ['the file has no usable track', ...loaded.notes].join('\n') : 'no track matches';
    throw new RefusedError(why);
  }
  return found;
}

function selectOne(loaded: Loaded, o: Options): Track {
  const found = select(loaded, o);
  if (found.length === 1) return found[0]!;
  const techniques = [...new Set(found.map((t) => t.identity.technique))];
  if (techniques.length > 1) {
    throw new RefusedError(`the file has ${found.length} tracks. Choose one with --technique: ${techniques.sort().join(', ')}`);
  }
  const starts = found.map((t) => t.identity.startTime).filter((s) => s !== null);
  if (starts.length === 0) {
    throw new RefusedError(`the file has ${found.length} best tracks. Put the one you want in a file of its own`);
  }
  const list = starts.slice(0, 12).map((s) => show(s).replace(' ', 'T'));
  throw new RefusedError(
    `${techniques[0]} has ${starts.length} start times. Choose one with --forecast-start: ${list.join(', ')}${starts.length > 12 ? ', ...' : ''}`,
  );
}

const show = (time: number): string => new Date(time).toISOString().slice(0, 16).replace('T', ' ');
const plural = (n: number, noun: string, many = `${noun}s`): string => `${n} ${n === 1 ? noun : many}`;
const KIND = { 'best-track': 'best track', forecast: 'forecast', custom: 'custom track' } as const;

function title(track: Track): string {
  const { name, basin, cycloneNumber, technique, startTime } = track.identity;
  const id = basin && cycloneNumber ? ` ${basin}${String(cycloneNumber).padStart(2, '0')}` : '';
  const forecast = track.kind === 'forecast' ? ` ${technique} from ${show(startTime!)}` : '';
  const period = `${show(track.fixes[0]!.time)} to ${show(track.fixes.at(-1)!.time)}`;
  return `${name ?? 'Unnamed'}${id}, ${KIND[track.kind]}${forecast}: ${plural(track.fixes.length, 'fix', 'fixes')}, ${period}`;
}

/** Fixes in the units that forecasters use, which are also those of best-track files. */
function table(track: Track): string[] {
  const cell = (value: number | null, digits = 0): string => (value === null ? '-' : value.toFixed(digits));
  const rows = allValues(track).map((v, i) => [
    show(track.fixes[i]!.time),
    cell(v.latitudeDeg, 2),
    cell(v.longitudeDeg, 2),
    cell(v.maxWindMps === null ? null : mpsToKnots(v.maxWindMps)),
    cell(v.centralPressureHpa),
    cell(v.maxWindRadiusM === null ? null : metresToNauticalMiles(v.maxWindRadiusM)),
  ]);
  const header = ['time', 'latitude', 'longitude', 'wind kt', 'pressure hPa', 'max wind radius nm'];
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  return [header, ...rows].map((r) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join('  '));
}

function inspect(path: string, o: Options, io: Output): number {
  const loaded = load(path, o);
  const found = select(loaded, o);
  if (found.length === 1) {
    io.out(title(found[0]!));
    for (const line of table(found[0]!)) io.out(line);
  } else {
    io.out(`${found.length} tracks`);
    const groups = Map.groupBy(found, (t) => `${KIND[t.kind]} ${t.identity.technique}`);
    for (const [name, tracks] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      io.out(`  ${name}: ${plural(tracks.length, 'track')}, ${plural(tracks.reduce((n, t) => n + t.fixes.length, 0), 'position')}`);
    }
  }
  for (const note of loaded.notes) io.out(`Note: ${note}`);
  return 0;
}

function check(path: string, o: Options, io: Output): number {
  const vortex = text(o, 'vortex') ?? 'symmetric';
  if (vortex !== 'symmetric' && vortex !== 'generalized') {
    throw new UsageError(`--vortex is symmetric or generalized, not "${vortex}"`);
  }
  const loaded = load(path, o);
  const track = selectOne(loaded, o);
  const { findings, fit } = validateTrack(track, vortex satisfies Vortex);
  io.out(title(track));
  for (const note of loaded.notes) io.out(`Note: ${note}`);
  for (const f of findings) io.out(`${f.grade.padEnd(7)}  ${show(f.time)}  ${f.reason}`);
  const errors = findings.filter((f) => f.grade === 'error').length;
  io.out(
    `${fit ? 'Fit' : 'Not fit'} for the ${vortex} vortex: ${plural(errors, 'error')}, ${plural(findings.length - errors, 'warning')}`,
  );
  return fit ? 0 : 1;
}

/** Checked before any work, so that a long command does not fail at its last step. */
function outputPath(o: Options): string {
  const path = text(o, 'out');
  if (!path) throw new UsageError('give the file to write with --out');
  if (existsSync(path) && !o.overwrite) throw new RefusedError(`${path} exists. Use --overwrite to replace it`);
  return path;
}

function write(path: string, content: string, o: Options): void {
  try {
    writeFileSync(path, content, { flag: o.overwrite ? 'w' : 'wx' });
  } catch (error) {
    throw new RefusedError(`cannot write ${path}: ${(error as NodeJS.ErrnoException).code ?? 'unknown error'}`);
  }
}

function describeRoundings(roundings: readonly Rounding[]): string[] {
  const unit = (q: string): string => (q === 'position' || q.endsWith('M') ? 'm' : q.endsWith('Mps') ? 'm/s' : 'hPa');
  return [...Map.groupBy(roundings, (r) => r.quantity)].map(([quantity, list]) => {
    const worst = list.reduce((a, b) => (b.difference > a.difference ? b : a));
    const size = worst.difference < 10 ? worst.difference.toFixed(2) : worst.difference.toFixed(0);
    return `Rounded: ${quantity} at ${plural(list.length, 'time')}, by up to ${size} ${unit(quantity)} (${show(worst.time)})`;
  });
}

function convert(path: string, o: Options, io: Output): number {
  const to = text(o, 'to');
  if (to !== 'custom' && to !== 'best-track') throw new UsageError('give the format to write: --to custom or --to best-track');
  const identity = ['basin', 'number', 'name'] as const;
  if (to === 'custom' && identity.some((name) => o[name] !== undefined)) {
    throw new UsageError('--basin, --number and --name are for --to best-track');
  }
  const number = numberOption(o, 'number');
  if (number !== undefined && !(Number.isInteger(number) && number > 0 && number < 100)) {
    throw new UsageError('--number is a cyclone number from 1 to 99');
  }
  const out = outputPath(o);
  const loaded = load(path, o);
  // For a custom file the technique is what to write, because there is nothing to choose from.
  const isCustom = loaded.tracks[0]?.kind === 'custom';
  const track = isCustom ? loaded.tracks[0]! : selectOne(loaded, o);
  if (to === 'custom') {
    write(out, composeCustomFile(track), o);
    io.out(`Wrote ${out}: ${title(track)}`);
    return 0;
  }
  const written = composeBestTrack(track, {
    basin: text(o, 'basin') ?? null,
    cycloneNumber: number ?? null,
    technique: isCustom ? (text(o, 'technique') ?? 'BEST') : null,
    name: text(o, 'name') ?? null,
  });
  write(out, written.text, o);
  io.out(`Wrote ${out}: ${title(track)}`);
  for (const line of describeRoundings(written.roundings)) io.out(line);
  return 0;
}

function exportForcing(path: string, o: Options, io: Output): number {
  const start = timeOption(o, 'start');
  const end = timeOption(o, 'end');
  const boundaryLayerFactor = numberOption(o, 'boundary-layer');
  const out = outputPath(o);
  const loaded = load(path, o);
  const track = selectOne(loaded, o);
  const forcing = exportSymmetricForcing(track, {
    ...(start === undefined ? {} : { start }),
    ...(end === undefined ? {} : { end }),
    ...(boundaryLayerFactor === undefined ? {} : { boundaryLayerFactor }),
  });
  write(out, forcing.text, o);
  const { fixes } = forcing;
  io.out(`Wrote ${out}: ${fixes.length} times, ${show(fixes[0]!.time)} to ${show(fixes.at(-1)!.time)}`);
  io.out('In fort.15:');
  io.out('  NWS               8');
  io.out(`  wind line         ${forcing.windLine}`);
  io.out(`  run length, days  ${Number(forcing.runDays.toFixed(6))}`);
  if (forcing.controlLine) io.out(`  at the end        ${forcing.controlLine}`);
  for (const line of describeRoundings(forcing.roundings)) io.out(line);
  for (const notice of forcing.notices) io.out(`Notice: ${notice.message}`);
  return 0;
}
