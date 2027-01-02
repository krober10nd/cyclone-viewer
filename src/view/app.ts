/** The viewer: opens files, draws the storm, judges observations, and fits the track to those that are kept. */
import {
  adjustToObservations,
  assessObservations,
  composeAdjustmentReport,
  compareFits,
  describeGain,
  FIT_TO,
  compareObservationSets,
  composeBestTrack,
  convertWind,
  exportGeneralizedForcing,
  exportSymmetricForcing,
  fieldMaker,
  fixesOf,
  mergeFixes,
  mergeObservations,
  PLAN,
  prepareSimulation,
  linesOfText,
  listChanges,
  readAirportReports,
  readBestTrackFile,
  readCustomFile,
  readControl,
  readInfrared,
  readMesh,
  readingName,
  readObservations,
  readSatelliteFixes,
  REPORT_UNITS,
  untilMoment,
  revertOrigin,
  writeBestTrack,
  writeCustomFile,
  type Adjustment,
  type AssessedReading,
  type AssessedSource,
  type BestTrack,
  type CustomTrack,
  type Field,
  type Difference,
  type FitTo,
  type InfraredImage,
  type Mesh,
  type Misfit,
  type Observations,
  type ObservationSet,
  type Quantity,
  type Reading,
  type SatelliteFixes,
  type Simulation,
  type StormUpdate,
  type Track,
  type Vortex,
} from '../core/index.ts';
import { windFrom } from './barbs.ts';
import { AFTER, BEFORE, CLOSED, drawScene, GRADE_COLORS, Land, legendSwatches, type Grade, type PassMark, type Scene, type StationMark } from './draw.ts';
import { KIND_NAMES, kindOf, type FileKind } from './files.ts';
import { composeProject, isProject, readProject, type OpenedFile, type Project } from './project.ts';
import { drawSeries, type PlotHits, type SeriesPoint } from './plot.ts';
import { CHANGE_CLASSES, WIND_CLASSES } from './scale.ts';
import { project, turn, zoom, type Frame, type Projection, type View } from './sphere.ts';
import { ringsOf, type Rings } from './storm.ts';
import { TOUR, type TourAction } from './tour.ts';
import { centerAt, KNOT } from './types.ts';

const HOUR = 3_600_000;
const MILE = 1852;
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const escape = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (time: number): string => new Date(time).toISOString().slice(0, 16).replace('T', ' ');
/** The page shows every wind in knots. */
const inKnots = (text: string): string => text.replace(/(\d+\.\d) m\/s/g, (_, v) => `${Math.round(Number(v) / KNOT)} knots`);
const digits = (v: number | null | undefined, n = 1): string => (v == null || Number.isNaN(v) ? '\u2013' : v.toFixed(n));

type Show = 'before' | 'after' | 'change' | 'both';
type LayerName = keyof Scene['layers'];

const S = {
  opened: [] as OpenedFile[],
  track: null as Track | null,
  stations: null as Observations | null,
  airports: null as Observations | null,
  satellites: null as SatelliteFixes | null,
  infrared: [] as InfraredImage[],
  vortex: 'symmetric' as Vortex,
  keepWind: false,
  fitTo: 'both' as FitTo,
  discard: new Set<string>(),
  assessed: [] as AssessedSource[],
  before: null as Field | null,
  after: null as Field | null,
  adjustment: null as Adjustment | null,
  /** The last fit that was made, which the next one is compared with. */
  baseline: null as { madeAt: string; vortex: Vortex; fitTo: FitTo; values: Adjustment['values']; set: ObservationSet } | null,
  update: null as (StormUpdate & { difference: Difference; madeAt: string; trackChanged: boolean }) | null,
  trackChanged: false,
  /** Fixes of the track that lie ahead, and were left out. */
  ahead: 0,
  demo: false,
  /** The choices that the adjustment was made with. */
  fitted: '',
  working: false,
  time: 0,
  first: 0,
  last: 0,
  show: 'before' as Show,
  tab: 'check' as 'check' | 'adjust' | 'run',
  mesh: null as Mesh | null,
  outline: [] as { open: boolean; places: number[] }[],
  control: null as string | null,
  /** What the user typed for the run. Empty means that the program chooses. */
  run: { track: 'after', start: '', end: '', buffer: '', spinUp: '', tideRamp: '', windRamp: '', runs: 'one' },
  selected: null as string | null,
  playing: false,
  view: { latitudeDeg: 24, longitudeDeg: -78, radius: 400 } as View,
  quick: false,
  infraredOpacity: 1,
  layers: {
    shading: true, barbs: true, isobars: true, radii: true, stations: true, airports: true, satellites: true, infrared: true, land: true, grid: true, track: true, mesh: true,
  } as Record<LayerName, boolean>,
  shut: new Set<string>(),
};

let land: Land;
let plotHits: PlotHits | null = null;
let projections: Projection[] = [];
const rings = new Map<string, Rings | null>();
let dirty = false;

const say = (message: string): void => {
  $('message').textContent = message;
};
const redraw = (): void => {
  if (dirty) return;
  dirty = true;
  requestAnimationFrame(() => {
    dirty = false;
    draw();
  });
};

// ---- What the files hold

const observed = (): ObservationSet => ({
  stations: S.stations || S.airports ? mergeObservations([S.stations, S.airports].filter((o) => o !== null)) : undefined,
  satellites: S.satellites ?? undefined,
});
const hasObservations = (): boolean => S.stations !== null || S.airports !== null || S.satellites !== null;
const choices = (): string => JSON.stringify([S.vortex, S.fitTo, S.keepWind, [...S.discard].sort(), S.opened.filter((f) => f.kind !== 'mesh' && f.kind !== 'control').map((f) => [f.name, f.text.length])]);

/** Files of these kinds add to each other. A file with the name of an earlier one takes its place. */
const ADDING: readonly FileKind[] = ['stations', 'airports', 'satellites', 'infrared'];
/** Above this, a mesh is not kept in a project. */
const LARGEST_MESH = 40_000_000;

/** Reads every file of a kind again, so that a file that cannot be read changes nothing. */
function read(kind: FileKind, files: readonly OpenedFile[]): void {
  const texts = files.filter((f) => f.kind === kind).map((f) => f.text);
  if (kind === 'track') {
    const whole = oneTrack(texts[0]!);
    const { track, removed } = untilMoment(whole, Date.now());
    if (track.fixes.length < 2) throw new SyntaxError('it lies ahead of the current time. This is a hindcast tool');
    const old = S.track;
    const same = old && track.fixes[0]!.time < old.fixes.at(-1)!.time && track.fixes.at(-1)!.time > old.fixes[0]!.time;
    if (old && !same) {
      // Another storm. What was measured in the last one says nothing about it.
      S.stations = S.airports = S.satellites = S.baseline = S.update = null;
      S.infrared = [];
      S.discard.clear();
      S.selected = null;
    }
    S.trackChanged = old !== null;
    S.ahead = removed;
    S.track = track;
    S.adjustment = null;
  } else if (kind === 'stations') S.stations = mergeObservations(texts.map(readObservations));
  else if (kind === 'airports') S.airports = mergeObservations(texts.map(readAirportReports));
  else if (kind === 'satellites') S.satellites = mergeFixes(texts.map(readSatelliteFixes));
  else if (kind === 'mesh') {
    S.mesh = readMesh(linesOfText(texts[0]!));
    const { latitudeDeg, longitudeDeg } = S.mesh;
    S.outline = S.mesh.boundaries.map((b) => ({ open: b.type === null, places: b.nodes.flatMap((n) => [latitudeDeg[n]!, longitudeDeg[n]!]) }));
  } else if (kind === 'control') S.control = texts[0]!;
  else S.infrared = [...new Map(texts.flatMap(readInfrared).map((m) => [m.time, m])).values()].sort((a, b) => a.time - b.time);
}

function open(files: readonly { name: string; text: string }[]): void {
  const problems: string[] = [];
  const project = files.find((f) => isProject(f.text));
  if (project) {
    try {
      resume(readProject(project.text));
    } catch (error) {
      problems.push(`${project.name}: ${(error as Error).message}`);
    }
  }
  const others = files.filter((f) => f !== project).map((f) => ({ ...f, kind: kindOf(f.text) }));
  // The track first, because it decides whether earlier observations still belong.
  for (const file of others.toSorted((a, b) => Number(b.kind === 'track') - Number(a.kind === 'track'))) {
    try {
      const was = S.track;
      const keep = S.opened.filter((f) => f.kind !== file.kind || (ADDING.includes(file.kind) && f.name !== file.name));
      const next = [...keep, file];
      read(file.kind, next);
      const another = file.kind === 'track' && was !== null && S.stations === null && S.airports === null && S.satellites === null;
      S.opened = (another ? next.filter((f) => !ADDING.includes(f.kind)) : next).map((f) => (f.kind === 'mesh' && f.text.length > LARGEST_MESH ? { ...f, text: '' } : f));
    } catch (error) {
      problems.push(`${file.name}: ${(error as Error).message}`);
    }
  }
  if (S.control && S.mesh) {
    try {
      readControl(S.control, S.mesh);
    } catch (error) {
      problems.push((error as Error).message);
    }
  }
  if (others.some((f) => f.kind === 'mesh' || f.kind === 'control')) S.tab = 'run';
  prepare(others.some((f) => f.kind === 'track'));
  const ahead = S.ahead > 0 && others.some((f) => f.kind === 'track') ? `. Left out ${S.ahead} ${S.ahead === 1 ? 'fix' : 'fixes'} after the current time, because this is a hindcast tool` : '';
  say(problems.length > 0 ? problems.join('. ') : files.length > 0 ? `Opened ${files.map((f) => f.name).join(', ')}${ahead}` : '');
}

// ---- Projects

const SEEN = 'cyclone-viewer-seen';
const LAST = 'cyclone-viewer-last';
/** What the browser keeps. It can refuse, and then there is nothing. */
const keep = {
  get: (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string): boolean => {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
};

function snapshot(): Project {
  const a = S.adjustment;
  return {
    name: S.track?.identity.name ?? 'storm',
    savedAt: new Date().toISOString(),
    files: S.opened,
    vortex: S.vortex,
    keepWind: S.keepWind,
    fitTo: S.fitTo,
    discard: [...S.discard],
    run: S.run,
    time: S.time,
    tab: S.tab,
    fit: a && {
      madeAt: S.baseline?.madeAt ?? new Date().toISOString(),
      choices: S.fitted,
      edits: a.track.edits,
      values: a.values,
      check: a.check,
      checkBefore: a.checkBefore,
      checkAfter: a.checkAfter,
      supported: a.supported,
      fitTo: a.fitTo,
    },
  };
}

function clear(): void {
  S.track = S.stations = S.airports = S.satellites = S.mesh = S.control = S.adjustment = S.baseline = S.update = null;
  [S.opened, S.infrared, S.outline, S.discard, S.selected, S.fitted, S.trackChanged, S.ahead] = [[], [], [], new Set(), null, '', false, 0];
  S.show = 'before';
}

function resume(p: Project): void {
  clear();
  [S.vortex, S.fitTo, S.keepWind, S.discard, S.tab] = [p.vortex, p.fitTo, p.keepWind, new Set(p.discard), p.tab as typeof S.tab];
  S.run = { ...S.run, ...p.run };
  const lost: string[] = [];
  for (const kind of ['track', ...ADDING, 'mesh', 'control'] as FileKind[]) {
    const own = p.files.filter((f) => f.kind === kind);
    if (own.length === 0) continue;
    if (own[0]!.text === '') lost.push(own[0]!.name);
    else read(kind, own);
  }
  S.opened = p.files.filter((f) => f.text !== '');
  S.trackChanged = false;
  if (p.fit && S.track) {
    const none = { sources: [], overall: p.fit.checkBefore };
    S.adjustment = {
      ...p.fit, track: { ...S.track, edits: p.fit.edits }, before: none, after: none, leftOut: [], factors: new Map(),
    } as unknown as Adjustment;
    S.fitted = p.fit.choices;
    S.baseline = { madeAt: p.fit.madeAt, vortex: p.vortex, fitTo: p.fit.fitTo, values: p.fit.values, set: observed() };
  }
  prepare(true);
  if (S.track) S.time = Math.min(S.last, Math.max(S.first, p.time));
  if (S.after) S.show = 'after';
  if (lost.length > 0) say(`Open ${lost.join(', ')} again. It was too large for the project`);
}

let saving = 0;
/** Keeps the work in this browser, a moment after the last change. The demonstration is not kept. */
function autosave(): void {
  clearTimeout(saving);
  if (!S.track || S.demo) return;
  saving = window.setTimeout(() => {
    const p = snapshot();
    // A browser keeps about 5 MB. A mesh may not fit, and can be opened again.
    if (!keep.set(LAST, composeProject(p))) keep.set(LAST, composeProject({ ...p, files: p.files.map((f) => (f.kind === 'mesh' ? { ...f, text: '' } : f)) }));
  }, 800);
}

function oneTrack(text: string): Track {
  if (!/^\s*[A-Z]{2}\s*,\s*\w{1,3}\s*,\s*\d{10}\s*,/m.test(text)) return readCustomFile(text).track;
  const { tracks } = readBestTrackFile(text);
  const best = tracks.find((t) => t.identity.technique === 'BEST') ?? tracks.toSorted((a, b) => b.fixes.length - a.fixes.length)[0];
  if (!best) throw new SyntaxError('there is no usable track in it');
  return best;
}

/** After a change of files or of the vortex. */
function prepare(moved: boolean): void {
  rings.clear();
  S.assessed = [];
  S.before = S.after = null;
  $('empty').classList.toggle('open', S.track === null);
  if (S.track) {
    const { fixes } = fixesOf(S.track);
    S.before = fieldMaker(S.vortex, { averagingMinutes: S.track.windAveragingMinutes === 10 ? 10 : 1 })(fixes);
    [S.first, S.last] = [fixes[0]!.time, fixes.at(-1)!.time];
    if (moved) {
      const middle = S.infrared[0]?.time ?? busiestTime() ?? fixes.reduce((a, b) => (b.maxWindMps > a.maxWindMps ? b : a)).time;
      S.time = Math.min(S.last, Math.max(S.first, middle));
      home();
    }
    if (hasObservations()) {
      try {
        S.assessed = assessObservations(S.track, observed(), { vortex: S.vortex });
      } catch (error) {
        say((error as Error).message);
      }
    }
  }
  setAfter();
  panels();
  redraw();
}

/** When most stations have something to say. */
function busiestTime(): number | null {
  const counts = new Map<number, number>();
  for (const r of observed().stations?.readings ?? []) {
    const k = Math.round(r.time / HOUR) * HOUR;
    counts.set(k, (counts.get(k) ?? 0) + (r.pressureHpa === null ? 0 : 1013 - Math.min(1013, r.pressureHpa)));
  }
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

function setAfter(): void {
  for (const key of rings.keys()) if (key.startsWith('after')) rings.delete(key);
  const usable = S.adjustment && S.track && JSON.parse(S.fitted || '[""]')[0] === S.vortex;
  S.after = usable ? fieldMaker(S.vortex, { averagingMinutes: S.track!.windAveragingMinutes === 10 ? 10 : 1 })(fixesOf(S.adjustment!.track).fixes) : null;
  if (!S.after) S.show = 'before';
}

// ---- Fitting, beside the page so that it stays usable

function fit(): void {
  if (!S.track || !hasObservations() || S.working) return;
  const options = { vortex: S.vortex, fitTo: S.fitTo, maxWind: S.keepWind ? ('keep' as const) : ('adjust' as const), discard: [...S.discard] };
  const made = choices();
  S.working = true;
  panels();
  const done = (result: Adjustment | string): void => {
    S.working = false;
    if (typeof result === 'string') say(result);
    else {
      const set = observed();
      const earlier = S.baseline;
      if (earlier && earlier.vortex === S.vortex && earlier.fitTo === result.fitTo) {
        const difference = compareObservationSets(earlier.set, set);
        const news = difference.added.size > 0 || difference.changed.length > 0 || difference.removed.length > 0;
        S.update = news || S.trackChanged ? { ...compareFits(earlier.values, result.values), difference, madeAt: earlier.madeAt, trackChanged: S.trackChanged } : null;
      } else S.update = null;
      S.trackChanged = false;
      S.baseline = { madeAt: new Date().toISOString(), vortex: S.vortex, fitTo: result.fitTo, values: result.values, set };
      S.adjustment = result;
      S.fitted = made;
      setAfter();
      if (S.after && tourAt < 0) S.show = window.innerWidth > 1300 ? 'both' : 'after';
      say('Fitted');
    }
    panels();
    redraw();
  };
  const here = (): void => {
    setTimeout(() => {
      try {
        done(adjustToObservations(S.track!, observed(), options));
      } catch (error) {
        done((error as Error).message);
      }
    }, 50);
  };
  try {
    const code = `${$('library').textContent}\nonmessage = ({ data }) => { try { postMessage($module('src/core/index.ts').adjustToObservations(...data)); } catch (error) { postMessage(String(error.message)); } };`;
    const address = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const worker = new Worker(address);
    const end = (): void => {
      worker.terminate();
      URL.revokeObjectURL(address);
    };
    worker.onmessage = ({ data }) => {
      end();
      done(data);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      end();
      here();
    };
    worker.postMessage([S.track, observed(), options]);
  } catch {
    here();
  }
}

// ---- The map

function home(): void {
  const { width, height } = $('map').getBoundingClientRect();
  const center = S.before ? centerAt(S.before.fixes, S.time) : null;
  S.view = center
    ? { ...center, radius: Math.min(width, height) / 2 / Math.sin((7 * Math.PI) / 180) }
    : { latitudeDeg: 22, longitudeDeg: -78, radius: Math.min(width, height) * 0.44 };
}

function frames(): Frame[] {
  const { width, height } = $('map').getBoundingClientRect();
  if (S.show !== 'both' || width < 700) return [{ left: 0, top: 0, width, height }];
  const half = Math.floor(width / 2) - 1;
  return [{ left: 0, top: 0, width: half, height }, { left: half + 2, top: 0, width: width - half - 2, height }];
}

const ringsAt = (side: 'before' | 'after'): Rings | null => {
  const field = S[side];
  const key = `${side} ${S.time}`;
  if (!rings.has(key)) {
    if (rings.size > 8) rings.clear();
    rings.set(key, field ? ringsOf(field, S.time) : null);
  }
  return rings.get(key)!;
};

const gradeOf = (source: AssessedSource | undefined, name: string): Grade => (S.discard.has(name) ? 'gone' : (source?.grade ?? 'good'));

function windAt10M(r: Reading): { knots: number; fromDeg: number } | null {
  const w = convertWind(r);
  return w && { knots: w.speedMps / KNOT, fromDeg: w.fromDeg };
}

function stationMarks(): StationMark[] {
  const all = Map.groupBy(observed().stations?.readings ?? [], (r) => r.station);
  return [...all].map(([name, list]) => {
    const r = list.reduce((a, b) => (Math.abs(b.time - S.time) < Math.abs(a.time - S.time) ? b : a));
    const now = Math.abs(r.time - S.time) <= 0.6 * HOUR;
    const wind = now ? windAt10M(r) : null;
    const source = S.assessed.find((a) => a.name === name);
    const single = readingName(name, r.time);
    const reading = source?.readings.find((x) => x.name === single);
    return {
      name,
      kind: r.onLand ? 'airport' : 'station',
      latitudeDeg: r.latitudeDeg,
      longitudeDeg: r.longitudeDeg,
      grade: S.discard.has(name) || (now && S.discard.has(single)) ? 'gone' : now && reading ? reading.grade : source ? 'good' : 'gone',
      pressureHpa: now ? r.pressureHpa : null,
      knots: wind?.knots ?? null,
      fromDeg: wind?.fromDeg ?? 0,
      selected: S.selected === name,
    };
  });
}

function passMarks(): PassMark[] {
  return S.assessed
    .filter((a) => a.satellite && a.readings.some((r) => Math.abs(r.time - S.time) <= 1.6 * HOUR))
    .map((a) => ({
      name: a.name,
      grade: gradeOf(a, a.name),
      selected: S.selected === a.name,
      arcs: (S.satellites?.passes ?? [])
        .filter((p) => a.readings.some((r) => r.time === p.time) && a.name.includes(p.type))
        .flatMap((p) => p.values)
        .flatMap((v) => (v.kind === 'radius' ? [{ thresholdKt: v.thresholdKt, quadrant: v.quadrant, radiusM: v.radiusM }] : [])),
    }));
}

function infraredNow(): InfraredImage | null {
  const near = S.infrared.reduce<InfraredImage | null>((a, b) => (!a || Math.abs(b.time - S.time) < Math.abs(a.time - S.time) ? b : a), null);
  return near && Math.abs(near.time - S.time) <= 1.6 * HOUR ? near : null;
}

function draw(): void {
  const canvas = $('canvas') as HTMLCanvasElement;
  const { width, height } = $('map').getBoundingClientRect();
  const dense = Math.min(2, window.devicePixelRatio || 1);
  const [w, h] = [Math.round(width * dense), Math.round(height * dense)];
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  const c = canvas.getContext('2d')!;
  c.setTransform(dense, 0, 0, dense, 0, 0);
  const list = frames();
  projections = list.map((f) => project(S.view, f));
  const [stations, passes, infrared] = [stationMarks(), passMarks(), infraredNow()];
  projections.forEach((p, k) => {
    const side = S.show === 'both' ? (list.length === 1 || k === 1 ? 'after' : 'before') : S.show === 'before' ? 'before' : 'after';
    const [before, after] = [S.before, S.after];
    drawScene(c, p, land, {
      layers: S.layers,
      storm: ringsAt(side),
      less: S.show === 'change' ? ringsAt('before') : null,
      color: side === 'after' ? AFTER : BEFORE,
      title: S.show === 'both' && list.length === 2 ? (side === 'after' ? 'After' : 'Before') : '',
      infrared,
      infraredOpacity: S.infraredOpacity,
      outline: S.outline,
      tracks: [
        ...(before ? [{ color: BEFORE, dashed: after !== null, fixes: before.fixes }] : []),
        ...(after && S.show !== 'before' ? [{ color: AFTER, dashed: false, fixes: after.fixes }] : []),
      ],
      stations,
      passes,
      quick: S.quick,
    });
  });
  if (list.length === 2) {
    c.fillStyle = '#fff';
    c.fillRect(list[0]!.width, 0, 2, height);
  }
  ($('slider') as HTMLInputElement).value = String(S.time);
  $('clock').textContent = S.track ? `${clock(S.time)} UTC` : '';
  legend(infrared);
  drawPlot();
  if (S.tab === 'adjust') changesNow();
  for (const b of document.querySelectorAll<HTMLButtonElement>('#show button')) {
    b.classList.toggle('on', b.dataset['v'] === S.show);
    b.disabled = b.dataset['v'] !== 'before' && !S.after;
  }
}

function legend(infrared: InfraredImage | null): void {
  const change = S.show === 'change';
  $('legend').innerHTML = S.track
    ? `<div>${change ? 'Change in wind speed, knots (after less before)' : '10-minute wind at 10 m, knots'}</div><div class="sw">${legendSwatches((change ? CHANGE_CLASSES : WIND_CLASSES).slice(change ? 0 : 1))}</div>${
        infrared && S.layers.infrared ? `<div class="small" style="margin-top:3px">Infrared ${clock(infrared.time)}, Dvorak shades</div>` : ''
      }`
    : '';
  $('legend').style.display = S.track ? '' : 'none';
}

// ---- Panels

const LAYER_GROUPS: readonly { id: string; name: string; note: () => string; layers: readonly { id: LayerName; name: string; chip: string }[] }[] = [
  { id: 'storm', name: 'Storm', note: () => S.track?.identity.name ?? '', layers: [
    { id: 'track', name: 'Track', chip: BEFORE },
    { id: 'shading', name: 'Wind speed', chip: 'linear-gradient(90deg,#3f8fd2,#15966b,#e2572b)' },
    { id: 'barbs', name: 'Wind barbs', chip: '#15966b' },
    { id: 'radii', name: 'Reach of 34, 50, 64 knots', chip: '#d99a00' },
    { id: 'isobars', name: 'Isobars, 4 or 8 hPa apart', chip: '#55556e' },
  ] },
  { id: 'seen', name: 'Observations', note: () => `${S.assessed.length}`, layers: [
    { id: 'stations', name: 'Buoys and stations', chip: '#fff' },
    { id: 'airports', name: 'Airports', chip: '#fff' },
    { id: 'satellites', name: 'Satellite winds', chip: '#e2572b' },
  ] },
  { id: 'image', name: 'Imagery', note: () => (S.infrared.length > 0 ? `${S.infrared.length} infrared` : 'none'), layers: [
    { id: 'infrared', name: 'Infrared, Dvorak shades', chip: 'linear-gradient(90deg,#3c3c3c,#a0a0a0,#000,#fff)' },
  ] },
  { id: 'earth', name: 'Earth', note: () => '', layers: [
    { id: 'mesh', name: 'Edge of the mesh', chip: CLOSED },
    { id: 'land', name: 'Land', chip: '#ecece6' },
    { id: 'grid', name: 'Latitude and longitude', chip: '#9aa5b1' },
  ] },
];

const isAirport = (name: string): boolean => S.airports?.readings.some((r) => r.station === name) ?? false;

function layersPanel(): void {
  const inLayer = (id: LayerName): AssessedSource[] =>
    S.assessed.filter((a) => (id === 'satellites' ? a.satellite : id === 'airports' ? !a.satellite && isAirport(a.name) : id === 'stations' ? !a.satellite && !isAirport(a.name) : false));
  $('layers').innerHTML = LAYER_GROUPS.map(
    (g) => `<div class="grp${S.shut.has(g.id) ? ' shut' : ''}" data-g="${g.id}"><div class="gh" role="button" tabindex="0" aria-expanded="${!S.shut.has(g.id)}"><span class="tw">&#9662;</span><b>${g.name}</b><span class="gd">${escape(g.note())}</span></div><div class="gb">${g.layers
      .map((l) => {
        const items = inLayer(l.id);
        const shut = S.shut.has(l.id);
        return `<div class="lyr"><input type="checkbox" data-layer="${l.id}" ${S.layers[l.id] ? 'checked' : ''} aria-label="Show ${l.name}"><span class="chip" style="background:${l.chip}"></span>${
          items.length > 0
            ? `<b class="ln" data-open="${l.id}" role="button" tabindex="0" aria-expanded="${!shut}">${l.name} <span class="small">${items.length} ${shut ? '&#9656;' : '&#9662;'}</span></b>`
            : `<span class="ln">${l.name}</span>`
        }${l.id === 'infrared' ? `<input type="range" id="opacity" min="0.2" max="1" step="0.05" value="${S.infraredOpacity}" aria-label="Opacity">` : ''}</div>${
          shut
            ? ''
            : items
                .map((a) => `<div class="lyr${S.discard.has(a.name) ? ' off' : ''}${S.selected === a.name ? ' cur' : ''}" style="padding-left:44px"><span class="dot ${gradeOf(a, a.name)}"></span><b class="ln" style="font-weight:normal" data-pick="${escape(a.name)}" role="button" tabindex="0">${escape(a.name)}</b></div>`)
                .join('')
        }`;
      })
      .join('')}</div></div>`,
  ).join('');
}

const plain = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** What arrived since the last fit, and after the next one whether it mattered. */
function news(): string {
  if (S.update) {
    const u = S.update;
    const names = [...u.difference.added].map(([name, n]) => `${n} from ${name}`).join(', ');
    const what = [names && `new: ${names}`, u.difference.changed.length > 0 && `${plain(u.difference.changed.length, 'value')} changed`, u.difference.removed.length > 0 && `${plain(u.difference.removed.length, 'value')} gone`, u.trackChanged && 'another version of the track'].filter(Boolean).join('; ');
    const rows = u.changes.slice(0, 4).map((c) => `<tr><td>${clock(c.time).slice(5)} ${quantityName(c.quantity)}</td><td class="b">${inUnit(c.quantity, c.from)}</td><td class="a">${inUnit(c.quantity, c.to)}</td><td>${c.score.toFixed(1)}</td></tr>`).join('');
    return `<div class="box ${u.meaningful ? 'mid' : 'ok'}"><b>${u.meaningful ? 'The new data changed the storm.' : 'The new data did not change the storm in a way that matters.'}</b> Since the fit of ${u.madeAt.slice(0, 16).replace('T', ' ')}, ${escape(what)}. ${u.meaningful ? 'At least one value moved by more than its earlier uncertainty, so a surge run is worth repeating.' : 'No value moved by more than its earlier uncertainty.'}</div>${rows ? `<table><tr><th>Largest changes</th><th class="b">last fit</th><th class="a">now</th><th title="Over the uncertainty in the last fit">&times; &plusmn;</th></tr>${rows}</table><br>` : ''}`;
  }
  if (!S.baseline || S.baseline.vortex !== S.vortex || S.baseline.fitTo !== S.fitTo || S.working) return '';
  const d = compareObservationSets(S.baseline.set, observed());
  const n = [...d.added.values()].reduce((a, b) => a + b, 0);
  if (n + d.changed.length + d.removed.length === 0 && !S.trackChanged) return '';
  const parts = [n > 0 && `${plain(n, 'new value')} from ${[...d.added.keys()].join(', ')}`, d.changed.length > 0 && `${plain(d.changed.length, 'value')} changed`, d.removed.length > 0 && `${plain(d.removed.length, 'value')} gone`, S.trackChanged && 'another version of the track'].filter(Boolean);
  return `<div class="box mid"><b>New since your last fit:</b> ${escape(parts.join('; '))}. Fit again to see whether the storm changes.</div>`;
}

const SHORT: Partial<Record<Quantity, string>> = {
  latitudeDeg: 'Latitude', longitudeDeg: 'Longitude', maxWindMps: 'Maximum wind, kt', centralPressureHpa: 'Central pressure, hPa', maxWindRadiusM: 'Radius of max. winds, nmi',
};
const quantityName = (q: Quantity): string => SHORT[q] ?? `${q.slice(10, 12)} kt ${q.slice(12, 14).toUpperCase()}, nmi`;
const inUnit = (q: Quantity, value: number): string => (value / REPORT_UNITS[q]!.factor).toFixed(q.endsWith('Deg') ? 2 : 0);

const GRADE_WORDS: Readonly<Record<Grade, string>> = { good: 'agrees', look: 'needs a look', doubtful: 'doubtful', gone: 'discarded' };

function checkPanel(): string {
  if (!S.track) return '<div class="pad">Open a track first.</div>';
  if (S.assessed.length === 0) {
    return '<div class="pad"><p>No observations yet. Open tables of buoys or stations, airport reports, or satellite fixes.</p></div>';
  }
  const count = (g: Grade): number => S.assessed.filter((a) => gradeOf(a, a.name) === g).length;
  const order: Grade[] = ['doubtful', 'look', 'good', 'gone'];
  const list = S.assessed.toSorted((a, b) => order.indexOf(gradeOf(a, a.name)) - order.indexOf(gradeOf(b, b.name)));
  const bad = S.assessed.flatMap((a) => (S.discard.has(a.name) ? [] : a.grade === 'doubtful' ? [a.name] : a.readings.filter((r) => r.grade === 'doubtful' && !S.discard.has(r.name)).map((r) => r.name)));
  return `<div class="pad">${news()}<p><b>${S.assessed.length} sources</b>: ${order.filter((g) => count(g) > 0).map((g) => `${count(g)} ${count(g) === 1 ? GRADE_WORDS[g] : { good: 'agree', look: 'need a look', doubtful: 'doubtful', gone: 'discarded' }[g]}`).join(', ')}.</p>
    <p class="small">Each is compared with the original track. It is doubtful if it differs by more than the errors of both explain. A wrong track can make a good one look doubtful, so look before you discard.</p>
    <div class="row"><button id="dropbad" ${bad.length === 0 ? 'disabled' : ''}>Discard ${bad.length || 'the'} doubtful</button><button id="useall" ${S.discard.size === 0 ? 'disabled' : ''}>Use all again</button></div></div>
    ${list
      .map((a) => {
        const g = gradeOf(a, a.name);
        const error = [a.pressureHpa === null ? '' : `${digits(a.pressureHpa)} hPa`, a.windMps === null ? '' : `${digits(a.windMps / KNOT, 0)} kt`].filter(Boolean).join('<br>');
        const some = a.readings.filter((r) => S.discard.has(r.name)).length;
        return `<div class="trow${g === 'gone' ? ' off' : ''}${S.selected === a.name ? ' cur' : ''}" data-pick="${escape(a.name)}" role="button" tabindex="0"><input type="checkbox" data-use="${escape(a.name)}" ${g === 'gone' ? '' : 'checked'} aria-label="Use ${escape(a.name)}"><span class="dot ${g}"></span><span><b>${escape(a.name)}</b> <span class="small">${GRADE_WORDS[g]}${isAirport(a.name) ? ', pressure only' : ''}${some > 0 ? `, ${some} ${some === 1 ? 'reading' : 'readings'} discarded` : ''}</span>${a.reasons.length > 0 ? `<br><span class="small">${escape(inKnots(a.reasons.join('; ')))}</span>` : ''}</span><span class="n" title="Root mean square difference from the original track">${error}</span></div>`;
      })
      .join('')}`;
}

const pair = (b: Misfit, a: Misfit): string => `<td class="b">${digits(b.pressureHpa)}</td><td class="a">${digits(a.pressureHpa)}</td><td class="b">${digits(b.windMps === null ? null : b.windMps / KNOT, 0)}</td><td class="a">${digits(a.windMps === null ? null : a.windMps / KNOT, 0)}</td>`;

const FIT_NAMES: Readonly<Record<FitTo, string>> = { both: 'Pressure and wind', pressure: 'Pressure only, wind follows', wind: 'Wind only, pressure stays' };
const FIT_NOTES: Readonly<Record<Exclude<FitTo, 'both'>, string>> = {
  pressure: 'Wind is reconstructed from the fitted pressure by the balance of the vortex. Whether that holds is debated, so measured winds are not used, and show how well it did.',
  wind: "Central pressure stays the track's. Measured pressures are not used, and show how well it did.",
};

function adjustPanel(): string {
  if (!S.track) return '<div class="pad">Open a track first.</div>';
  const a = S.after ? S.adjustment : null;
  const stale = a && S.fitted !== choices();
  const verdict = !a
    ? ''
    : a.supported === null
      ? '<div class="box mid"><b>Not checked.</b> There is only one source, so nothing was left to test the fit with.</div>'
      : a.supported
        ? '<div class="box ok"><b>The check supports this adjustment.</b> It also improves observations that were left out of the fit.</div>'
        : `<div class="box no"><b>The check does not support this adjustment.</b> Where observations were left out of the fit, ${describeGain(a)}.</div>`;
  return `<div class="pad">
    <div class="row" style="margin-bottom:8px"><label for="vortex">Vortex</label><select id="vortex"><option value="symmetric" ${S.vortex === 'symmetric' ? 'selected' : ''}>Symmetric (NWS 8)</option><option value="generalized" ${S.vortex === 'generalized' ? 'selected' : ''}>Generalized asymmetric (NWS 20)</option></select></div>
    <div class="row" style="margin-bottom:8px"><label for="fitto">Fit to</label><select id="fitto">${FIT_TO.map((v) => `<option value="${v}" ${S.fitTo === v ? 'selected' : ''}>${FIT_NAMES[v]}</option>`).join('')}</select></div>
    ${S.fitTo === 'both' ? '' : `<p class="small">${FIT_NOTES[S.fitTo]}</p>`}
    <label class="row" style="margin-bottom:8px"><input type="checkbox" id="keepwind" ${S.keepWind ? 'checked' : ''}> Leave the maximum wind as it is</label>
    <div class="row" style="margin-bottom:8px"><button id="fit" class="primary" ${S.working || !hasObservations() ? 'disabled' : ''}>${S.working ? 'Fitting&hellip;' : a ? 'Fit again' : 'Fit the track'}</button><span class="small">${S.working ? 'The generalized vortex can take half a minute.' : stale ? 'Your choices changed since this fit.' : hasObservations() ? '' : 'Open observations first.'}</span></div>
    ${news()}${verdict}</div>
    ${
      a
        ? `<div class="pad" style="padding-top:0"><table><tr><th>Left out of the fit</th><th colspan="2">hPa</th><th colspan="2">knots</th></tr>${a.check.map((k) => `<tr><td>${escape(k.name)}</td>${pair(k.before, k.after)}</tr>`).join('')}${a.check.length > 0 ? `<tr><td><b>Overall</b></td>${pair(a.checkBefore, a.checkAfter)}</tr>` : ''}</table>
      <p class="small">Error <span class="b">before</span> and <span class="a">after</span> at each source, when the track is fitted to the others.</p>
      <div id="changes"></div>
      <p class="small">The adjusted maximum wind suits this vortex. It is not an estimate of intensity.</p>
      <div class="row"><button data-save="track">Adjusted track</button><button data-save="after">fort.22 after</button><button data-save="before">fort.22 before</button><button data-save="changes">Table of changes</button></div></div>`
        : `<div class="pad"><div class="row"><button data-save="before">fort.22 of this track</button></div></div>`
    }`;
}

// ---- The run

let planned: { key: string; result: Simulation | string } | null = null;

/** The track for the run. That of the fit has been to another thread, which copies all but where it came from. */
function runTrack(): Track {
  const adjusted = S.run.track === 'after' && S.after ? S.adjustment!.track : null;
  return adjusted ? { ...adjusted, source: S.track!.source } : revertOrigin(S.track!, 'calculation');
}

function simulate(): Simulation | string {
  const key = JSON.stringify([S.run, S.vortex, S.fitted, S.after !== null, S.opened.map((f) => [f.name, f.text.length]), S.mesh?.elements]);
  if (planned?.key === key) return planned.result;
  const number = (text: string): number | undefined => (text.trim() === '' ? undefined : Number(text));
  const time = (text: string): number | undefined => {
    if (text.trim() === '') return undefined;
    const value = Date.parse(`${text.trim().replace(' ', 'T')}${/T| /.test(text.trim()) ? '' : 'T00:00'}Z`);
    if (Number.isNaN(value)) throw new SyntaxError(`"${text}" is not a time like 2019-09-05 06:00`);
    return value;
  };
  let result: Simulation | string;
  try {
    const given = {
      start: time(S.run.start), end: time(S.run.end), bufferKm: number(S.run.buffer), spinUpDays: number(S.run.spinUp),
      tideRampDays: number(S.run.tideRamp), windRampDays: number(S.run.windRamp),
    };
    const set = Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined));
    result = prepareSimulation(runTrack(), S.mesh!, S.control!, { vortex: S.vortex, runs: S.run.runs as 'one' | 'two', ...set });
  } catch (error) {
    result = (error as Error).message;
  }
  planned = { key, result };
  return result;
}

function runPanel(): string {
  const have = (ok: boolean, name: string, file: string): string => `<li>${ok ? '&#10003;' : '&#9675;'} ${ok ? name : `<b>${name}</b>`} <span class="small">${file}</span></li>`;
  const named = (kind: FileKind): string => escape(S.opened.find((f) => f.kind === kind)?.name ?? '');
  const list = `<ul class="have">${have(S.track !== null, 'Track', `${named('track')}${S.track ? (S.run.track === 'after' && S.after ? ', adjusted' : ', original') : ''}`)}${have(S.mesh !== null, 'Mesh', named('mesh') || 'open a fort.14')}${have(S.control !== null, 'Control file', named('control') || 'open a fort.15 that works with the mesh')}</ul>`;
  if (!S.track || !S.mesh || !S.control) return `<div class="pad"><p>Writes <b>fort.22</b> and <b>fort.15</b> for a run, with dates that fit the storm, the mesh and the ramps. Your own files are not changed.</p>${list}</div>`;
  const made = simulate();
  const plan = typeof made === 'string' ? null : made.plan;
  const day = 86_400_000;
  const field = (key: keyof typeof S.run, name: string, auto: string): string => `<label for="run-${key}">${name}</label><input id="run-${key}" data-run="${key}" value="${escape(S.run[key])}" placeholder="${escape(auto)}">`;
  const pick = (key: keyof typeof S.run, name: string, options: readonly (readonly [string, string])[]): string =>
    `<label for="run-${key}">${name}</label><select id="run-${key}" data-run="${key}">${options.map(([v, t]) => `<option value="${v}" ${S.run[key] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const form = `<div class="form">${S.after ? pick('track', 'Track', [['after', 'Adjusted'], ['before', 'Original']]) : ''}${pick('runs', 'Runs', [['one', 'One'], ['two', 'Spin-up, then storm']])}
    ${field('start', 'Storm starts', plan ? clock(plan.stormStart) : '')}${field('end', 'Run ends', plan ? clock(plan.end) : '')}
    ${field('buffer', 'Buffer round the mesh, km', String(PLAN.bufferKm))}${field('spinUp', 'Spin-up, days', plan ? String(plan.spinUpDays) : '')}
    ${field('tideRamp', 'Ramp of tides, days', plan ? String(plan.tideRampDays) : '')}${field('windRamp', 'Ramp of wind, days', plan ? String(plan.windRampDays) : '')}</div>`;
  if (!plan || typeof made === 'string') return `<div class="pad">${list}${form}<div class="box no">${escape(String(made))}</div></div>`;
  return `<div class="pad">${list}${form}${rampPicture(plan)}
    <table><tr><td>Run starts, calm air</td><td>${clock(plan.coldStart)}</td></tr><tr><td>Storm starts</td><td>${clock(plan.stormStart)}</td></tr><tr><td>Run ends</td><td>${clock(plan.end)}</td></tr><tr><td>Length</td><td>${((plan.end - plan.coldStart) / day).toFixed(2)} days</td></tr></table>
    <p class="small" style="margin-top:8px">${plan.reasons.map((r) => `${r[0]!.toUpperCase()}${escape(r.slice(1))}.`).join(' ')}</p>
    ${made.notices.map((n) => `<div class="box mid">${n[0]!.toUpperCase()}${escape(n.slice(1))}.</div>`).join('')}
    <div class="row">${made.files.map((f, k) => `<button data-file="${k}" ${k < 2 && made.files.length === 2 ? 'class="primary"' : ''}>${escape(f.name.replace(/^\d-/, ''))}</button>`).join('')}</div>
    ${made.hotStart ? `<p class="small">Put each pair in a folder of its own. Run the spin-up, move its ${made.hotStart} to the storm, and run that.</p>` : ''}
    <p class="small" style="margin-top:8px"><b>${made.changes.length} changes in fort.15</b></p>
    <table>${made.changes.filter((c) => !c.tide).map((c) => `<tr><td>${escape(c.name)}</td><td class="b">${escape(c.from)}</td><td class="a">${escape(c.to)}</td></tr>`).join('')}<tr><td>Tides</td><td colspan="2">factors and arguments of ${new Set(made.changes.flatMap((c) => c.tide ?? [])).size}</td></tr></table></div>`;
}

/** How the forcing grows: the ramps that ADCIRC applies. */
function rampPicture(plan: Simulation['plan']): string {
  const day = 86_400_000;
  const length = (plan.end - plan.coldStart) / day;
  const x = (d: number): string => (34 + (d / length) * 256).toFixed(1);
  const line = (from: number, ramp: number, color: string): string => {
    const points = Array.from({ length: 121 }, (_, k) => from + ((length - from) * (k / 120) ** 2));
    return `<path d="M${points.map((d) => `${x(d)},${(64 - 52 * Math.tanh((2 * (d - from)) / Math.max(1e-6, ramp))).toFixed(1)}`).join('L')}" fill="none" stroke="${color}" stroke-width="2"/>`;
  };
  const storm = plan.spinUpDays;
  return `<svg class="ramp" viewBox="0 0 300 92" role="img" aria-label="Ramps of tides and wind"><path d="M34 12H290M34 64H290" stroke="#dcdce2"/><path d="M${x(storm)} 8V68" stroke="#9a9aa0" stroke-dasharray="3 3"/>
    ${plan.spinUpDays > 0 ? line(0, plan.tideRampDays, AFTER) : ''}${line(storm, plan.windRampDays, BEFORE)}
    <g font-size="9.5" fill="#5f5f64"><text x="30" y="15" text-anchor="end">full</text><text x="30" y="67" text-anchor="end">none</text><text x="34" y="80">day 0</text><text x="${Number(x(storm)) + 4}" y="80" text-anchor="end">${storm > 0 ? `day ${storm}` : ''}</text><text x="290" y="80" text-anchor="end">${length.toFixed(1)}</text></g>
    <g font-size="10" font-weight="bold">${plan.spinUpDays > 0 ? `<text x="${x(storm * 0.3)}" y="52" fill="${AFTER}">tides</text>` : ''}<text x="${Number(x(storm)) - 5}" y="52" text-anchor="end" fill="${BEFORE}">wind</text></g></svg>`;
}

/** The storm's values at the time shown, before and after. */
function changesNow(): void {
  const box = document.getElementById('changes');
  if (!box || !S.adjustment || !S.after || !S.before) return;
  const list = S.adjustment.values;
  const times = [...new Set(list.map((v) => v.time))];
  if (times.length === 0) return;
  const time = times.reduce((a, b) => (Math.abs(b - S.time) < Math.abs(a - S.time) ? b : a));
  const rows = list.filter((v) => v.time === time);
  box.innerHTML = `<table><tr><th>${clock(time)}</th><th class="b">before</th><th class="a">after</th><th>&plusmn;</th></tr>${rows
    .map((v) => {
      const unit = REPORT_UNITS[v.quantity]!;
      const n = v.quantity.endsWith('Deg') ? 2 : 0;
      const name = quantityName(v.quantity);
      return `<tr><td>${name}</td><td class="b">${(v.from / unit.factor).toFixed(n)}</td><td class="a">${(v.to / unit.factor).toFixed(n)}</td><td>${(v.uncertainty / unit.factor).toFixed(n)}</td></tr>`;
    })
    .join('')}</table>`;
}

function panels(): void {
  layersPanel();
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tabs button')) b.classList.toggle('on', b.dataset['v'] === S.tab);
  $('panelbody').innerHTML = S.tab === 'check' ? checkPanel() : S.tab === 'adjust' ? adjustPanel() : runPanel();
  changesNow();
  const now = Date.now() - S.last < 12 * HOUR;
  $('hind').innerHTML = `<b>Hindcast</b><span class="wideonly"> to ${now ? 'now' : clock(S.last).slice(0, 10)}</span>`;
  autosave();
  const slider = $('slider') as HTMLInputElement;
  Object.assign(slider, { min: String(S.first), max: String(S.last), disabled: !S.track });
  $('time').style.display = S.track ? '' : 'none';
  plotPanel();
}

// ---- The time series of one source

function plotPanel(): void {
  const box = $('plot');
  const source = S.assessed.find((a) => a.name === S.selected);
  box.classList.toggle('open', source !== undefined);
  box.classList.toggle('short', source?.satellite ?? false);
  if (!source) return;
  const off = S.discard.has(source.name);
  const g = gradeOf(source, source.name);
  const head = `<div class="ph"><button data-step="-1" aria-label="The source before">&#9664;</button><b>${escape(source.name)}</b><button data-step="1" aria-label="The next source">&#9654;</button><span class="dot ${g}"></span><span class="small grow">${GRADE_WORDS[g]}${source.reasons.length > 0 ? `: ${escape(inKnots(source.reasons.join('; ')))}` : ''}</span><button data-toggle="${escape(source.name)}" class="${off ? 'primary' : ''}">${off ? 'Use it' : 'Discard'}</button><button data-close aria-label="Close">&#10005;</button></div>`;
  if (source.satellite) {
    const rows = source.readings.flatMap((r) => passRows(r));
    box.innerHTML = `${head}<div class="scroll">${passSteps(source)}<table><tr><th>Wind at the distance seen, knots</th><th>observed</th><th class="b">before</th><th class="a">after</th></tr>${rows.join('')}</table></div>`;
  } else {
    box.innerHTML = `${head}<div class="small"><span class="b">&#9135;&#9135; before</span>&ensp;${S.after ? '<span class="a">&#9135;&#9135; after</span>&ensp;' : ''}&#9679; observed, gray where not used. Click a point to discard it or use it again, or anywhere else to go to that time.</div><div id="steps" class="steps"></div><canvas id="series"></canvas>`;
  }
  drawPlot();
}

/** How the observed wind of the time shown was made comparable, and the comparison. */
function windSteps(readings: readonly Reading[]): string {
  const r = readings.reduce((a, b) => (Math.abs(b.time - S.time) < Math.abs(a.time - S.time) ? b : a));
  const at = (field: Field | null) => field?.at(r.time, r) ?? null;
  const [b, a] = [at(S.before), at(S.after)];
  const knots = (v: ReturnType<typeof at>): string => (v ? digits(Math.hypot(v.eastMps, v.northMps) / KNOT, 0) : '\u2013');
  const card = (top: string, main: string, note: string, kind = ''): string => `<div class="step ${kind}"><span>${top}</span><b>${main}</b><span>${note}</span></div>`;
  const arrow = '<i aria-hidden="true">&#8594;</i>';
  const w = convertWind(r);
  const time = `<div class="when">${clock(r.time).slice(5).replace(' ', '<br>')}</div>`;
  const pressure = r.pressureHpa === null ? '' : card(S.fitTo === 'wind' ? 'Pressure, not fitted' : 'Pressure at sea level', `${digits(r.pressureHpa)} hPa`, `<em class="b">${digits(b?.pressureHpa)}</em>${S.after ? ` <em class="a">${digits(a?.pressureHpa)}</em>` : ''}`, 'end');
  if (!w) return `${time}${card('Wind', 'none', 'not measured, or left out')}${pressure}`;
  const height = w.heightM === null ? card('Height', '?', 'not known, so not used')
    : readings[0]!.onLand ? card('Height', '&times; 1.00', `${w.heightM} m already`)
      : card(`Height ${w.heightM} m to 10 m`, `&times; ${w.heightFactor.toFixed(2)}`, w.heightM === 10 ? 'no change' : w.heightFactor > 1 ? 'wind is stronger higher up' : 'wind is weaker lower down');
  const period = w.averagingMinutes === null ? 'Averaging not stated' : `${w.averagingMinutes}-minute ${w.highest ? 'highest' : 'mean'} to 10`;
  const aside = (w.unused !== null && w.heightM !== null) || S.fitTo === 'pressure';
  const averaging = card(period, `&times; ${w.averagingFactor.toFixed(2)}`, w.highest ? 'the highest is above the mean' : w.averagingMinutes === null ? 'taken as a mean' : 'means are not scaled');
  return `${time}${card('Wind as measured', `${digits(w.measuredMps / KNOT, 0)} kt`, `from ${String(Math.round(w.fromDeg)).padStart(3, '0')}&deg;`)}${arrow}${height}${arrow}${averaging}${arrow}` +
    `${card(aside ? 'Shown, not fitted' : 'Compared', `${digits(w.speedMps / KNOT, 0)} kt`, r.onLand ? 'land slows the wind' : `<em class="b">${knots(b)}</em>${S.after ? ` <em class="a">${knots(a)}</em>` : ''}`, 'end')}${pressure}`;
}

/** The same for a satellite pass. */
function passSteps(source: AssessedSource): string {
  const sensors = new Map((S.satellites?.passes ?? []).filter((p) => source.name.includes(p.type) && source.readings.some((r) => r.time === p.time)).map((p) => [p.type, p.sensor]));
  return [...sensors].map(([type, s]) => `<p class="small"><b>${type}, ${escape(s.name)}.</b> Already at 10 m, so there is no change for height. ${
    s.averagingMinutes === 1
      ? "Its winds stand for the highest 1-minute average, as in warnings. The vortex's 10-minute wind is divided by 0.8928, ADCIRC's own factor, before they are compared."
      : `Its winds are averages over about ${Math.round(s.footprintM / 1000)} km, and are compared with the vortex's 10-minute wind without change.`
  }</p>`).join('');
}

/** What a pass saw, and what the vortex has at the same distance. */
function passRows(reading: AssessedReading): string[] {
  const passes = (S.satellites?.passes ?? []).filter((p) => p.time === reading.time && S.selected!.includes(p.type));
  const quadrants = ['northeast', 'southeast', 'southwest', 'northwest'];
  return passes.flatMap((p) => {
    const factor = p.sensor.averagingMinutes === 1 ? 1 / 0.8928 : 1;
    const strongest = (field: Field | null, quadrant: number, radiusM: number): string => {
      const center = field && centerAt(field.fixes, p.time);
      if (!field || !center) return '\u2013';
      const speeds = [0, 1, 2, 3, 4].map((k) => {
        const a = ((quadrant * 90 + k * 22.5) * Math.PI) / 180;
        const v = field.at(p.time, {
          latitudeDeg: center.latitudeDeg + (radiusM * Math.cos(a)) / 111_319,
          longitudeDeg: center.longitudeDeg + (radiusM * Math.sin(a)) / 111_319 / Math.cos((center.latitudeDeg * Math.PI) / 180),
        });
        return v ? Math.hypot(v.eastMps, v.northMps) : NaN;
      });
      return digits((Math.max(...speeds) * factor) / KNOT, 0);
    };
    return p.values.flatMap((v) =>
      v.kind === 'radius'
        ? [`<tr><td>${p.type} ${clock(p.time).slice(11)}, ${quadrants[v.quadrant]}, ${Math.round(v.radiusM / MILE)} nautical miles</td><td>${v.thresholdKt}</td><td class="b">${strongest(S.before, v.quadrant, v.radiusM)}</td><td class="a">${strongest(S.after, v.quadrant, v.radiusM)}</td></tr>`]
        : [`<tr><td>${p.type} ${clock(p.time).slice(11)}, ${v.kind === 'max-wind' ? 'strongest wind' : 'its distance, nautical miles'}</td><td>${v.kind === 'max-wind' ? Math.round(v.speedMps / KNOT) : Math.round(v.radiusM / MILE)}</td><td></td><td></td></tr>`],
    );
  });
}

function drawPlot(): void {
  const canvas = document.getElementById('series') as HTMLCanvasElement | null;
  const source = S.assessed.find((a) => a.name === S.selected);
  if (!canvas || !source || !S.before) return;
  const readings = (observed().stations?.readings ?? []).filter((r) => r.station === source.name);
  const place = readings[0]!;
  $('steps').innerHTML = windSteps(readings);
  const graded = new Map(source.readings.map((r) => [r.name, r.grade]));
  const from = Math.max(S.first, Math.min(...readings.map((r) => r.time)) - 2 * HOUR);
  const to = Math.min(S.last, Math.max(...readings.map((r) => r.time)) + 2 * HOUR);
  const modeled = (field: Field): SeriesPoint[] => {
    const points: SeriesPoint[] = [];
    for (let t = Math.ceil(from / HOUR) * HOUR; t <= to; t += HOUR / 2) {
      const v = field.at(t, place);
      if (v) points.push({ time: t, hpa: v.pressureHpa, knots: Math.hypot(v.eastMps, v.northMps) / KNOT, fromDeg: windFrom(v.eastMps, v.northMps) });
    }
    return points;
  };
  const { width, height } = canvas.getBoundingClientRect();
  const dense = Math.min(2, window.devicePixelRatio || 1);
  Object.assign(canvas, { width: Math.round(width * dense), height: Math.round(height * dense) });
  const c = canvas.getContext('2d')!;
  c.setTransform(dense, 0, 0, dense, 0, 0);
  plotHits = drawSeries(c, width, height, {
    seen: readings.filter((r) => r.time >= from && r.time <= to).map((r) => {
      const wind = windAt10M(r);
      const name = readingName(r.station, r.time);
      return {
        name, time: r.time, hpa: r.pressureHpa, knots: wind?.knots ?? null, fromDeg: wind?.fromDeg ?? null, rawKnots: r.wind ? r.wind.speedMps / KNOT : null,
        grade: S.discard.has(source.name) || S.discard.has(name) ? 'gone' : (graded.get(name) ?? 'unused'),
      };
    }),
    before: modeled(S.before),
    after: S.after ? modeled(S.after) : null,
    southern: place.latitudeDeg < 0,
    windAside: place.onLand ? 'land' : S.fitTo === 'pressure' ? 'not fitted' : null,
    pressureAside: S.fitTo === 'wind',
  }, S.time);
}

// ---- What the user does

function toggle(name: string): void {
  if (!S.discard.delete(name)) S.discard.add(name);
  panels();
  redraw();
}

function pick(name: string | null): void {
  S.selected = name;
  const source = S.assessed.find((a) => a.name === name);
  if (source?.satellite) S.time = source.readings[0]!.time;
  document.body.classList.remove('showleft', 'showright');
  panels();
  if (source) uncover(source);
  redraw();
}

/** Turns the earth if the plot, or the edge of the map, hides what it is about. */
function uncover(source: AssessedSource): void {
  const mark = stationMarks().find((m) => m.name === source.name);
  const place = mark ?? (S.before && centerAt(S.before.fixes, S.time));
  const p = project(S.view, frames()[0]!);
  if (!place) return;
  const [x, y, front] = p.toScreen(place.latitudeDeg, place.longitudeDeg);
  const top = $('plot').offsetTop;
  const { left, width } = p.frame;
  if (front && y > 40 && y < top - 30 && x > left + 30 && x < left + width - 30) return;
  S.view = { ...S.view, latitudeDeg: place.latitudeDeg, longitudeDeg: place.longitudeDeg };
  const middle: [number, number] = [left + width / 2, p.frame.height / 2];
  S.view = turn(project(S.view, p.frame), middle, [middle[0], Math.max(60, top * 0.55)]);
}

function give(file: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function save(what: string): void {
  const name = (S.track?.identity.name ?? 'track').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  try {
    const adjusted = S.adjustment?.track ?? null;
    const source = what === 'before' ? revertOrigin(S.track!, 'calculation') : adjusted!;
    // The track went to another thread and back, and its source is the same as that of the original.
    const track: Track = { ...source, source: S.track!.source };
    if (what === 'changes') give(`${name}-changes.csv`, composeAdjustmentReport(S.adjustment!));
    else if (what === 'track') {
      if (track.kind === 'custom') give(`${name}-adjusted.csv`, writeCustomFile(track as CustomTrack));
      else give(`${name}-adjusted.dat`, track.source ? writeBestTrack(track as BestTrack).text : composeBestTrack(track).text);
    } else {
      const forcing = S.vortex === 'generalized' ? exportGeneralizedForcing(track) : exportSymmetricForcing(track);
      give(`${name}-${what}-fort.22`, forcing.text);
      say(`In fort.15: NWS ${S.vortex === 'generalized' ? 20 : 8}, wind line "${forcing.windLine}", ${forcing.runDays} days. ${forcing.notices.length > 0 ? `${forcing.notices.length} notices: ${forcing.notices[0]!.message}` : ''}`);
      return;
    }
    say(what === 'track' ? `Saved ${listChanges(track).length} changed values` : 'Saved');
  } catch (error) {
    say((error as Error).message);
  }
}

function pressed(event: Event): void {
  const t = (event.target as HTMLElement).closest<HTMLElement>('[data-layer],[data-open],[data-pick],[data-use],[data-toggle],[data-step],[data-close],[data-save],[data-file],.gh,button');
  if (!t) return;
  const d = t.dataset;
  if (d['layer']) {
    const id = d['layer'] as LayerName;
    S.layers[id] = (t as HTMLInputElement).checked;
    redraw();
  } else if (d['use'] !== undefined) {
    event.stopPropagation();
    toggle(d['use']!);
  } else if (d['open']) {
    if (!S.shut.delete(d['open'])) S.shut.add(d['open']);
    layersPanel();
  } else if (d['pick'] !== undefined) pick(d['pick']!);
  else if (d['toggle'] !== undefined) toggle(d['toggle']!);
  else if (d['step']) {
    const k = S.assessed.findIndex((a) => a.name === S.selected);
    pick(S.assessed[(k + Number(d['step']) + S.assessed.length) % S.assessed.length]!.name);
  } else if (d['close'] !== undefined) pick(null);
  else if (d['file']) {
    const made = simulate();
    if (typeof made === 'string') return;
    const f = made.files[Number(d['file'])]!;
    give(f.name.replace('/', '-'), f.text);
    say(`Saved ${f.name}`);
  } else if (d['save']) save(d['save']);
  else if (t.classList.contains('gh')) {
    const id = t.parentElement!.dataset['g']!;
    if (!S.shut.delete(id)) S.shut.add(id);
    layersPanel();
  } else if (t.id === 'dropbad') {
    for (const a of S.assessed) {
      if (a.grade === 'doubtful') S.discard.add(a.name);
      else for (const r of a.readings) if (r.grade === 'doubtful') S.discard.add(r.name);
    }
    panels();
    redraw();
  } else if (t.id === 'useall') {
    S.discard.clear();
    panels();
    redraw();
  } else if (t.id === 'fit') fit();
}

function listen(): void {
  const canvas = $('canvas');
  const pointers = new Map<number, [number, number]>();
  let travelled = 0;
  let calm = 0;
  const at = (e: MouseEvent): [number, number] => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  const over = (x: number): Projection => projections.find((p) => x < p.frame.left + p.frame.width) ?? projections[0]!;
  const limits = [120, 400_000] as const;
  const moving = (): void => {
    S.quick = true;
    clearTimeout(calm);
    calm = window.setTimeout(() => {
      S.quick = false;
      redraw();
    }, 160);
    redraw();
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, at(e));
    if (pointers.size === 1) travelled = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    const now = at(e);
    const was = pointers.get(e.pointerId);
    if (!was) return hover(now);
    const others = [...pointers].filter(([id]) => id !== e.pointerId).map(([, v]) => v);
    if (others.length === 0) S.view = turn(over(was[0]), was, now);
    else {
      const o = others[0]!;
      const reach = (v: [number, number]): number => Math.hypot(v[0] - o[0], v[1] - o[1]);
      S.view = zoom(over(o[0]), reach(now) / Math.max(1, reach(was)), [(now[0] + o[0]) / 2, (now[1] + o[1]) / 2], limits);
    }
    projections = frames().map((f) => project(S.view, f));
    travelled += Math.hypot(now[0] - was[0], now[1] - was[1]);
    pointers.set(e.pointerId, now);
    moving();
  });
  const up = (e: PointerEvent): void => {
    const was = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (was && e.type === 'pointerup' && pointers.size === 0 && travelled < 6) click(was);
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const place = at(e);
    S.view = zoom(over(place[0]), Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016)), place, limits);
    projections = frames().map((f) => project(S.view, f));
    moving();
  }, { passive: false });

  const click = ([x, y]: [number, number]): void => {
    const p = over(x);
    const near = stationMarks()
      .filter((s) => S.layers[s.kind === 'airport' ? 'airports' : 'stations'])
      .map((s) => ({ s, q: p.toScreen(s.latitudeDeg, s.longitudeDeg) }))
      .map(({ s, q }) => ({ name: s.name, d: q[2] ? Math.hypot(q[0] - x, q[1] - y) : Infinity }))
      .sort((a, b) => a.d - b.d)[0];
    if (near && near.d < 24) return pick(near.name);
    const center = S.before && centerAt(S.before.fixes, S.time);
    const place = p.toPlace(x, y);
    if (center && place && S.layers.satellites) {
      const east = (place.longitudeDeg - center.longitudeDeg) * 111_319 * Math.cos((center.latitudeDeg * Math.PI) / 180);
      const north = (place.latitudeDeg - center.latitudeDeg) * 111_319;
      const quadrant = Math.floor((((Math.atan2(east, north) * 180) / Math.PI + 360) % 360) / 90);
      const perPixel = 6_378_206 / p.view.radius;
      const arc = passMarks().find((m) => m.arcs.some((a) => a.quadrant === quadrant && Math.abs(a.radiusM - Math.hypot(east, north)) < 12 * perPixel));
      if (arc) return pick(arc.name);
    }
    if (S.selected) pick(null);
  };
  const hover = ([x, y]: [number, number]): void => {
    const place = over(x)?.toPlace(x, y);
    $('where').textContent = place ? `${Math.abs(place.latitudeDeg).toFixed(2)}\u00b0${place.latitudeDeg < 0 ? 'S' : 'N'} ${Math.abs(place.longitudeDeg).toFixed(2)}\u00b0${place.longitudeDeg < 0 ? 'W' : 'E'}` : '';
    const text = (r: Rings | null): string => {
      const v = place && r?.sample(place);
      return v && !Number.isNaN(v.knots) ? `${Math.round(v.knots)} kt, ${v.hpa.toFixed(1)} hPa` : '';
    };
    const [b, a] = [text(ringsAt('before')), S.after ? text(ringsAt('after')) : ''];
    $('here').textContent = b ? `${a ? 'before ' : ''}${b}${a ? `, after ${a}` : ''}` : '';
  };

  const slider = $('slider') as HTMLInputElement;
  slider.addEventListener('input', () => {
    S.time = Math.round(Number(slider.value) / 600_000) * 600_000;
    S.time = Math.min(S.last, Math.max(S.first, S.time));
    redraw();
  });
  let before = 0;
  const step = (stamp: number): void => {
    if (!S.playing) return;
    const speed = Number(($('speed') as HTMLSelectElement).value);
    // Three hours of storm in a second, at the usual speed.
    S.time += Math.min(100, stamp - before) * 0.001 * 3 * HOUR * speed;
    before = stamp;
    if (S.time >= S.last) {
      S.time = S.last;
      play(false);
    }
    S.quick = S.playing;
    draw();
    if (S.playing) requestAnimationFrame(step);
  };
  const play = (on: boolean): void => {
    S.playing = on && S.track !== null;
    if (S.playing && S.time >= S.last) S.time = S.first;
    $('play').innerHTML = S.playing ? '&#10074;&#10074;' : '&#9654;';
    $('play').setAttribute('aria-label', S.playing ? 'Stop' : 'Play');
    if (S.playing) requestAnimationFrame((t) => {
      before = t;
      step(t);
    });
    else {
      S.quick = false;
      redraw();
    }
  };
  $('play').addEventListener('click', () => play(!S.playing));

  document.addEventListener('click', pressed);
  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.matches('[role=button]') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      t.click();
      return;
    }
    if (t.matches('input, select, button')) return;
    if (e.key === ' ') {
      e.preventDefault();
      play(!S.playing);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      S.time = Math.min(S.last, Math.max(S.first, (Math.round(S.time / HOUR) + (e.key === 'ArrowLeft' ? -1 : 1)) * HOUR));
      redraw();
    } else if (e.key === 'Escape') pick(null);
    else if (e.key === 'd' && S.selected) toggle(S.selected);
  });
  $('plot').addEventListener('click', (e) => {
    const canvasHit = e.target as HTMLElement;
    if (canvasHit.id !== 'series' || !plotHits) return;
    const box = canvasHit.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    const name = plotHits.readingAt(x, y);
    if (name && !S.discard.has(S.selected!)) toggle(name);
    else {
      S.time = Math.round(plotHits.timeAt(x) / 600_000) * 600_000;
      redraw();
    }
  });
  $('show').addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).dataset['v'];
    if (v) S.show = v as Show;
    redraw();
  });
  $('tabs').addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset['v'];
    if (v) S.tab = v as typeof S.tab;
    panels();
  });
  document.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'vortex') {
      S.vortex = t.value as Vortex;
      prepare(false);
    } else if (t.dataset['run']) {
      S.run = { ...S.run, [t.dataset['run']!]: t.value };
      panels();
    } else if (t.id === 'fitto') {
      S.fitTo = t.value as FitTo;
      panels();
    } else if (t.id === 'keepwind') {
      S.keepWind = t.checked;
      panels();
    }
  });
  document.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'opacity') {
      S.infraredOpacity = Number(t.value);
      redraw();
    }
  });
  const narrow = window.matchMedia('(max-width:900px)');
  $('menu').addEventListener('click', () => {
    document.body.classList.toggle(narrow.matches ? 'showleft' : 'noleft');
    document.body.classList.remove('showright');
    redraw();
  });
  $('panel').addEventListener('click', () => {
    document.body.classList.toggle('showright');
    document.body.classList.remove('showleft');
  });
  const file = $('file') as HTMLInputElement;
  const choose = (): void => file.click();
  $('open').addEventListener('click', choose);
  $('openfirst').addEventListener('click', choose);
  const take = async (list: Iterable<File>): Promise<void> => {
    const files = await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() })));
    if (files.length === 0) return;
    // A file of one's own ends the demonstration.
    if (S.demo && tourAt >= 0) endTour();
    if (S.demo) {
      S.demo = false;
      if (files.some((f) => isProject(f.text) || kindOf(f.text) === 'track')) clear();
    }
    open(files);
  };
  file.addEventListener('change', async () => {
    await take(file.files ?? []);
    file.value = '';
  });
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    $('drop').classList.add('open');
  });
  window.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) $('drop').classList.remove('open');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    $('drop').classList.remove('open');
    void take(e.dataTransfer?.files ?? []);
  });
  new ResizeObserver(redraw).observe($('map'));
}

// ---- The first time, and the demonstration

const welcome = (): HTMLDialogElement => $('welcome') as HTMLDialogElement;

function greet(): void {
  const last = keep.get(LAST);
  let p: Project | null = null;
  try {
    p = last ? readProject(last) : null;
  } catch {
    // What the browser kept cannot be read, so there is nothing to go on with.
  }
  const resumable = p && (!S.track || S.demo) ? p : null;
  $('continue').style.display = resumable ? '' : 'none';
  if (resumable) $('continue').innerHTML = `Continue with ${escape(resumable.name)}<br><span class="small">saved here ${resumable.savedAt.slice(0, 16).replace('T', ' ')} UTC</span>`;
  if (!welcome().open) welcome().showModal();
}

/** Which card of the demonstration is shown, or -1. */
let tourAt = -1;
let own: Project | null = null;

function startTour(): void {
  own = S.track && !S.demo ? snapshot() : null;
  welcome().close();
  clear();
  S.demo = true;
  [S.vortex, S.fitTo, S.keepWind, S.tab] = ['symmetric', 'both', false, 'check'];
  open(JSON.parse($('demo').textContent!) as { name: string; text: string }[]);
  S.tab = 'check';
  fit();
  tour(0);
}

function endTour(): void {
  tourAt = -1;
  $('tour').classList.remove('open');
  document.querySelector('.pointed')?.classList.remove('pointed');
  document.body.classList.remove('showright');
  if (own) {
    S.demo = false;
    resume(own);
    own = null;
    say('The demonstration is over. This is your own storm again');
  } else say('Still the demonstration storm. Open your own files at any time');
}

const ACTIONS: Readonly<Record<TourAction, () => void>> = {
  overview: () => {
    [S.tab, S.show] = ['check', 'before'];
    S.time = Date.UTC(2019, 8, 6, 12);
    home();
    pick(null);
  },
  station: () => {
    S.show = 'before';
    pick('41025');
  },
  check: () => {
    S.tab = 'check';
    pick(null);
    document.body.classList.add('showright');
  },
  fit: () => {
    S.tab = 'adjust';
    if (S.after) S.show = 'after';
    pick(null);
    document.body.classList.add('showright');
  },
  change: () => {
    home();
    if (S.after) S.show = 'change';
    pick(null);
  },
  run: () => {
    S.tab = 'run';
    if (S.after) S.show = 'after';
    pick(null);
    document.body.classList.add('showright');
  },
  save: () => pick(null),
};

function tour(to: number): void {
  if (to < 0 || to >= TOUR.length) return endTour();
  tourAt = to;
  const t = TOUR[tourAt]!;
  ACTIONS[t.action]();
  document.querySelector('.pointed')?.classList.remove('pointed');
  document.querySelector(t.target)?.classList.add('pointed');
  const last = tourAt === TOUR.length - 1;
  $('tour').innerHTML = `<div class="row"><span class="small grow">Demonstration, ${tourAt + 1} of ${TOUR.length}</span><button data-tour="end" aria-label="End the demonstration">&#10005;</button></div><b>${t.title}</b><p>${t.text}</p>${t.task ? `<p class="task">Try it: ${t.task}</p>` : ''}<div class="row"><button data-tour="${tourAt - 1}" ${tourAt === 0 ? 'disabled' : ''}>Back</button><span class="grow"></span><button class="primary" data-tour="${last ? 'end' : tourAt + 1}">${last ? 'Finish' : 'Next'}</button></div>`;
  $('tour').className = `glass open at-${t.action}`;
  panels();
  redraw();
}

function saveProject(): void {
  if (!S.track) return say('There is no storm to save yet');
  const p = snapshot();
  give(`${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.cyclone.json`, composeProject(p));
  const large = p.files.filter((f) => f.text === '');
  say(large.length > 0 ? `Saved. ${large[0]!.name} is too large for a project, and must be opened again` : 'Saved the project. Open it to go on from here');
}

export function start(): void {
  land = new Land($('coast').textContent!);
  const given = JSON.parse($('start').textContent!) as { files: { name: string; text: string }[]; vortex: Vortex; discard: string[] };
  S.vortex = given.vortex;
  S.discard = new Set(given.discard);
  listen();
  $('help').addEventListener('click', greet);
  $('save').addEventListener('click', saveProject);
  $('welcome').addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-welcome]');
    if (!t) return;
    const what = t.dataset['welcome'];
    welcome().close();
    if (what === 'demo') startTour();
    else if (what === 'open') $('file').click();
    else if (what === 'continue') {
      S.demo = false;
      resume(readProject(keep.get(LAST)!));
    }
  });
  $('welcome').addEventListener('close', () => keep.set(SEEN, '1'));
  $('tour').addEventListener('click', (e) => {
    const to = (e.target as HTMLElement).closest<HTMLElement>('[data-tour]')?.dataset['tour'];
    if (to !== undefined) tour(to === 'end' ? -1 : Number(to));
  });
  home();
  open(given.files);
  if (S.track && hasObservations()) fit();
  // The first time here, or with work that can be continued.
  if (!keep.get(SEEN) || (!S.track && keep.get(LAST))) greet();
  // For tests and for the curious.
  Object.assign(window, { viewer: { S, draw, pick, toggle, fit, open, snapshot, startTour, composeProject, kinds: KIND_NAMES, grades: GRADE_COLORS, projections: () => projections } });
}
