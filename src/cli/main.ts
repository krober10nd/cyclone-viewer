/** The command line. It reads files, calls the library and prints. No track logic belongs here. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import {
  AdjustmentError,
  adjustToObservations,
  allValues,
  assessObservations,
  compareWithObservations,
  composeAdjustmentReport,
  composeBestTrack,
  composeCustomFile,
  composeInfrared,
  CustomFileError,
  exportGeneralizedForcing,
  exportSymmetricForcing,
  ForcingError,
  infraredRequest,
  joinObservations,
  knownColumn,
  metresToNauticalMiles,
  MissingIdentityError,
  mpsToKnots,
  readAirportReports,
  readBestTrackFile,
  readCustomFile,
  readInfrared,
  readInfraredReply,
  readObservations,
  readSatelliteFixes,
  REPORT_UNITS,
  unknownDiscards,
  validateTrack,
  writeBestTrack,
  writeCustomFile,
  type AdjustOptions,
  type BestTrack,
  type Comparison,
  type CustomTrack,
  type InfraredImage,
  type Misfit,
  type ObservationSet,
  type Quantity,
  type Rounding,
  type Track,
  type Vortex,
} from '../core/index.ts';
import { composePage, type StartFile } from '../view/page.ts';

export const USAGE = `Usage: node src/cli/cyclone.ts COMMAND FILE [options]

Commands
  inspect   Show what a file holds
  check     Look for faults that matter to a surge model
  convert   Write a track as a custom file or a best track
  export    Write fort.22 for ADCIRC's symmetric or generalized vortex
  compare   Compare a track with buoys, stations and satellite winds
  assess    Judge each observation before it is used
  adjust    Fit a track to them, and write the result
  imagery   Download infrared images of a storm from a public archive
  view      Write the interactive viewer, as one page that needs no network.
            FILE is a track, and can be left out

Choosing a track
  --technique CODE         Technique, such as BEST or OFCL
  --forecast-start TIME    Start of the forecast
  --use-column NAME        For custom files: use this column where two disagree. Can be repeated
  --averaging MINUTES      For custom files: averaging period of the winds

check, export, compare, assess, adjust, view
  --vortex NAME            symmetric (usual), or generalized for the Generalized
                           Asymmetric Holland Model

convert
  --to FORMAT              custom or best-track
  --basin CODE, --number N, --name NAME
                           Identity of a best track, if the file does not give it

export
  --start TIME, --end TIME Period of the run. The whole track if not given
  --boundary-layer FACTOR  Wind at 10 m over wind above the boundary layer (usually 0.9).
                           Symmetric vortex only
  --preprocessor-input PATH
                           Generalized vortex only: also write the input of ADCIRC's aswip

compare, assess, adjust, view
  --stations PATH          Wind and pressure at buoys and stations
  --airports PATH          Airport weather reports (METAR), as the Iowa Environmental Mesonet
                           gives them. Their pressure is used, and their wind only shown
  --satellites PATH        Satellite winds, as a file of fixes (f-deck)
  --anemometer-height M    Height of the instrument, for stations that do not give it
  --boundary-layer FACTOR  As for export
  --discard NAME           Leave out a source, such as 41004, or one reading, such as
                           41004@2019-09-05T12:00. Can be repeated

imagery
  --every HOURS            Time between images: 3 (usual) or a multiple of it

view
  --infrared PATH          Infrared images, from the command imagery

adjust
  --keep-max-wind          Leave the maximum wind as it is
  --insist                 Write the track even if the check does not support it
  --report PATH            Also write every value with its uncertainty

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
  stations: { type: 'string' },
  airports: { type: 'string' },
  discard: { type: 'string', multiple: true },
  infrared: { type: 'string' },
  every: { type: 'string' },
  'preprocessor-input': { type: 'string' },
  satellites: { type: 'string' },
  'anemometer-height': { type: 'string' },
  'keep-max-wind': { type: 'boolean' },
  insist: { type: 'boolean' },
  report: { type: 'string' },
  out: { type: 'string' },
  overwrite: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

type OptionName = keyof typeof OPTIONS;
type Options = { [K in OptionName]?: string | boolean | string[] | undefined };

const CHOICE: readonly OptionName[] = ['technique', 'forecast-start', 'use-column', 'averaging'];
const OBSERVED: readonly OptionName[] = ['stations', 'airports', 'satellites', 'anemometer-height', 'boundary-layer', 'vortex', 'discard'];
const COMMANDS: Readonly<Record<string, { run: (path: string, o: Options, io: Output) => number; options: readonly OptionName[] }>> = {
  inspect: { run: inspect, options: CHOICE },
  check: { run: check, options: [...CHOICE, 'vortex'] },
  convert: { run: convert, options: [...CHOICE, 'to', 'basin', 'number', 'name', 'out', 'overwrite'] },
  export: { run: exportForcing, options: [...CHOICE, 'start', 'end', 'boundary-layer', 'vortex', 'preprocessor-input', 'out', 'overwrite'] },
  compare: { run: compare, options: [...CHOICE, ...OBSERVED] },
  assess: { run: assess, options: [...CHOICE, ...OBSERVED] },
  view: { run: view, options: ['stations', 'airports', 'satellites', 'infrared', 'vortex', 'discard', 'out', 'overwrite'] },
  adjust: {
    run: adjust,
    options: [...CHOICE, ...OBSERVED, 'keep-max-wind', 'insist', 'report', 'out', 'overwrite'],
  },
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
    if (path === undefined && name !== 'view') throw new UsageError(`${name} needs a file`);
    if (rest.length > 0) throw new UsageError(`${name} takes one file, and "${rest[0]}" is extra`);
    checkOptions(name!, values, command.options);
    return command.run(path ?? '', values, io);
  } catch (error) {
    return explain(error, io);
  }
}

/** Gets the text at an address. */
export type Get = (url: string) => Promise<string>;

/** As main, and also the one command that uses the network. */
export async function run(args: readonly string[], io: Output, get: Get = download): Promise<number> {
  if (args[0] !== 'imagery' || args.includes('--help') || args.includes('-h')) return main(args, io);
  try {
    const { values, positionals } = parse(args);
    if (positionals.length !== 2) throw new UsageError('imagery needs one track file');
    checkOptions('imagery', values, [...CHOICE, 'every', 'out', 'overwrite']);
    return await imagery(positionals[1]!, values, io, get);
  } catch (error) {
    return explain(error, io);
  }
}

async function download(url: string): Promise<string> {
  const reply = await fetch(url).catch((error: Error) => {
    throw new RefusedError(`cannot reach ${new URL(url).host}: ${(error.cause as Error | undefined)?.message ?? error.message}`);
  });
  if (!reply.ok) throw new RefusedError(`${new URL(url).host} answered ${reply.status}`);
  return reply.text();
}

function checkOptions(name: string, values: Options, allowed: readonly OptionName[]): void {
  for (const option of Object.keys(values) as OptionName[]) {
    if (!allowed.includes(option)) throw new UsageError(`${name} has no option --${option}`);
  }
}

function explain(error: unknown, io: Output): number {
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
  const expected = [RefusedError, CustomFileError, ForcingError, AdjustmentError, RangeError, SyntaxError];
  if (expected.some((type) => error instanceof type)) {
    io.err((error as Error).message);
    return 1;
  }
  throw error;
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

function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new RefusedError(`cannot read ${path}: ${(error as NodeJS.ErrnoException).code ?? 'unknown error'}`);
  }
}

function load(path: string, o: Options): Loaded {
  const content = readText(path);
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

function vortexOption(o: Options): Vortex {
  const vortex = text(o, 'vortex') ?? 'symmetric';
  if (vortex !== 'symmetric' && vortex !== 'generalized') {
    throw new UsageError(`--vortex is symmetric or generalized, not "${vortex}"`);
  }
  return vortex;
}

function check(path: string, o: Options, io: Output): number {
  const vortex = vortexOption(o);
  const loaded = load(path, o);
  const track = selectOne(loaded, o);
  const { findings, fit } = validateTrack(track, vortex);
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
function outputPath(o: Options, name: 'out' | 'report' | 'preprocessor-input' = 'out'): string {
  const path = text(o, name);
  if (!path) throw new UsageError(`give the file to write with --${name}`);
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
  const period = { ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) };
  const boundaryLayerFactor = numberOption(o, 'boundary-layer');
  const generalized = vortexOption(o) === 'generalized';
  if (generalized && boundaryLayerFactor !== undefined) throw new UsageError('--boundary-layer is for the symmetric vortex. ADCIRC fixes it at 0.9 for the generalized one');
  if (!generalized && o['preprocessor-input'] !== undefined) throw new UsageError('--preprocessor-input is for --vortex generalized');
  const out = outputPath(o);
  const extra = o['preprocessor-input'] === undefined ? null : outputPath(o, 'preprocessor-input');
  if (extra === out) throw new UsageError('--out and --preprocessor-input are the same file');
  const loaded = load(path, o);
  const track = selectOne(loaded, o);
  const common = (nws: number, times: readonly number[], f: { windLine: string; runDays: number }): void => {
    io.out(`Wrote ${out}: ${times.length} times, ${show(times[0]!)} to ${show(times.at(-1)!)}`);
    io.out('In fort.15:');
    io.out(`  NWS               ${nws}`);
    io.out(`  wind line         ${f.windLine}`);
    io.out(`  run length, days  ${Number(f.runDays.toFixed(6))}`);
  };
  if (generalized) {
    const forcing = exportGeneralizedForcing(track, period);
    write(out, forcing.text, o);
    common(20, forcing.fixes.map((f) => f.time), forcing);
    if (extra) {
      write(extra, forcing.trackText, o);
      io.out(`Wrote ${extra}. fort.22 is already what aswip makes of it`);
    }
    for (const line of describeRoundings(forcing.roundings)) io.out(line);
    for (const notice of forcing.notices) io.out(`Notice: ${notice.message}`);
    return 0;
  }
  const forcing = exportSymmetricForcing(track, { ...period, ...(boundaryLayerFactor === undefined ? {} : { boundaryLayerFactor }) });
  write(out, forcing.text, o);
  common(8, forcing.fixes.map((f) => f.time), forcing);
  if (forcing.controlLine) io.out(`  at the end        ${forcing.controlLine}`);
  for (const line of describeRoundings(forcing.roundings)) io.out(line);
  for (const notice of forcing.notices) io.out(`Notice: ${notice.message}`);
  return 0;
}

function observed(o: Options): { set: ObservationSet; options: AdjustOptions; notes: string[] } {
  const [stationPath, airportPath, satellitePath] = [text(o, 'stations'), text(o, 'airports'), text(o, 'satellites')];
  if (!stationPath && !airportPath && !satellitePath) throw new UsageError('give observations with --stations, --airports or --satellites');
  const files = [
    ...(stationPath ? [readObservations(readText(stationPath))] : []),
    ...(airportPath ? [readAirportReports(readText(airportPath))] : []),
  ];
  const stations = files.length > 0 ? joinObservations(files) : undefined;
  const satellites = satellitePath ? readSatelliteFixes(readText(satellitePath)) : undefined;
  const anemometerHeightM = numberOption(o, 'anemometer-height');
  const boundaryLayerFactor = numberOption(o, 'boundary-layer');
  return {
    set: { stations, satellites },
    options: {
      vortex: vortexOption(o),
      discard: (o.discard as string[] | undefined) ?? [],
      ...(anemometerHeightM === undefined ? {} : { anemometerHeightM }),
      ...(boundaryLayerFactor === undefined ? {} : { boundaryLayerFactor }),
    },
    notes: stations?.unusedColumns.length ? [`columns not used: ${stations.unusedColumns.join(', ')}`] : [],
  };
}

const fixed = (value: number | null | undefined, digits = 1): string => (value == null ? '-' : value.toFixed(digits));

function align(rows: readonly (readonly string[])[]): string[] {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows.map((r) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join('  '));
}

function describeLeftOut(leftOut: Comparison['leftOut']): string[] {
  const groups = Map.groupBy(leftOut, (l) => ('station' in l ? `${l.station}, ${l.what}: ${l.reason}` : `${l.type}: ${l.reason}`));
  return [...groups].map(([what, list]) => `Not used: ${what}${list.length > 1 ? ` (${list.length} times)` : ''}`);
}

function compare(path: string, o: Options, io: Output): number {
  const { set, options, notes } = observed(o);
  const loaded = load(path, o);
  const track = selectOne(loaded, o);
  const result = compareWithObservations(track, set, options);
  checkDiscards(track, set, options);
  io.out(title(track));
  for (const note of [...loaded.notes, ...notes]) io.out(`Note: ${note}`);
  const rows = result.sources.map((s) => [
    s.name,
    String(s.pressures),
    fixed(s.pressureHpa),
    fixed(s.lowestPressureHpa?.observed),
    fixed(s.lowestPressureHpa?.vortex),
    String(s.winds),
    fixed(s.windMps),
    fixed(s.windBiasMps),
    fixed(s.strongestWindMps?.observed),
    fixed(s.strongestWindMps?.vortex),
  ]);
  const header = ['source', 'pressures', 'error hPa', 'lowest seen', 'vortex', 'winds', 'error m/s', 'mean error', 'strongest seen', 'vortex'];
  const overall = ['overall', '', fixed(result.overall.pressureHpa), '', '', '', fixed(result.overall.windMps), '', '', ''];
  for (const line of align([header, ...rows, overall])) io.out(line);
  for (const line of describeLeftOut(result.leftOut)) io.out(line);
  return 0;
}

function adjust(path: string, o: Options, io: Output): number {
  const out = outputPath(o);
  const report = text(o, 'report') === undefined ? null : outputPath(o, 'report');
  if (report === out) throw new UsageError('--out and --report are the same file');
  const { set, options, notes } = observed(o);
  const loaded = load(path, o);
  const track = selectOne(loaded, o);
  const result = adjustToObservations(track, set, { ...options, maxWind: o['keep-max-wind'] ? 'keep' : 'adjust' });
  checkDiscards(track, set, options);
  io.out(title(track));
  for (const note of [...loaded.notes, ...notes]) io.out(`Note: ${note}`);

  const quantities = ['latitudeDeg', 'longitudeDeg', 'maxWindMps', 'centralPressureHpa', 'maxWindRadiusM'] as const;
  const rows = [...Map.groupBy(result.values, (v) => v.time)].map(([time, values]) => [
    show(time),
    ...quantities.map((q) => {
      const v = values.find((x) => x.quantity === q);
      const unit = REPORT_UNITS[q]!;
      const digits = q.endsWith('Deg') ? 2 : 0;
      const number = (value: number): string => (value / unit.factor).toFixed(digits);
      return v ? `${number(v.from)} > ${number(v.to)} (${number(v.uncertainty)})` : '-';
    }),
  ]);
  io.out('Original > adjusted (uncertainty)');
  const header = ['time', 'latitude', 'longitude', 'wind kt', 'pressure hPa', 'max wind radius nm'];
  for (const line of align([header, ...rows])) io.out(line);
  const radii = result.values.filter((v) => v.quantity.startsWith('windRadius') && v.to !== v.from);
  if (radii.length > 0) {
    const size = Math.sqrt(radii.reduce((sum, v) => sum + Math.log(v.to / v.from) ** 2, 0) / radii.length);
    io.out(`${plural(radii.length, 'wind radius', 'wind radii')} changed, by ${Math.round(100 * size)} percent as a root mean square. --report lists them`);
  }
  if (!o['keep-max-wind']) io.out(`The adjusted wind suits ADCIRC's ${options.vortex} vortex. It is not an estimate of intensity.`);

  const pair = (before: Misfit, after: Misfit): string =>
    [
      ...(before.pressureHpa === null ? [] : [`pressure ${fixed(before.pressureHpa)} to ${fixed(after.pressureHpa)} hPa`]),
      ...(before.windMps === null ? [] : [`wind ${fixed(before.windMps)} to ${fixed(after.windMps)} m/s`]),
    ].join(', ');
  io.out(`Error at the sources used, after rounding for fort.22: ${pair(result.before.overall, result.after.overall)}`);
  for (const c of result.check) io.out(`  ${c.name}, left out of the fit: ${pair(c.before, c.after)}`);
  if (result.check.length > 0) io.out(`Error at sources left out, overall: ${pair(result.checkBefore, result.checkAfter)}`);
  for (const line of describeLeftOut(result.leftOut)) io.out(line);

  const verdict =
    result.supported === null
      ? 'Nothing was left to check the adjustment with, because there is only one source'
      : result.supported
        ? 'The check supports the adjustment'
        : 'The check does not support the adjustment: it did not improve sources that were left out';
  io.out(`${verdict}.`);
  if (report) write(report, composeAdjustmentReport(result), o);
  if (result.supported !== true && !o.insist) {
    io.err('The track was not written. Use --insist to write it all the same');
    return 1;
  }
  if (track.kind === 'custom') {
    write(out, writeCustomFile(result.track as CustomTrack), o);
  } else {
    const written = writeBestTrack(result.track as BestTrack);
    write(out, written.text, o);
    for (const line of describeRoundings(written.roundings)) io.out(line);
  }
  io.out(`Wrote ${out}`);
  return 0;
}

function checkDiscards(track: Track, set: ObservationSet, options: Parameters<typeof unknownDiscards>[2]): void {
  const unknown = unknownDiscards(track, set, options);
  if (unknown.length > 0) throw new RefusedError(`--discard ${unknown.join(', ')}: no such observation is in use`);
}

function assess(path: string, o: Options, io: Output): number {
  const { set, options, notes } = observed(o);
  const loaded = load(path, o);
  const track = selectOne(loaded, o);
  const sources = assessObservations(track, set, options);
  checkDiscards(track, set, options);
  io.out(title(track));
  for (const note of [...loaded.notes, ...notes]) io.out(`Note: ${note}`);
  const words = { good: 'agrees', look: 'look', doubtful: 'doubtful' } as const;
  const rows = sources.map((s) => [
    s.name, words[s.grade], fixed(s.pressureHpa), fixed(s.expectedPressureHpa), fixed(s.windMps), fixed(s.expectedWindMps), s.reasons.join('; '),
  ]);
  const header = ['source', 'judgment', 'error hPa', 'expected', 'error m/s', 'expected', ''];
  for (const line of align([header, ...rows].map((r) => r.slice(0, -1))).map((l, i) => `${l}  ${[header, ...rows][i]!.at(-1)}`.trimEnd())) io.out(line);
  for (const r of sources.flatMap((s) => s.readings).filter((x) => x.grade === 'doubtful')) io.out(`Doubtful: ${r.name}: ${r.reasons.join('; ')}`);
  io.out('Nothing is left out by itself. Leave out what you judge to be wrong with --discard');
  return 0;
}

async function imagery(path: string, o: Options, io: Output, get: Get): Promise<number> {
  const every = numberOption(o, 'every') ?? 3;
  if (!(every >= 3 && every % 3 === 0)) throw new UsageError('--every is a multiple of 3 hours, because the archive has an image every 3 hours');
  const out = outputPath(o);
  const track = selectOne(load(path, o), o);
  const values = allValues(track);
  const [first, last] = [track.fixes[0]!.time, track.fixes.at(-1)!.time];
  const images: InfraredImage[] = [];
  const missing: string[] = [];
  const step = every * 3_600_000;
  for (let time = Math.ceil(first / step) * step; time <= last; time += step) {
    const near = track.fixes.reduce((a, f, i) => (Math.abs(f.time - time) < Math.abs(track.fixes[a]!.time - time) ? i : a), 0);
    const request = infraredRequest(time, { latitudeDeg: values[near]!.latitudeDeg!, longitudeDeg: values[near]!.longitudeDeg! });
    try {
      images.push(readInfraredReply(await get(request.url)));
      io.out(`${show(request.time)}  ${images.at(-1)!.columns} by ${images.at(-1)!.rows}`);
    } catch (error) {
      if (!(error instanceof RefusedError || error instanceof SyntaxError)) throw error;
      missing.push(`${show(request.time)}: ${error.message}`);
      // An archive that cannot be reached will not answer for the next time either.
      if (images.length === 0 && missing.length === 3) break;
    }
  }
  for (const line of missing.slice(0, 5)) io.out(`No image for ${line}`);
  if (images.length === 0) throw new RefusedError('no image was downloaded');
  write(out, composeInfrared(images, 'GridSat-B1, National Centers for Environmental Information'), o);
  io.out(`Wrote ${out}: ${plural(images.length, 'image')}`);
  return 0;
}

function view(path: string, o: Options, io: Output): number {
  const out = outputPath(o);
  const named = (file: string): StartFile => ({ name: basename(file), text: readText(file) });
  const files = [path, ...(['stations', 'airports', 'satellites', 'infrared'] as const).map((name) => text(o, name) ?? '')].filter((f) => f !== '').map(named);
  // A fault shows here, and not first in the page.
  if (path) selectOne(load(path, {}), {});
  if (o.stations) readObservations(readText(text(o, 'stations')!));
  if (o.airports) readAirportReports(readText(text(o, 'airports')!));
  if (o.satellites) readSatelliteFixes(readText(text(o, 'satellites')!));
  if (o.infrared) readInfrared(readText(text(o, 'infrared')!));
  const root = new URL('../../', import.meta.url);
  const page = composePage(
    { files, vortex: vortexOption(o), discard: (o.discard as string[] | undefined) ?? [] },
    (file) => readFileSync(new URL(file, root), 'utf8'),
  );
  write(out, page, o);
  io.out(`Wrote ${out}. Open it in a browser`);
  return 0;
}
