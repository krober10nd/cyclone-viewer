/** The viewer: opens files, draws the storm, judges observations, and fits the track to those that are kept. */
import {
  adjustToObservations,
  allValues,
  assessObservations,
  composeAdjustmentReport,
  composeBestTrack,
  continuousLongitudes,
  exportGeneralizedForcing,
  exportSymmetricForcing,
  factorTo10M,
  fieldMaker,
  joinObservations,
  listChanges,
  RADIUS_QUANTITIES,
  readAirportReports,
  readBestTrackFile,
  readCustomFile,
  readInfrared,
  readingName,
  readObservations,
  readSatelliteFixes,
  REPORT_UNITS,
  revertOrigin,
  writeBestTrack,
  writeCustomFile,
  type Adjustment,
  type AssessedReading,
  type AssessedSource,
  type BestTrack,
  type CustomTrack,
  type Field,
  type GeneralizedFix,
  type InfraredImage,
  type Misfit,
  type Observations,
  type ObservationSet,
  type Quantity,
  type Reading,
  type SatelliteFixes,
  type Track,
  type Vortex,
} from '../core/index.ts';
import { windFrom } from './barbs.ts';
import { AFTER, BEFORE, drawScene, GRADE_COLORS, Land, legendSwatches, type Grade, type PassMark, type Scene, type StationMark } from './draw.ts';
import { KIND_NAMES, kindOf, type FileKind } from './files.ts';
import { drawSeries, type PlotHits, type SeriesPoint } from './plot.ts';
import { CHANGE_CLASSES, WIND_CLASSES } from './scale.ts';
import { project, turn, zoom, type Frame, type Projection, type View } from './sphere.ts';
import { ringsOf, type Rings } from './storm.ts';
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

interface Opened {
  readonly name: string;
  readonly kind: FileKind;
  readonly text: string;
}

const S = {
  opened: [] as Opened[],
  track: null as Track | null,
  stations: null as Observations | null,
  airports: null as Observations | null,
  satellites: null as SatelliteFixes | null,
  infrared: [] as InfraredImage[],
  vortex: 'symmetric' as Vortex,
  keepWind: false,
  discard: new Set<string>(),
  assessed: [] as AssessedSource[],
  before: null as Field | null,
  after: null as Field | null,
  adjustment: null as Adjustment | null,
  /** The choices that the adjustment was made with. */
  fitted: '',
  working: false,
  time: 0,
  first: 0,
  last: 0,
  show: 'before' as Show,
  tab: 'check' as 'check' | 'adjust',
  selected: null as string | null,
  playing: false,
  view: { latitudeDeg: 24, longitudeDeg: -78, radius: 400 } as View,
  quick: false,
  infraredOpacity: 1,
  layers: {
    shading: true, barbs: true, isobars: true, radii: true, stations: true, airports: true, satellites: true, infrared: true, land: true, grid: true, track: true,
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
  stations: S.stations && S.airports ? joinObservations([S.stations, S.airports]) : (S.stations ?? S.airports ?? undefined),
  satellites: S.satellites ?? undefined,
});
const hasObservations = (): boolean => S.stations !== null || S.airports !== null || S.satellites !== null;
const choices = (): string => JSON.stringify([S.vortex, S.keepWind, [...S.discard].sort(), S.opened.map((f) => f.name)]);

function fixesOf(track: Track): GeneralizedFix[] {
  const values = allValues(track);
  const hourly = track.fixes.flatMap((f, i) => (f.time % HOUR === 0 ? [i] : []));
  const places = continuousLongitudes(hourly.map((i) => ({ latitudeDeg: values[i]!.latitudeDeg!, longitudeDeg: values[i]!.longitudeDeg! })));
  return hourly.map((i, k) => ({
    ...places[k]!,
    time: track.fixes[i]!.time,
    maxWindMps: values[i]!.maxWindMps ?? NaN,
    centralPressureHpa: values[i]!.centralPressureHpa !== null && values[i]!.centralPressureHpa! < 1013 ? values[i]!.centralPressureHpa! : NaN,
    maxWindRadiusM: values[i]!.maxWindRadiusM ?? NaN,
    radiiM: RADIUS_QUANTITIES.map((q) => values[i]![q] ?? 0),
  }));
}

function open(files: readonly { name: string; text: string }[]): void {
  const problems: string[] = [];
  for (const { name, text } of files) {
    const kind = kindOf(text);
    try {
      if (kind === 'track') {
        S.track = oneTrack(text);
        S.adjustment = null;
      } else if (kind === 'stations') S.stations = readObservations(text);
      else if (kind === 'airports') S.airports = readAirportReports(text);
      else if (kind === 'satellites') S.satellites = readSatelliteFixes(text);
      else S.infrared = readInfrared(text);
      S.opened = [...S.opened.filter((f) => f.kind !== kind), { name, kind, text }];
    } catch (error) {
      problems.push(`${name}: ${(error as Error).message}`);
    }
  }
  prepare(true);
  say(problems.length > 0 ? problems.join('. ') : files.length > 0 ? `Opened ${files.map((f) => f.name).join(', ')}` : '');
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
    const fixes = fixesOf(S.track);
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
  S.after = usable ? fieldMaker(S.vortex, { averagingMinutes: S.track!.windAveragingMinutes === 10 ? 10 : 1 })(fixesOf(S.adjustment!.track)) : null;
  if (!S.after) S.show = 'before';
}

// ---- Fitting, beside the page so that it stays usable

function fit(): void {
  if (!S.track || !hasObservations() || S.working) return;
  const options = { vortex: S.vortex, maxWind: S.keepWind ? ('keep' as const) : ('adjust' as const), discard: [...S.discard] };
  const made = choices();
  S.working = true;
  panels();
  const done = (result: Adjustment | string): void => {
    S.working = false;
    if (typeof result === 'string') say(result);
    else {
      S.adjustment = result;
      S.fitted = made;
      setAfter();
      if (S.after) S.show = window.innerWidth > 1300 ? 'both' : 'after';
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
  if (!r.wind) return null;
  const factor = r.onLand || r.heightM === null ? 1 : factorTo10M(r.heightM);
  return { knots: (r.wind.speedMps * factor) / KNOT, fromDeg: r.wind.fromDeg };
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
  return `<div class="pad"><p><b>${S.assessed.length} sources</b>: ${order.filter((g) => count(g) > 0).map((g) => `${count(g)} ${count(g) === 1 ? GRADE_WORDS[g] : { good: 'agree', look: 'need a look', doubtful: 'doubtful', gone: 'discarded' }[g]}`).join(', ')}.</p>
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
        : '<div class="box no"><b>The check does not support this adjustment.</b> Observations that were left out of the fit did not improve.</div>';
  return `<div class="pad">
    <div class="row" style="margin-bottom:8px"><label for="vortex">Vortex</label><select id="vortex"><option value="symmetric" ${S.vortex === 'symmetric' ? 'selected' : ''}>Symmetric (NWS 8)</option><option value="generalized" ${S.vortex === 'generalized' ? 'selected' : ''}>Generalized asymmetric (NWS 20)</option></select></div>
    <label class="row" style="margin-bottom:8px"><input type="checkbox" id="keepwind" ${S.keepWind ? 'checked' : ''}> Leave the maximum wind as it is</label>
    <div class="row" style="margin-bottom:8px"><button id="fit" class="primary" ${S.working || !hasObservations() ? 'disabled' : ''}>${S.working ? 'Fitting&hellip;' : a ? 'Fit again' : 'Fit the track'}</button><span class="small">${S.working ? 'The generalized vortex can take half a minute.' : stale ? 'Your choices changed since this fit.' : hasObservations() ? '' : 'Open observations first.'}</span></div>
    ${verdict}</div>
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

/** The storm's values at the time shown, before and after. */
function changesNow(): void {
  const box = document.getElementById('changes');
  if (!box || !S.adjustment || !S.after || !S.before) return;
  const list = S.adjustment.values;
  const times = [...new Set(list.map((v) => v.time))];
  if (times.length === 0) return;
  const time = times.reduce((a, b) => (Math.abs(b - S.time) < Math.abs(a - S.time) ? b : a));
  const rows = list.filter((v) => v.time === time);
  const names: Partial<Record<Quantity, string>> = {
    latitudeDeg: 'Latitude', longitudeDeg: 'Longitude', maxWindMps: 'Maximum wind, kt', centralPressureHpa: 'Central pressure, hPa', maxWindRadiusM: 'Radius of max. winds, nmi',
  };
  box.innerHTML = `<table><tr><th>${clock(time)}</th><th class="b">before</th><th class="a">after</th><th>&plusmn;</th></tr>${rows
    .map((v) => {
      const unit = REPORT_UNITS[v.quantity]!;
      const n = v.quantity.endsWith('Deg') ? 2 : 0;
      const name = names[v.quantity] ?? `${v.quantity.slice(10, 12)} kt ${v.quantity.slice(12, 14).toUpperCase()}, nmi`;
      return `<tr><td>${name}</td><td class="b">${(v.from / unit.factor).toFixed(n)}</td><td class="a">${(v.to / unit.factor).toFixed(n)}</td><td>${(v.uncertainty / unit.factor).toFixed(n)}</td></tr>`;
    })
    .join('')}</table>`;
}

function panels(): void {
  layersPanel();
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tabs button')) b.classList.toggle('on', b.dataset['v'] === S.tab);
  $('panelbody').innerHTML = S.tab === 'check' ? checkPanel() : adjustPanel();
  changesNow();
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
    box.innerHTML = `${head}<div class="scroll"><table><tr><th>Wind at the distance seen, knots</th><th>observed</th><th class="b">before</th><th class="a">after</th></tr>${rows.join('')}</table></div>`;
  } else {
    box.innerHTML = `${head}<div class="small"><span class="b">&#9135;&#9135; before</span>&ensp;${S.after ? '<span class="a">&#9135;&#9135; after</span>&ensp;' : ''}&#9679; observed, gray where not used. Click a point to discard it or use it again, or anywhere else to go to that time.</div><canvas id="series"></canvas>`;
  }
  drawPlot();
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
        name, time: r.time, hpa: r.pressureHpa, knots: wind?.knots ?? null, fromDeg: wind?.fromDeg ?? null,
        grade: S.discard.has(source.name) || S.discard.has(name) ? 'gone' : (graded.get(name) ?? 'unused'),
      };
    }),
    before: modeled(S.before),
    after: S.after ? modeled(S.after) : null,
    southern: place.latitudeDeg < 0,
    windAside: place.onLand,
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

function save(what: string): void {
  const name = (S.track?.identity.name ?? 'track').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const give = (file: string, text: string): void => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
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
  const t = (event.target as HTMLElement).closest<HTMLElement>('[data-layer],[data-open],[data-pick],[data-use],[data-toggle],[data-step],[data-close],[data-save],.gh,button');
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
  else if (d['save']) save(d['save']);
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
  const take = async (list: Iterable<File>): Promise<void> => open(await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() }))));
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

export function start(): void {
  land = new Land($('coast').textContent!);
  const given = JSON.parse($('start').textContent!) as { files: { name: string; text: string }[]; vortex: Vortex; discard: string[] };
  S.vortex = given.vortex;
  S.discard = new Set(given.discard);
  listen();
  home();
  open(given.files);
  if (S.track && hasObservations()) fit();
  // For tests and for the curious.
  Object.assign(window, { viewer: { S, draw, pick, toggle, fit, kinds: KIND_NAMES, grades: GRADE_COLORS, projections: () => projections } });
}
