/**
 * Reads and edits ADCIRC's control file (fort.15).
 *
 * Every line that is not changed stays exactly as it was, with its comments. The order of the lines
 * follows src/read_input.F at commit 452678a. How many there are depends on the mesh.
 */
import { flowNodes, type Mesh } from './mesh.ts';
import { tideFactors, tideFrequency } from './tides.ts';

export class ControlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ControlError';
  }
}

interface Constituent {
  readonly name: string;
  /** The line with the frequency, and where the nodal factor is in it. The argument follows. */
  readonly line: number;
  readonly factorAt: number;
  readonly kind: 'tidal potential' | 'boundary tide' | 'boundary flow' | 'harmonic analysis';
}

const OUTPUTS = ['NOUTE', 'NOUTV', 'NOUTM', 'NOUTGE', 'NOUTGV', 'NOUTGW', 'NOUTC', 'NOUTGC'] as const;
export type OutputName = (typeof OUTPUTS)[number];

export interface Control {
  readonly lines: readonly string[];
  /** Ends of the lines as in the file. */
  readonly newline: string;
  /** Where each named line is, from 0. */
  readonly at: Readonly<Record<string, number>>;
  readonly values: Readonly<Record<string, readonly number[]>>;
  readonly constituents: readonly Constituent[];
  /** Meteorological option without waves, and the option of the waves (the hundreds of NWS). */
  readonly wind: number;
  readonly waves: number;
  readonly timeStepS: number;
  /** Whether the ten lines that describe netCDF files are there. */
  readonly netcdf: 0 | 3 | 5;
  readonly rivers: 'none' | 'fort.15' | 'fort.20';
  /** True if there is an open boundary whose water level comes from fort.19. */
  readonly levelsFromFile: boolean;
}

/** The first values of a line, and the rest with its comment. */
function split(line: string, count: number): { cells: string[]; rest: string } | null {
  const cells: string[] = [];
  let rest = line;
  for (let k = 0; k < count; k++) {
    const m = /^[\s,]*([^\s,!/]+)/.exec(rest);
    if (!m) return null;
    cells.push(m[1]!);
    rest = rest.slice(m[0].length);
  }
  return { cells, rest };
}
const numeric = (cell: string): number => (/^[-+.\d][-+.\dEeDd]*$/.test(cell) ? Number(cell.replace(/d/i, 'e')) : NaN);

/** Lines of NWS that have a line of their own with the times of the wind. */
const hasWindLine = (wind: number, waves: number): boolean => waves > 0 || ![0, 1, 11].includes(wind);

export function readControl(text: string, mesh: Mesh): Control {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r\n|\n/);
  let i = -1;
  const fail = (why: string): ControlError => new ControlError(`line ${i + 1} of fort.15: ${why}`);
  const at: Record<string, number> = {};
  const values: Record<string, readonly number[]> = {};
  const label = (what: string): string => {
    if (++i >= lines.length) throw fail(`the file ends before ${what}`);
    return lines[i]!;
  };
  /** Reads numbers as Fortran does, which passes over blank lines. */
  const read = (name: string, count: number): number[] => {
    do label(name);
    while (lines[i]!.trim() === '');
    const cells = split(lines[i]!, count)?.cells.map(numeric);
    if (!cells || cells.some(Number.isNaN)) {
      throw fail(`${name} should be here, with ${count} ${count === 1 ? 'number' : 'numbers'}, not "${lines[i]!.trim().slice(0, 50)}". Does the mesh belong to this file?`);
    }
    at[name] = i;
    values[name] = cells;
    return cells;
  };
  const one = (name: string): number => read(name, 1)[0]!;
  const whole = (name: string): number => {
    const value = one(name);
    if (!Number.isInteger(value)) throw fail(`${name} should be a whole number, not ${value}`);
    return value;
  };

  label('RUNDES');
  label('RUNID');
  for (const name of ['NFOVER', 'NABOUT', 'NSCREEN', 'IHOT']) whole(name);
  if (whole('ICS') === 1) throw fail('ICS is 1. ADCIRC\'s vortices need a mesh in longitude and latitude, which is ICS 2 or higher');
  const im = whole('IM');
  const twoDimensional = im === 0 || im === 10 || (im >= 111111 && im <= 599999);
  if (!twoDimensional) throw fail(`IM is ${im}. Only depth-averaged runs can be prepared here`);
  const friction = whole('NOLIBF');
  const wetting = whole('NOLIFA');
  whole('NOLICA');
  whole('NOLICAT');
  const attributes = whole('NWP');
  for (let k = 0; k < attributes; k++) label('the name of a nodal attribute');
  whole('NCOR');
  whole('NTIP');
  const nws = Math.abs(whole('NWS'));
  if (nws >= 1000) throw fail(`NWS is ${nws}, with sea ice, which cannot be prepared here`);
  const [waves, wind] = [Math.floor(nws / 100), nws % 100];
  const ramps = whole('NRAMP');
  one('G');
  if (one('TAU0') === -5) read('Tau0FullDomainMin', 2);
  const timeStepS = Math.abs(one('DTDP'));
  if (!(timeStepS > 0)) throw fail('the time step is zero');
  one('STATIM');
  one('REFTIM');
  if (hasWindLine(wind, waves)) {
    // Its length depends on the option. The time step of the waves is always the last number.
    label('WTIMINC');
    const all: number[] = [];
    for (let n = 1; ; n++) {
      const v = numeric(split(lines[i]!, n)?.cells.at(-1) ?? '');
      if (Number.isNaN(v)) break;
      all.push(v);
    }
    if (all.length === 0) throw fail('WTIMINC should be here');
    at['WTIMINC'] = i;
    values['WTIMINC'] = all;
  }
  one('RNDAY');
  if (!(ramps >= 0 && ramps <= 8)) throw fail(`NRAMP is ${ramps}`);
  read('DRAMP', ramps <= 1 ? 1 : ramps + 1);
  read('A00', 3);
  read('H0', wetting >= 2 ? 4 : 1);
  read('SLAM0', 2);
  read('CF', friction === 2 ? 4 : friction === 3 ? 3 : 1);
  read('ESLM', im === 10 ? 2 : 1);
  one('CORI');

  const constituents: Constituent[] = [];
  const named = (number: number, kind: Constituent['kind'], count: number, factorAt: number): void => {
    for (let k = 0; k < number; k++) {
      const name = label(`the name of a constituent of the ${kind}`).trim().split(/[\s!]+/)[0]!;
      read(`${kind} ${name}`, count);
      constituents.push({ name, line: i, factorAt, kind });
    }
  };
  named(whole('NTIF'), 'tidal potential', 5, 3);
  const levels = whole('NBFR');
  named(levels, 'boundary tide', 3, 1);
  for (let k = 0; k < levels; k++) {
    label('the name of a boundary tide');
    for (let n = 0; n < mesh.openNodes; n++) read('EMO', 2);
  }
  one('ANGINN');
  const flow = flowNodes(mesh);
  let rivers: Control['rivers'] = 'none';
  if (flow > 0) {
    const number = whole('NFFR');
    rivers = number > 0 ? 'fort.15' : 'fort.20';
    named(Math.max(0, number), 'boundary flow', 3, 1);
    for (let k = 0; k < number; k++) {
      label('the name of a flow');
      for (let n = 0; n < flow; n++) read('QNAM', 2);
    }
  }
  const station = (output: OutputName, count: string): void => {
    read(output, 4);
    // A negative number says that the stations are in a file of their own.
    for (let k = whole(count); k > 0; k--) read('a station', 2);
  };
  station('NOUTE', 'NSTAE');
  station('NOUTV', 'NSTAV');
  if (im === 10) station('NOUTC', 'NSTAC');
  if (nws !== 0) station('NOUTM', 'NSTAM');
  read('NOUTGE', 4);
  read('NOUTGV', 4);
  if (im === 10) read('NOUTGC', 4);
  if (nws !== 0) read('NOUTGW', 4);
  named(whole('NFREQ'), 'harmonic analysis', 3, 1);
  read('THAS', 4);
  read('NHASE', 4);
  read('NHSTAR', 2);
  read('ITITER', 4);
  const last = i;
  const formats = OUTPUTS.flatMap((name) => (values[name] ? [Math.abs(values[name][0]!)] : []));
  const hot = [values['IHOT']![0]!, Math.abs(values['NHSTAR']![0]!)].map((v) => (v > 100 ? Math.floor(v / 100) : v));
  const netcdf = [...formats, ...hot].includes(5) ? 5 : [...formats, ...hot].includes(3) ? 3 : 0;
  if (netcdf) {
    for (const what of ['NCPROJ', 'NCINST', 'NCSOUR', 'NCHIST', 'NCREF', 'NCCOM', 'NCHOST', 'NCCONV', 'NCCONT', 'NCDATE']) {
      label(what);
      at[what] = i;
    }
  }
  at['end'] = netcdf ? i : last;
  return {
    lines, newline, at, values, constituents, wind, waves, timeStepS, netcdf, rivers,
    levelsFromFile: levels === 0 && mesh.openNodes > 0,
  };
}

export interface ControlEdit {
  /** When the clock of the run is zero. */
  readonly coldStart: number;
  /** All in days from the cold start. */
  readonly stormStartDays: number;
  readonly runDays: number;
  /** Where nodal factors are taken from: the middle of this period. */
  readonly end: number;
  readonly wind: 8 | 20;
  readonly windLine: string;
  readonly controlLine: string | null;
  readonly tideRampDays: number;
  readonly windRampDays: number;
  /** The track has no fix after the end of the run. */
  readonly endsWithTrack: boolean;
  readonly part: 'whole' | 'spin-up' | 'storm';
}

export interface ControlChange {
  readonly name: string;
  readonly from: string;
  readonly to: string;
  /** The constituent, if its nodal factor and argument changed. */
  readonly tide?: string;
}

/** Days to a hundred-thousandth of a second. */
export const formatDays = (days: number): string => String(Number(days.toFixed(10)));

/**
 * The length of a run. ADCIRC rounds the number of time steps down, so a length that was rounded down would
 * lose the last step. It also stops if the run is longer than the track by any amount.
 */
function formatRun(days: number, endsWithTrack: boolean): string {
  const scaled = days * 1e10;
  const near = Math.round(scaled);
  return String((Math.abs(scaled - near) < 1e-3 ? near : endsWithTrack ? Math.floor(scaled) : Math.ceil(scaled)) / 1e10);
}

const pad = (n: number): string => String(n).padStart(2, '0');

export function editControl(control: Control, edit: ControlEdit): { text: string; changes: ControlChange[]; unknownTides: string[] } {
  const lines = [...control.lines];
  const { at, values } = control;
  const changes: ControlChange[] = [];
  const unknownTides = new Set<string>();
  /** New lines to put after an old one. */
  const added = new Map<number, string[]>();

  const replace = (line: number, count: number, to: readonly string[], name: string, tide?: string): void => {
    const { cells, rest } = split(lines[line]!, count)!;
    if (cells.length === to.length && cells.every((c, k) => c === to[k] || numeric(c) === numeric(to[k]!))) return;
    lines[line] = `${to.join(' ')}${/^\s/.test(rest) || rest === '' ? rest : ` ${rest}`}`;
    changes.push({ name, from: cells.join(' '), to: to.join(' '), ...(tide ? { tide } : {}) });
  };
  const set = (name: string, ...to: (string | number)[]): void => replace(at[name]!, values[name]!.length, to.map(String), name);
  const insert = (after: string, line: string, name: string): void => {
    added.set(at[after]!, [...(added.get(at[after]!) ?? []), line]);
    changes.push({ name, from: 'no such line', to: line.split('!')[0]!.trim() });
  };

  const spinUp = edit.part === 'spin-up';
  const hot = control.netcdf === 5 ? 5 : control.netcdf === 3 ? 3 : 0;
  set('IHOT', edit.part === 'storm' ? hot * 100 + 67 : 0);
  set('NWS', control.waves * 100 + edit.wind);
  set('STATIM', 0);
  set('REFTIM', 0);

  const waveStep = control.waves > 0 && values['WTIMINC'] ? ` ${split(lines[at['WTIMINC']!]!, values['WTIMINC'].length)!.cells.at(-1)}` : '';
  const windLine = edit.windLine + waveStep;
  if (at['WTIMINC'] !== undefined) set('WTIMINC', ...windLine.split(' '));
  else insert('REFTIM', `${windLine} ! WTIMINC`, 'WTIMINC');

  const run = spinUp ? edit.stormStartDays : edit.runDays;
  set('RNDAY', formatRun(run, edit.endsWithTrack));

  // One ramp for tides from the cold start, and one for wind and pressure from the start of the storm.
  const old = values['DRAMP']!;
  const ramps = values['NRAMP']![0]!;
  const tide = formatDays(edit.tideRampDays);
  set('NRAMP', 8);
  set(
    'DRAMP',
    tide, ramps >= 2 ? old[1]! : tide, ramps >= 2 ? old[2]! : 0, ramps >= 3 ? old[3]! : tide, tide, tide,
    formatDays(edit.windRampDays), 0, formatDays(edit.stormStartDays),
  );

  const factorText = (v: number, digits: number): string => v.toFixed(digits);
  for (const c of control.constituents) {
    const all = split(lines[c.line]!, c.factorAt + 2)!.cells;
    const frequency = numeric(all[c.factorAt - (c.kind === 'tidal potential' ? 2 : 1)]!);
    if (frequency === 0) continue;
    const factors = tideFactors(c.name, edit.coldStart, edit.end);
    const known = tideFrequency(c.name);
    if (!factors || !known || Math.abs(frequency / known - 1) > 2e-4) {
      unknownTides.add(c.name);
      continue;
    }
    replace(
      c.line, c.factorAt + 2,
      [...all.slice(0, c.factorAt), factorText(factors.nodalFactor, 5), factorText(factors.argumentDeg, 3)],
      `${c.kind} ${c.name}`,
      c.name,
    );
  }

  // Output covers the storm. A spin-up writes nothing but the file to start from.
  for (const name of OUTPUTS) {
    const v = values[name];
    if (!v || v[0] === 0) continue;
    if (spinUp) set(name, 0, v[1]!, v[2]!, v[3]!);
    else set(name, v[0]!, formatDays(edit.stormStartDays), formatDays(edit.runDays), v[3]!);
  }
  if (control.wind === 0 && control.waves === 0) {
    // The stations follow their number, so new lines go before the next line that is known.
    const before = at['NOUTC'] ?? at['NOUTGE']!;
    added.set(before - 1, ['0 0 0 0 ! NOUTM, TOUTSM, TOUTFM, NSPOOLM', '0 ! NSTAM']);
    changes.push({ name: 'NOUTM', from: 'no such line', to: '0 0 0 0' }, { name: 'NSTAM', from: 'no such line', to: '0' });
    insert(at['NOUTGC'] !== undefined ? 'NOUTGC' : 'NOUTGV', '0 0 0 0 ! NOUTGW, TOUTSGW, TOUTFGW, NSPOOLGW', 'NOUTGW');
  }
  if (edit.part !== 'whole') {
    if (spinUp) set('NHSTAR', hot || 1, Math.round((run * 86_400) / control.timeStepS));
    else set('NHSTAR', 0, values['NHSTAR']![1]!);
  }

  const d = new Date(edit.coldStart);
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:00:00`;
  if (at['NCDATE'] !== undefined) {
    const line = lines[at['NCDATE']]!;
    const was = /^\s*\d{4}-\d{1,2}-\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?/.exec(line)?.[0] ?? line;
    if (was.trim() !== date) {
      lines[at['NCDATE']] = date + line.slice(was.length);
      changes.push({ name: 'NCDATE', from: was.trim(), to: date });
    }
  }
  let averagingSet = false;
  for (let k = at['end']! + 1; k < lines.length; k++) {
    const m = /(TIPStartDate\s*=\s*)(['"])([^'"]*)\2/i.exec(lines[k]!);
    if (m && /\d/.test(m[3]!) && m[3] !== date) {
      lines[k] = lines[k]!.replace(m[0], `${m[1]}${m[2]}${date}${m[2]}`);
      changes.push({ name: 'TIPStartDate', from: m[3]!, to: date });
    }
    const averaging = /(windspeed_averaging_minute\s*=\s*)(\d+)/i.exec(lines[k]!);
    if (averaging && /^\s*&nws08Control\b/i.test(lines[k]!)) {
      const to = edit.controlLine ? '10' : '1';
      if (averaging[2] !== to) changes.push({ name: 'windspeed_averaging_minute', from: averaging[2]!, to });
      lines[k] = lines[k]!.replace(averaging[0], averaging[1] + to);
      averagingSet = true;
    }
  }
  let end = lines.length;
  while (end > 0 && lines[end - 1]!.trim() === '') end--;
  lines.length = end;
  if (edit.controlLine && !averagingSet) {
    lines.push(edit.controlLine);
    changes.push({ name: 'nws08Control', from: 'no such line', to: edit.controlLine });
  }
  const text = lines.flatMap((l, k) => [l, ...(added.get(k) ?? [])]).join(control.newline) + control.newline;
  return { text, changes, unknownTides: [...unknownTides] };
}
