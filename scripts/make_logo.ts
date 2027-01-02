/**
 * Draws the logo: the wind speed of a vortex as a surface, buoys that it is fitted to, and the swath of a satellite.
 * Run with: node scripts/make_logo.ts
 * Writes docs/images/logo.svg, and src/view/logo.ts with the small one that the viewer shows.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Point = readonly [number, number, number];
const radians = Math.PI / 180;

const RIM = 1.25;

/** A Holland profile with its strongest wind at radius 0.34, stronger on one side, and brought to zero at the rim. */
function height(x: number, y: number): number {
  const wind = (r: number): number => (r < 1e-6 ? 0 : Math.sqrt((0.34 / r) ** 2.1 * Math.exp(1 - (0.34 / r) ** 2.1)));
  const r = Math.hypot(x, y);
  return Math.max(0, wind(r) - wind(RIM) * Math.min(1, r / RIM) ** 2) * (1 + 0.14 * Math.cos(Math.atan2(y, x) - 0.5)) * 0.74;
}

const STOPS: readonly (readonly [number, string])[] = [[0, '#cfe6f5'], [0.3, '#7fbce2'], [0.6, '#3a86c0'], [0.85, '#1f5f8b'], [1, '#174a6e']];
function color(z: number): string {
  const t = Math.min(1, Math.max(0, z / 0.7));
  const k = Math.max(1, STOPS.findIndex(([at]) => at >= t));
  const [[a, from], [b, to]] = [STOPS[k - 1]!, STOPS[k]!];
  const part = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(part(from, i) + ((t - a) / (b - a)) * (part(to, i) - part(from, i))).toString(16).padStart(2, '0')).join('')}`;
}

function draw(small: boolean): string {
  const [scale, tilt, spin] = small ? [25, 36, 20] : [118, 30, 20];
  const [cx, cy] = small ? [32, 45] : [160, 186];
  const screen = ([x, y, z]: Point): string => {
    const [a, b] = [x * Math.cos(spin * radians) - y * Math.sin(spin * radians), x * Math.sin(spin * radians) + y * Math.cos(spin * radians)];
    return `${(cx + a * scale).toFixed(1)},${(cy - b * scale * Math.sin(tilt * radians) - z * scale * Math.cos(tilt * radians)).toFixed(1)}`;
  };
  const depth = (x: number, y: number): number => x * Math.sin(spin * radians) + y * Math.cos(spin * radians);
  const on = (x: number, y: number, lift = 0): Point => [x, y, height(x, y) + lift];
  const parts: string[] = [];

  const radii = small ? [0.001, 0.14, 0.24, 0.34, 0.5, 0.75, 1.25] : [0.001, 0.12, 0.18, 0.25, 0.34, 0.46, 0.6, 0.78, 1, 1.25];
  const around = small ? 24 : 32;
  const cells = radii.slice(1).flatMap((outer, i) =>
    Array.from({ length: around }, (_, k) => {
      const inner = radii[i]!;
      const [a, b] = [(k / around) * 2 * Math.PI, ((k + 1) / around) * 2 * Math.PI];
      const corners = [[inner, a], [outer, a], [outer, b], [inner, b]].map(([r, t]) => on(r! * Math.cos(t!), r! * Math.sin(t!)));
      const [mr, mt] = [(inner + outer) / 2, (a + b) / 2];
      const [x, y] = [mr * Math.cos(mt), mr * Math.sin(mt)];
      return { depth: depth(x, y), d: `M${corners.map(screen).join('L')}Z`, fill: color(height(x, y)) };
    }),
  );
  for (const c of cells.sort((p, q) => q.depth - p.depth)) parts.push(`<path d="${c.d}" fill="${c.fill}"${small ? ` stroke="${c.fill}"` : ''}/>`);
  const surface = small ? `<g stroke-width=".4">${parts.join('')}</g>` : `<g stroke="#fff" stroke-width=".7" stroke-linejoin="round">${parts.join('')}</g>`;

  // The swath lies on the surface, across the front right, up to where the surface turns out of sight.
  const along = Array.from({ length: 25 }, (_, k) => -1 + k / 22);
  const edge = (side: number): Point[] => along.map((s) => [0.7 + side * 0.17 + s * 0.14, s * 0.84] as const).map(([x, y]) => on(x, y, 0.015));
  const [left, right] = [edge(-1), edge(1)];
  const satellite: Point = [0.72, 0.05, small ? 1.45 : 1.42];
  const foot = [left[14]!, right[14]!];
  const [sx, sy] = screen(satellite).split(',').map(Number) as [number, number];
  const u = small ? 0.36 : 1;
  const swath = `<path d="M${[...left, ...right.toReversed()].map(screen).join('L')}Z" fill="#ffc64d" fill-opacity=".82" stroke="#e08a1b" stroke-width="${small ? 0.7 : 1.4}" stroke-linejoin="round"/>`
    + `<path d="M${sx},${sy}L${foot.map(screen).join('L')}Z" fill="#ffc64d" fill-opacity=".38"/>`
    + `<g transform="translate(${sx} ${sy}) rotate(-14) scale(${u})" fill="#1f5f8b"><rect x="-6" y="-7" width="12" height="14" rx="2"/><path d="M-6 0H-11M6 0H11" stroke="#1f5f8b" stroke-width="2"/><rect x="-30" y="-6" width="19" height="12" rx="1.5" fill="#3a86c0"/><rect x="11" y="-6" width="19" height="12" rx="1.5" fill="#3a86c0"/></g>`;

  // Buoys a little above or below the surface, each joined to it by its misfit.
  const buoys: readonly Point[] = small
    ? [[-0.8, -0.1, 0.4], [-0.2, -0.78, 0.36]]
    : [[-0.95, 0.15, 0.24], [-0.6, -0.5, 0.26], [-0.02, -0.85, 0.24], [-0.5, 0.62, 0.3], [0.1, -0.4, 0.2]];
  const pins = buoys.map(([x, y, lift]) => {
    const [fx, fy] = screen(on(x, y)).split(',');
    const [tx, ty] = screen(on(x, y, lift)).split(',');
    return `<path d="M${fx},${fy}L${tx},${ty}" stroke="#d6452b" stroke-width="${small ? 1.2 : 2}"/><circle cx="${tx}" cy="${ty}" r="${small ? 3.2 : 5.4}" fill="#d6452b" stroke="#fff" stroke-width="${small ? 0.8 : 1.8}"/>`;
  }).join('');
  const size = small ? '0 0 64 64' : '0 0 320 260';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${size}" role="img" aria-label="Cyclone Viewer: a wind field fitted to buoys and a satellite swath">${surface}${swath}${pins}</svg>\n`;
}

const root = new URL('../', import.meta.url);
writeFileSync(fileURLToPath(new URL('docs/images/logo.svg', root)), draw(false));
const icon = draw(true);
writeFileSync(fileURLToPath(new URL('docs/images/icon.svg', root)), icon);
writeFileSync(fileURLToPath(new URL('src/view/logo.ts', root)), `/** The small logo. Made by scripts/make_logo.ts. */\nexport const LOGO = ${JSON.stringify(icon.trim())};\n`);
