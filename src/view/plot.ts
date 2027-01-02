/** The time series of one station: pressure, wind speed, and rows of wind barbs for the direction. */
import { AFTER, barb, BEFORE, GRADE_COLORS, type Grade } from './draw.ts';

export interface SeriesPoint {
  readonly time: number;
  readonly hpa: number | null;
  readonly knots: number | null;
  readonly fromDeg: number | null;
}

export interface SeenPoint extends SeriesPoint {
  readonly name: string;
  /** Unused where the storm is too far away or the track has nothing to compare with. */
  readonly grade: Grade | 'unused';
  /** The wind as it was measured, before it was brought to 10 m. */
  readonly rawKnots?: number | null;
}

export interface Series {
  readonly seen: readonly SeenPoint[];
  readonly before: readonly SeriesPoint[];
  readonly after: readonly SeriesPoint[] | null;
  readonly southern: boolean;
  /** Why the wind is shown but not fitted, in a word or two, as at airports. */
  readonly windAside: string | null;
  readonly pressureAside: boolean;
}

export interface PlotHits {
  readonly timeAt: (x: number) => number;
  /** The reading near a pixel, by its name. */
  readonly readingAt: (x: number, y: number) => string | null;
}

const HOUR = 3_600_000;
const INK = '#1d1d1f';
const MUTED = '#5f5f64';

export function drawSeries(c: CanvasRenderingContext2D, width: number, height: number, s: Series, now: number): PlotHits {
  c.clearRect(0, 0, width, height);
  const times = [...s.seen, ...s.before].map((p) => p.time);
  const [first, last] = [Math.min(...times), Math.max(...times)];
  const [left, right] = [62, width - 12];
  const x = (t: number): number => left + ((t - first) / Math.max(1, last - first)) * (right - left);
  const rows = s.after ? 3 : 2;
  const rowHeight = Math.max(24, Math.min(34, height * 0.1));
  const bottom = height - 18;
  const barbTop = bottom - rows * rowHeight;
  const gap = 12;
  const middle = 10 + (barbTop - 10 - gap * 2) * 0.55;
  const hits: { x: number; y: number; name: string }[] = [];

  // Hours along the bottom, with a date at midnight.
  const spacing = [1, 2, 3, 6, 12, 24, 48].find((h) => (h * HOUR * (right - left)) / (last - first) > 42) ?? 96;
  c.font = '10.5px Arial, sans-serif';
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  for (let t = Math.ceil(first / (spacing * HOUR)) * spacing * HOUR; t <= last; t += spacing * HOUR) {
    const d = new Date(t);
    c.fillStyle = '#ececf0';
    c.fillRect(x(t), 8, 1, bottom - 8);
    c.fillStyle = MUTED;
    c.fillText(d.getUTCHours() === 0 ? `${d.getUTCDate()} ${d.toLocaleString('en', { month: 'short', timeZone: 'UTC' })}` : `${String(d.getUTCHours()).padStart(2, '0')}`, x(t), height - 8);
  }

  const panel = (key: 'hpa' | 'knots', top: number, base: number, unit: string, faded: boolean): void => {
    const values = [...s.seen, ...s.before, ...(s.after ?? [])].map((p) => p[key]).concat(key === 'knots' ? s.seen.map((p) => p.rawKnots ?? null) : []).filter((v) => v !== null && !Number.isNaN(v)) as number[];
    c.textAlign = 'left';
    c.fillStyle = MUTED;
    if (values.length === 0) return;
    let [low, high] = [Math.min(...values), Math.max(...values)];
    if (key === 'knots') low = 0;
    const tick = [1, 2, 5, 10, 20, 25, 50].find((v) => (high - low) / v <= Math.max(2, (base - top) / 24)) ?? 100;
    [low, high] = [Math.floor(low / tick) * tick, Math.ceil(high / tick) * tick || tick];
    const y = (v: number): number => base - ((v - low) / (high - low)) * (base - top);
    for (let v = low; v <= high + 1e-9; v += tick) {
      c.fillStyle = '#e6e6ea';
      c.fillRect(left, y(v), right - left, 1);
      c.fillStyle = MUTED;
      c.textAlign = 'right';
      c.fillText(String(v), left - 5, y(v));
    }
    c.save();
    c.translate(11, (top + base) / 2);
    c.rotate(-Math.PI / 2);
    c.textAlign = 'center';
    c.fillText(unit, 0, 0);
    c.restore();
    const line = (points: readonly SeriesPoint[], color: string, dash: number[]): void => {
      c.beginPath();
      let down = false;
      for (const p of points) {
        const v = p[key];
        if (v === null || Number.isNaN(v)) {
          down = false;
          continue;
        }
        c[down ? 'lineTo' : 'moveTo'](x(p.time), y(v));
        down = true;
      }
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.setLineDash(dash);
      c.stroke();
      c.setLineDash([]);
    };
    line(s.before, BEFORE, [6, 4]);
    if (s.after) line(s.after, AFTER, []);
    for (const p of s.seen) {
      const v = p[key];
      if (v === null) continue;
      if (key === 'knots' && p.rawKnots != null && Math.abs(y(p.rawKnots) - y(v)) > 1) {
        c.beginPath();
        c.moveTo(x(p.time), y(p.rawKnots));
        c.lineTo(x(p.time), y(v));
        c.moveTo(x(p.time) + 2.2, y(p.rawKnots));
        c.arc(x(p.time), y(p.rawKnots), 2.2, 0, 2 * Math.PI);
        c.strokeStyle = '#a9a9b2';
        c.lineWidth = 1;
        c.stroke();
      }
      c.beginPath();
      c.arc(x(p.time), y(v), 3.6, 0, 2 * Math.PI);
      c.globalAlpha = faded ? 0.5 : 1;
      c.fillStyle = p.grade === 'unused' ? '#d4d4da' : GRADE_COLORS[p.grade];
      c.fill();
      c.strokeStyle = p.grade === 'unused' || p.grade === 'gone' ? '#9a9aa0' : INK;
      c.lineWidth = 1;
      c.stroke();
      c.globalAlpha = 1;
      if (p.grade === 'gone') {
        c.beginPath();
        c.moveTo(x(p.time) - 3, y(v) - 3);
        c.lineTo(x(p.time) + 3, y(v) + 3);
        c.moveTo(x(p.time) + 3, y(v) - 3);
        c.lineTo(x(p.time) - 3, y(v) + 3);
        c.strokeStyle = '#7a2020';
        c.stroke();
      }
      if (p.grade !== 'unused') hits.push({ x: x(p.time), y: y(v), name: p.name });
    }
  };
  panel('hpa', 10, middle, s.pressureAside ? 'hPa, not fitted' : 'hPa', s.pressureAside);
  panel('knots', middle + gap + 4, barbTop - 6, s.windAside ? `knots, ${s.windAside}` : 'knots', s.windAside !== null);

  const row = (k: number, name: string, color: string, points: readonly SeriesPoint[]): void => {
    const y = barbTop + (k + 0.5) * rowHeight;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.font = 'bold 10.5px Arial, sans-serif';
    c.fillStyle = color;
    c.fillText(name, 4, y);
    let end = -Infinity;
    for (const p of points) {
      if (p.knots === null || p.fromDeg === null || Number.isNaN(p.knots) || x(p.time) - end < 25) continue;
      end = x(p.time);
      barb(c, end, y, p.knots, p.fromDeg, rowHeight * 0.55, 1.4, s.southern, null);
    }
  };
  // The same hours in every row, so that directions can be compared down the page.
  const hours = new Set(s.seen.map((p) => Math.round(p.time / HOUR)));
  const same = (points: readonly SeriesPoint[]): SeriesPoint[] => points.filter((p) => p.time % HOUR === 0 && (hours.size === 0 || hours.has(p.time / HOUR)));
  row(0, 'Observed', INK, s.seen.filter((p) => p.grade !== 'gone').map((p) => ({ ...p, time: Math.round(p.time / HOUR) * HOUR })));
  row(1, 'Before', BEFORE, same(s.before));
  if (s.after) row(2, 'After', AFTER, same(s.after));

  if (now >= first && now <= last) {
    c.fillStyle = 'rgba(31,95,139,0.7)';
    c.fillRect(x(now) - 0.75, 8, 1.5, bottom - 8);
  }
  return {
    timeAt: (px) => first + Math.min(1, Math.max(0, (px - left) / (right - left))) * (last - first),
    readingAt: (px, py) => {
      const near = hits.map((h) => ({ h, d: Math.hypot(h.x - px, h.y - py) })).sort((a, b) => a.d - b.d)[0];
      return near && near.d < 12 ? near.h.name : null;
    },
  };
}
