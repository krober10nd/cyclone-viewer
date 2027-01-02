/**
 * Takes the pictures of the viewer for the README and the technical document. Needs Chrome or Chromium.
 * Run: node scripts/make_pictures.ts
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composePage } from '../src/view/page.ts';
import { openPage, type Page } from '../tests/chrome.ts';

const root = new URL('../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');
const folder = mkdtempSync(join(tmpdir(), 'pictures-'));
const shoot = async (name: string, storm: string, ends: readonly string[], vortex: 'symmetric' | 'generalized', size: { width: number; height: number; scale?: number; mobile?: boolean }, prepare: (p: Page) => Promise<void>, more: { name: string; text: string }[] = []): Promise<void> => {
  const files = [...ends.map((end) => ({ name: `${storm}-${end}`, text: read(`data/observations/${storm}-${end}`) })), ...more];
  const path = join(folder, 'page.html');
  writeFileSync(path, composePage({ files, vortex, discard: [] }, read));
  const page = await openPage(`file://${path}`, size);
  await page.until('!viewer.S.working && viewer.S.adjustment !== null', 120);
  await prepare(page);
  await new Promise((r) => setTimeout(r, 600));
  writeFileSync(fileURLToPath(new URL(`docs/images/${name}.png`, root)), await page.picture());
  if (page.errors.length > 0) throw new Error(page.errors.join('\n'));
  await page.close();
  console.log(name);
};
const MESH = ['fort.14', 'fort.15'].map((name) => ({ name, text: read(`data/example-mesh/${name}`) }));
const DORIAN = ['track.csv', 'buoys.csv', 'airports.csv', 'fixes.dat', 'infrared.json'];
const look = (latitude: number, longitude: number, zoom: number): string =>
  `viewer.S.view = { latitudeDeg: ${latitude}, longitudeDeg: ${longitude}, radius: viewer.S.view.radius * ${zoom} }; viewer.draw()`;

await shoot('viewer', 'dorian-2019', DORIAN, 'symmetric', { width: 1480, height: 860 }, async (p) => {
  await p.press('#tabs button[data-v=adjust]');
  await p.press('#show button[data-v=both]');
  await p.run(look(34.6, -76.3, 1.45));
});
await shoot('series', 'dorian-2019', DORIAN, 'symmetric', { width: 1480, height: 860 }, async (p) => {
  await p.press('#show button[data-v=after]');
  await p.run(`document.querySelector('[data-layer=infrared]').click(); ${look(33.2, -76.6, 1.5)}; viewer.pick('41025')`);
});
await shoot('change', 'helene-2024', ['track.dat', 'buoys.csv', 'fixes.dat'], 'generalized', { width: 1000, height: 700 }, async (p) => {
  await p.press('#show button[data-v=change]');
  await p.run(`viewer.S.time = Date.UTC(2024, 8, 26, 23, 36); document.body.classList.add('noleft', 'noright'); ${look(28.2, -84.2, 1.1)}`);
});
await shoot('phone', 'dorian-2019', DORIAN, 'symmetric', { width: 390, height: 800, scale: 2, mobile: true }, async (p) => {
  await p.press('#show button[data-v=after]');
  await p.run(look(34.6, -76.3, 1.5));
});
await shoot('run', 'dorian-2019', DORIAN, 'symmetric', { width: 1280, height: 800 }, async (p) => {
  await p.press('#show button[data-v=after]');
  await p.press('#tabs button[data-v=run]');
}, MESH);
await shoot('dvorak', 'dorian-2019', DORIAN, 'symmetric', { width: 1000, height: 640 }, async (p) => {
  await p.press('#show button[data-v=after]');
  await p.run(`document.body.classList.add('noleft', 'noright'); for (const l of ['shading', 'barbs', 'isobars', 'radii', 'stations', 'airports', 'satellites']) viewer.S.layers[l] = false; ${look(35.2, -75.9, 3)}`);
});
{
  const path = join(folder, 'first.html');
  writeFileSync(path, composePage({ files: [], vortex: 'symmetric', discard: [] }, read));
  const page = await openPage(`file://${path}`, { width: 1000, height: 640, greet: true });
  await new Promise((r) => setTimeout(r, 600));
  writeFileSync(fileURLToPath(new URL('docs/images/welcome.png', root)), await page.picture());
  await page.close();
}
rmSync(folder, { recursive: true });
