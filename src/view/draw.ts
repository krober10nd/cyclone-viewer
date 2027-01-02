/** Draws the earth, the storm and the observations on a canvas. */
import { dvorakShade, temperatureAt, type InfraredImage, type Position } from '../core/index.ts';
import { barbShape, placeBarb, plottedPressure, windFrom } from './barbs.ts';
import { coastWithin, type Box } from './coast.ts';
import { contour } from './contours.ts';
import { CHANGE_CLASSES, classOf, WIND_CLASSES, type WindClass } from './scale.ts';
import type { Projection } from './sphere.ts';
import type { Rings } from './storm.ts';

export type Grade = 'good' | 'look' | 'doubtful' | 'gone';
export const GRADE_COLORS: Readonly<Record<Grade, string>> = { good: '#8fd19e', look: '#f3c14b', doubtful: '#d8483a', gone: '#c9c9ce' };
export const BEFORE = '#c8641b';
export const AFTER = '#1f6fb2';
export const OPEN = '#1f6fb2';
export const CLOSED = '#6b4b2a';
const INK = '#1d1d1f';
const FONT = '11px Arial, Helvetica, sans-serif';

export interface StationMark extends Position {
  readonly name: string;
  readonly kind: 'station' | 'airport';
  readonly grade: Grade;
  readonly pressureHpa: number | null;
  readonly knots: number | null;
  readonly fromDeg: number;
  readonly selected: boolean;
}

/** Wind radii of a satellite pass: metres by quadrant from northeast, clockwise. */
export interface PassMark {
  readonly name: string;
  readonly grade: Grade;
  readonly selected: boolean;
  readonly arcs: readonly { readonly thresholdKt: number; readonly quadrant: number; readonly radiusM: number }[];
}

export interface TrackLine {
  readonly color: string;
  readonly dashed: boolean;
  readonly fixes: readonly (Position & { readonly time: number })[];
}

export interface Scene {
  readonly layers: Readonly<Record<'shading' | 'barbs' | 'isobars' | 'radii' | 'stations' | 'airports' | 'satellites' | 'infrared' | 'land' | 'grid' | 'track' | 'mesh', boolean>>;
  readonly storm: Rings | null;
  /** For a picture of changes: the field to take away from the storm's. */
  readonly less: Rings | null;
  readonly color: string;
  readonly title: string;
  readonly infrared: InfraredImage | null;
  readonly infraredOpacity: number;
  /** Boundaries of a mesh: latitude, longitude, latitude and so on. */
  readonly outline: readonly { readonly open: boolean; readonly places: readonly number[] }[];
  readonly tracks: readonly TrackLine[];
  readonly stations: readonly StationMark[];
  readonly passes: readonly PassMark[];
  /** True while the earth moves: coarser, and faster. */
  readonly quick: boolean;
}

export class Land {
  readonly #text: string;
  #mask: { data: Uint8ClampedArray; width: number; height: number } | null = null;
  #near: { box: Box; rings: number[][] } | null = null;
  constructor(text: string) {
    this.#text = text;
  }
  /** Outlines around a place. Kept until the view leaves them. */
  rings(box: Box): number[][] {
    const k = this.#near;
    if (k && k.box.west <= box.west && k.box.east >= box.east && k.box.south <= box.south && k.box.north >= box.north) return k.rings;
    const wide = (box.east - box.west) / 2;
    const tall = (box.north - box.south) / 2;
    const more = { west: box.west - wide, east: box.east + wide, south: Math.max(-90, box.south - tall), north: Math.min(90, box.north + tall) };
    this.#near = { box: more, rings: coastWithin(this.#text, more) };
    return this.#near.rings;
  }
  /** Whether a place is land, from a picture of the whole world. */
  at(latitudeDeg: number, longitudeDeg: number): boolean {
    if (!this.#mask) {
      const [width, height] = [2160, 1080];
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width, height });
      const c = canvas.getContext('2d', { willReadFrequently: true })!;
      c.beginPath();
      for (const ring of coastWithin(this.#text, { west: -180, east: 180, south: -90, north: 90 })) {
        for (let i = 0; i < ring.length; i += 2) c[i === 0 ? 'moveTo' : 'lineTo']((ring[i]! + 180) * 6, (90 - ring[i + 1]!) * 6);
        c.closePath();
      }
      c.fill('evenodd');
      const all = c.getImageData(0, 0, width, height).data;
      this.#mask = { data: new Uint8ClampedArray(width * height), width, height };
      for (let i = 0; i < width * height; i++) this.#mask.data[i] = all[4 * i + 3]!;
    }
    const { data, width, height } = this.#mask;
    const x = Math.min(width - 1, Math.floor((longitudeDeg + 180) * 6));
    const y = Math.min(height - 1, Math.floor((90 - latitudeDeg) * 6));
    return data[y * width + x]! > 127;
  }
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const RGB = new Map([...WIND_CLASSES, ...CHANGE_CLASSES].map((c) => [c.color, rgb(c.color)]));

export function drawScene(c: CanvasRenderingContext2D, p: Projection, land: Land, scene: Scene): void {
  const { left, top, width, height } = p.frame;
  c.save();
  c.beginPath();
  c.rect(left, top, width, height);
  c.clip();
  c.fillStyle = '#ededeb';
  c.fillRect(left, top, width, height);
  earth(c, p, 'under');
  const near = p.reachDeg < 50;
  raster(c, p, land, scene, near);
  if (scene.layers.land && near) coast(c, p, land, scene);
  if (scene.layers.grid) grid(c, p);
  if (scene.layers.mesh) for (const o of scene.outline) outline(c, p, o.places, o.open ? OPEN : CLOSED);
  if (scene.storm) contours(c, p, scene);
  if (scene.layers.track) for (const t of scene.tracks) track(c, p, t);
  if (scene.storm && scene.layers.barbs) fieldBarbs(c, p, scene);
  if (scene.layers.satellites && scene.storm) for (const pass of scene.passes) passArcs(c, p, pass, scene.storm.center);
  if (scene.storm) symbol(c, p, scene.storm.center, scene.color);
  if (scene.less) symbol(c, p, scene.less.center, BEFORE);
  for (const s of scene.stations) if (scene.layers[s.kind === 'airport' ? 'airports' : 'stations']) station(c, p, s);
  earth(c, p, 'over');
  scaleBar(c, p);
  if (scene.title) label(c, scene.title, left + width - 14, top + 18, 'right', 'bold 13px Arial, sans-serif', scene.color);
  c.restore();
}

function outline(c: CanvasRenderingContext2D, p: Projection, places: readonly number[], color: string): void {
  c.beginPath();
  let down = false;
  for (let i = 0; i < places.length; i += 2) {
    const [x, y, near] = p.toScreen(places[i]!, places[i + 1]!);
    if (near) c[down ? 'lineTo' : 'moveTo'](x, y);
    down = near;
  }
  c.lineJoin = 'round';
  c.strokeStyle = 'rgba(255,255,255,0.85)';
  c.lineWidth = 4;
  c.stroke();
  c.strokeStyle = color;
  c.lineWidth = 2;
  c.stroke();
}

function earth(c: CanvasRenderingContext2D, p: Projection, part: 'under' | 'over'): void {
  const { frame, view } = p;
  const [x, y] = [frame.left + frame.width / 2, frame.top + frame.height / 2];
  const r = view.radius;
  if (part === 'under') {
    const halo = c.createRadialGradient(x, y, r, x, y, r * 1.18);
    halo.addColorStop(0, '#ccd6e3');
    halo.addColorStop(1, '#ededeb');
    c.fillStyle = halo;
    c.beginPath();
    c.arc(x, y, r * 1.18, 0, 2 * Math.PI);
    c.fill();
    c.fillStyle = '#dbe7f0';
    c.beginPath();
    c.arc(x, y, r, 0, 2 * Math.PI);
    c.fill();
  } else if (r < 2 * Math.max(frame.width, frame.height)) {
    // Light from the upper left, and shade toward the edge, which fade as the map gets flat.
    const strength = Math.min(1, (2 * Math.max(frame.width, frame.height)) / r - 1);
    const shade = c.createRadialGradient(x - 0.35 * r, y - 0.4 * r, 0.2 * r, x - 0.1 * r, y - 0.12 * r, 1.14 * r);
    shade.addColorStop(0, `rgba(255,255,255,${0.1 * strength})`);
    shade.addColorStop(0.6, 'rgba(20,30,50,0)');
    shade.addColorStop(1, `rgba(20,30,50,${0.42 * strength})`);
    c.fillStyle = shade;
    c.beginPath();
    c.arc(x, y, r, 0, 2 * Math.PI);
    c.fill();
  }
}

/** Everything that fills areas is found for each block of pixels from the place under it. */
function raster(c: CanvasRenderingContext2D, p: Projection, land: Land, scene: Scene, near: boolean): void {
  const { storm, less, layers } = scene;
  const image = layers.infrared ? scene.infrared : null;
  const wind = layers.shading ? storm : null;
  const ground = layers.land && !near;
  if (!image && !wind && !ground) return;
  const step = scene.quick ? 4 : 2;
  const { left, top, width, height } = p.frame;
  const [w, h] = [Math.ceil(width / step), Math.ceil(height / step)];
  const canvas = scratch(w, h);
  const s = canvas.getContext('2d')!;
  const pixels = s.createImageData(w, h);
  const d = pixels.data;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const place = p.toPlace(left + (i + 0.5) * step, top + (j + 0.5) * step);
      if (!place) continue;
      let [r, g, b, a] = [0, 0, 0, 0];
      const over = (cr: number, cg: number, cb: number, ca: number): void => {
        const out = ca + a * (1 - ca);
        [r, g, b] = [(cr * ca + r * a * (1 - ca)) / out, (cg * ca + g * a * (1 - ca)) / out, (cb * ca + b * a * (1 - ca)) / out];
        a = out;
      };
      if (ground && land.at(place.latitudeDeg, place.longitudeDeg)) over(236, 236, 230, 1);
      if (image) {
        const kelvin = temperatureAt(image, place);
        if (!Number.isNaN(kelvin)) {
          const { gray } = dvorakShade(kelvin);
          over(gray, gray, gray, scene.infraredOpacity);
        }
      }
      if (wind) {
        const now = wind.sample(place).knots;
        const value = less ? now - less.sample(place).knots : now;
        if (!Number.isNaN(value) && (less ? Math.abs(value) >= 3 : value >= 20)) {
          const [cr, cg, cb] = RGB.get(classOf(less ? CHANGE_CLASSES : WIND_CLASSES, value).color)!;
          over(cr, cg, cb, less ? 0.75 : image ? 0.3 : 0.34);
        }
      }
      if (a > 0) d.set([r, g, b, 255 * a], 4 * (j * w + i));
    }
  }
  s.putImageData(pixels, 0, 0);
  c.imageSmoothingEnabled = true;
  c.drawImage(canvas, 0, 0, w, h, left, top, w * step, h * step);
}

let spare: HTMLCanvasElement | null = null;
function scratch(width: number, height: number): HTMLCanvasElement {
  spare ??= document.createElement('canvas');
  if (spare.width < width || spare.height < height) Object.assign(spare, { width: Math.max(width, spare.width), height: Math.max(height, spare.height) });
  spare.getContext('2d')!.clearRect(0, 0, spare.width, spare.height);
  return spare;
}

function coast(c: CanvasRenderingContext2D, p: Projection, land: Land, scene: Scene): void {
  const { latitudeDeg, longitudeDeg } = p.view;
  const tall = p.reachDeg;
  const wide = Math.min(85, tall / Math.max(0.15, Math.cos((Math.min(80, Math.abs(latitudeDeg) + tall) * Math.PI) / 180)));
  const box = { west: longitudeDeg - wide, east: longitudeDeg + wide, south: Math.max(-90, latitudeDeg - tall), north: Math.min(90, latitudeDeg + tall) };
  c.beginPath();
  for (const ring of land.rings(box)) {
    for (let i = 0; i < ring.length; i += 2) {
      const [x, y] = p.toScreen(ring[i + 1]!, ring[i]!);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
  }
  const covered = scene.layers.infrared && scene.infrared;
  c.fillStyle = covered ? 'rgba(236,236,230,0)' : scene.layers.shading ? 'rgba(236,236,230,0.72)' : '#ecece6';
  c.fill('evenodd');
  c.strokeStyle = covered ? '#ffe9a8' : '#7c8792';
  c.lineWidth = covered ? 1.3 : 0.8;
  c.stroke();
}

const STEPS = [30, 20, 10, 5, 2, 1, 0.5];

function grid(c: CanvasRenderingContext2D, p: Projection): void {
  const reach = p.reachDeg;
  const step = STEPS.find((s) => (2 * reach) / s >= 6) ?? 0.25;
  const { latitudeDeg, longitudeDeg } = p.view;
  const line = (points: (readonly [number, number, boolean])[]): void => {
    let down = false;
    for (const [x, y, near] of points) {
      if (near) c[down ? 'lineTo' : 'moveTo'](x, y);
      down = near;
    }
  };
  const along = Array.from({ length: 61 }, (_, k) => k / 60);
  const wide = reach > 60 ? 180 : Math.min(180, (1.3 * reach) / Math.max(0.1, Math.cos((Math.min(85, Math.abs(latitudeDeg) + reach) * Math.PI) / 180)));
  const [south, north] = [Math.max(-80, latitudeDeg - 1.2 * reach), Math.min(80, latitudeDeg + 1.2 * reach)];
  c.strokeStyle = 'rgba(60,75,95,0.28)';
  c.lineWidth = 0.7;
  c.beginPath();
  const lats: number[] = [];
  const lons: number[] = [];
  for (let v = Math.ceil(south / step) * step; v <= north; v += step) lats.push(v);
  for (let v = Math.ceil((longitudeDeg - wide) / step) * step; v <= longitudeDeg + wide; v += step) lons.push(v);
  for (const v of lats) line(along.map((t) => p.toScreen(v, longitudeDeg + (2 * t - 1) * wide)));
  for (const v of lons) line(along.map((t) => p.toScreen(south + t * (north - south), v)));
  c.stroke();
  const text = (v: number, plus: string, minus: string): string => `${Number(Math.abs(v).toFixed(2))}\u00b0${v === 0 ? '' : v > 0 ? plus : minus}`;
  const { left, top, width, height } = p.frame;
  // Labels stand along the middle of the globe, and at the edges of a closer map.
  for (const v of lats) {
    const [x, y, near] = p.toScreen(v, reach < 50 ? edge(p, v) : longitudeDeg);
    if (near && y > top + 10 && y < top + height - 60) label(c, text(v, 'N', 'S'), reach < 50 ? left + 5 : x, y, reach < 50 ? 'left' : 'center');
  }
  for (const v of lons) {
    const turned = v - 360 * Math.round(v / 360);
    const [x, y, near] = p.toScreen(reach < 50 ? south + 0.5 * (latitudeDeg - south) : latitudeDeg, v);
    const at = reach < 50 ? top + height - 62 : y;
    const where = reach < 50 ? p.toScreen(p.toPlace(x, at)?.latitudeDeg ?? latitudeDeg, v)[0] : x;
    if (near && where > left + 30 && where < left + width - 20) label(c, text(turned, 'E', 'W'), where, at, 'center');
  }
}

/** Longitude at the left edge of the picture, on a parallel. */
function edge(p: Projection, latitudeDeg: number): number {
  const y = p.toScreen(latitudeDeg, p.view.longitudeDeg)[1];
  return p.toPlace(p.frame.left + 2, y)?.longitudeDeg ?? p.view.longitudeDeg;
}

function label(c: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign = 'left', font = FONT, color = '#4a5560'): void {
  c.font = font;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.lineWidth = 3;
  c.lineJoin = 'round';
  c.strokeStyle = 'rgba(255,255,255,0.9)';
  c.strokeText(text, x, y);
  c.fillStyle = color;
  c.fillText(text, x, y);
}

function contours(c: CanvasRenderingContext2D, p: Projection, scene: Scene): void {
  const { storm, less, layers } = scene;
  if (!layers.isobars && !layers.radii) return;
  const { left, top, width, height } = p.frame;
  const cell = scene.quick ? 12 : 6;
  const [columns, rows] = [Math.ceil(width / cell) + 1, Math.ceil(height / cell) + 1];
  const sampled = (rings: Rings) => {
    const knots = new Float64Array(columns * rows).fill(NaN);
    const hpa = new Float64Array(columns * rows).fill(NaN);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        const place = p.toPlace(left + i * cell, top + j * cell);
        if (!place) continue;
        const v = rings.sample(place);
        knots[j * columns + i] = v.knots;
        hpa[j * columns + i] = v.hpa;
      }
    }
    return { knots, hpa };
  };
  const lines = (values: Float64Array, level: number, color: string, wide: number, dash: number[] = []): [number, number] | null => {
    const found = contour({ columns, rows, values }, level);
    if (found.length === 0) return null;
    c.beginPath();
    for (const [x1, y1, x2, y2] of found) {
      c.moveTo(left + x1 * cell, top + y1 * cell);
      c.lineTo(left + x2 * cell, top + y2 * cell);
    }
    c.setLineDash(dash);
    c.strokeStyle = color;
    c.lineWidth = wide;
    c.stroke();
    c.setLineDash([]);
    const top1 = found.reduce((m, s) => (s[1] < m[1] ? s : m));
    return [left + top1[0] * cell, top + top1[1] * cell];
  };
  const own = sampled(storm!);
  const marks: [string, [number, number] | null, string][] = [];
  if (layers.isobars && !less) {
    const low = Math.min(...own.hpa.filter((v) => !Number.isNaN(v)));
    // Every 4 hPa, as on surface charts. Farther apart where a deep storm would crowd them.
    const every = low < 960 && p.view.radius < 9000 ? 8 : 4;
    for (let v = 1012; v > low && v > 860; v -= every) marks.push([String(v), lines(own.hpa, v, 'rgba(40,40,60,0.6)', 0.9), '#33334a']);
  }
  if (layers.radii) {
    for (const t of [34, 50, 64]) {
      const { color } = classOf(WIND_CLASSES, t);
      if (less) lines(sampled(less).knots, t, color, 1.4, [5, 4]);
      const at = lines(own.knots, t, color, 2);
      marks.push([`${t} kt`, at, color]);
    }
  }
  for (const [text, at, color] of marks) if (at) label(c, text, at[0], at[1], 'center', '10.5px Arial, sans-serif', color);
}

const BARB_STEPS = [0.1, 0.2, 0.25, 0.5, 1, 2, 3, 5, 10];

function fieldBarbs(c: CanvasRenderingContext2D, p: Projection, scene: Scene): void {
  const storm = scene.storm!;
  const perDegree = (p.view.radius * Math.PI) / 180;
  const step = BARB_STEPS.find((s) => s * perDegree >= (p.frame.width < 500 ? 38 : 46)) ?? 10;
  const reach = Math.min(p.reachDeg * 1.1, storm.reachM / 111_000);
  const { latitudeDeg, longitudeDeg } = storm.center;
  const wide = reach / Math.cos((latitudeDeg * Math.PI) / 180);
  for (let lat = Math.ceil((latitudeDeg - reach) / step) * step; lat <= latitudeDeg + reach; lat += step) {
    for (let lon = Math.ceil((longitudeDeg - wide) / step) * step; lon <= longitudeDeg + wide; lon += step) {
      const [x, y, near] = p.toScreen(lat, lon);
      if (!near || x < p.frame.left - 20 || x > p.frame.left + p.frame.width + 20 || y < p.frame.top - 20 || y > p.frame.top + p.frame.height + 20) continue;
      const v = storm.sample({ latitudeDeg: lat, longitudeDeg: lon });
      if (!(v.knots >= 15)) continue;
      barb(c, x, y, v.knots, windFrom(v.east, v.north), 24, 1.3, lat < 0, scene.infrared && scene.layers.infrared ? 'rgba(255,255,255,0.75)' : null);
    }
  }
}

/** One wind barb, in the color of its speed. */
export function barb(c: CanvasRenderingContext2D, x: number, y: number, knots: number, fromDeg: number, length: number, wide: number, southern: boolean, halo: string | null): void {
  const shape = barbShape(knots, southern);
  const color = classOf(WIND_CLASSES, knots).color;
  const path = new Path2D();
  if (shape.calm) path.arc(x, y, 4, 0, 2 * Math.PI);
  const to = (b: readonly [number, number]): [number, number] => {
    const [e, n] = placeBarb(b, fromDeg);
    return [x + length * e, y - length * n];
  };
  for (const line of shape.lines) line.forEach((b, i) => path[i === 0 ? 'moveTo' : 'lineTo'](...to(b)));
  const flags = new Path2D();
  for (const flag of shape.pennants) {
    flag.forEach((b, i) => flags[i === 0 ? 'moveTo' : 'lineTo'](...to(b)));
    flags.closePath();
  }
  c.lineCap = 'round';
  c.lineJoin = 'round';
  if (halo) {
    c.strokeStyle = halo;
    c.lineWidth = wide + 3;
    c.stroke(path);
    c.stroke(flags);
  }
  c.strokeStyle = color;
  c.lineWidth = wide;
  c.stroke(path);
  c.stroke(flags);
  c.fillStyle = color;
  c.fill(flags);
}

/** A station as on a weather chart: a circle, a wind barb, and the pressure at the upper right. */
function station(c: CanvasRenderingContext2D, p: Projection, s: StationMark): void {
  const [x, y, near] = p.toScreen(s.latitudeDeg, s.longitudeDeg);
  if (!near) return;
  if (s.selected) {
    c.beginPath();
    c.arc(x, y, 12, 0, 2 * Math.PI);
    c.fillStyle = 'rgba(31,95,139,0.25)';
    c.fill();
  }
  if (s.knots !== null) {
    c.globalAlpha = s.grade === 'gone' ? 0.45 : 1;
    barb(c, x, y, s.knots, s.fromDeg, 36, 2.4, s.latitudeDeg < 0, 'rgba(255,255,255,0.95)');
    c.globalAlpha = 1;
  }
  c.beginPath();
  if (s.kind === 'airport') c.rect(x - 4.5, y - 4.5, 9, 9);
  else c.arc(x, y, 5, 0, 2 * Math.PI);
  c.fillStyle = GRADE_COLORS[s.grade];
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 1.4;
  c.stroke();
  if (s.grade === 'gone') {
    c.beginPath();
    c.moveTo(x - 6, y - 6);
    c.lineTo(x + 6, y + 6);
    c.moveTo(x + 6, y - 6);
    c.lineTo(x - 6, y + 6);
    c.stroke();
  }
  if (s.pressureHpa !== null) label(c, plottedPressure(s.pressureHpa), x + 9, y - 9, 'left', 'bold 11px Arial, sans-serif', INK);
  label(c, s.name, x + 9, y + 10, 'left', FONT, INK);
}

/** The distance that winds of 34, 50 and 64 knots reach in each quadrant, as a satellite saw it. */
function passArcs(c: CanvasRenderingContext2D, p: Projection, pass: PassMark, center: Position): void {
  const perEast = 111_319 * Math.cos((center.latitudeDeg * Math.PI) / 180);
  for (const { thresholdKt, quadrant, radiusM } of pass.arcs) {
    c.beginPath();
    for (let k = 0; k <= 18; k++) {
      const a = ((quadrant * 90 + 4 + k * (82 / 18)) * Math.PI) / 180;
      const [x, y] = p.toScreen(center.latitudeDeg + (radiusM * Math.cos(a)) / 111_319, center.longitudeDeg + (radiusM * Math.sin(a)) / perEast);
      c[k === 0 ? 'moveTo' : 'lineTo'](x, y);
    }
    c.globalAlpha = pass.grade === 'gone' ? 0.35 : 1;
    c.lineCap = 'butt';
    c.strokeStyle = pass.selected ? INK : 'rgba(255,255,255,0.95)';
    c.lineWidth = pass.selected ? 8 : 6.5;
    c.stroke();
    c.strokeStyle = classOf(WIND_CLASSES, thresholdKt).color;
    c.lineWidth = 4;
    c.setLineDash(pass.grade === 'gone' ? [3, 4] : []);
    c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 1;
  }
}

function track(c: CanvasRenderingContext2D, p: Projection, t: TrackLine): void {
  c.beginPath();
  let down = false;
  for (const f of t.fixes) {
    const [x, y, near] = p.toScreen(f.latitudeDeg, f.longitudeDeg);
    if (near) c[down ? 'lineTo' : 'moveTo'](x, y);
    down = near;
  }
  c.strokeStyle = 'rgba(255,255,255,0.8)';
  c.lineWidth = 4;
  c.stroke();
  c.setLineDash(t.dashed ? [7, 5] : []);
  c.strokeStyle = t.color;
  c.lineWidth = 2;
  c.stroke();
  c.setLineDash([]);
  for (const f of t.fixes) {
    const [x, y, near] = p.toScreen(f.latitudeDeg, f.longitudeDeg);
    if (!near) continue;
    c.beginPath();
    c.arc(x, y, 2.6, 0, 2 * Math.PI);
    c.fillStyle = t.color;
    c.fill();
  }
}

/** The symbol of a hurricane, turning the way the wind does. */
function symbol(c: CanvasRenderingContext2D, p: Projection, place: Position, color: string): void {
  const [x, y, near] = p.toScreen(place.latitudeDeg, place.longitudeDeg);
  if (!near) return;
  c.save();
  c.translate(x, y);
  if (place.latitudeDeg < 0) c.scale(-1, 1);
  const shape = new Path2D('M0-13C7-13 9-6 8 0 7 7 2 12-6 13 0 10 1 8 1 7A7 7 0 1 1-1-7C-1-9 0-11 6-13Z');
  c.lineWidth = 3;
  c.strokeStyle = 'rgba(255,255,255,0.95)';
  c.stroke(shape);
  c.fillStyle = color;
  c.fill(shape);
  c.beginPath();
  c.arc(0, 0, 2.8, 0, 2 * Math.PI);
  c.fillStyle = '#fff';
  c.fill();
  c.restore();
}

function scaleBar(c: CanvasRenderingContext2D, p: Projection): void {
  const perKm = p.view.radius / 6371;
  const km = [2000, 1000, 500, 200, 100, 50, 20, 10].find((k) => k * perKm <= 130) ?? 5;
  const [x, y] = [p.frame.left + p.frame.width - km * perKm - 16, p.frame.top + p.frame.height - 74];
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.fillRect(x - 6, y - 16, km * perKm + 12, 23);
  c.fillStyle = INK;
  c.font = FONT;
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  c.fillText(`${km} km`, x, y - 4);
  c.fillRect(x, y, km * perKm, 3);
}

export const legendSwatches = (classes: readonly WindClass[]): string =>
  classes.map((k) => `<span style="--c:${k.color}">${k.name}</span>`).join('');
