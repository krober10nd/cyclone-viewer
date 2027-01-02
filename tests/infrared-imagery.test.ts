import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run as command } from '../src/cli/main.ts';
import { dvorakShade, readInfrared, temperatureAt } from '../src/core/index.ts';
import { near, readText, utc } from './helpers.ts';

const folder = mkdtempSync(join(tmpdir(), 'infrared-'));
after(() => rmSync(folder, { recursive: true }));
const DORIAN = readText('data/observations/dorian-2019-infrared.json');
const track = fileURLToPath(new URL('../data/observations/dorian-2019-track.csv', import.meta.url));

test('Shades of the Dvorak technique', () => {
  const names = [-35, -50, -60, -67, -73, -78, -85].map((c) => dvorakShade(c + 273.15).name);
  assert.deepEqual(names, ['dark gray', 'medium gray', 'light gray', 'black', 'white', 'cold medium gray', 'cold dark gray']);
  assert.ok(dvorakShade(300).gray < dvorakShade(285).gray); // Warm water is darker than low cloud.
});

test('Hurricane Dorian at Cape Hatteras', () => {
  const images = readInfrared(DORIAN);
  assert.equal(images.length, 1);
  const image = images[0]!;
  assert.deepEqual([image.columns, image.rows, image.time], [55, 55, utc('2019-09-06 12:00')]);
  assert.deepEqual([Math.min(...image.kelvin), Math.max(...image.kelvin)], [205.5, 298.5]);
  near(temperatureAt(image, { latitudeDeg: image.southDeg, longitudeDeg: image.westDeg }), image.kelvin[0]!, 1e-9);
  assert.ok(Number.isNaN(temperatureAt(image, { latitudeDeg: 10, longitudeDeg: -75 })));
});

test('Image with missing rows', () => {
  const file = JSON.parse(DORIAN);
  file.images[0].rows = 56;
  assert.throws(() => readInfrared(JSON.stringify(file)), /3025 values, not 55 by 56/);
  file.images[0].rows = 55;
  file.images[0].kelvin = file.images[0].kelvin.replace('298.5', '29.85');
  assert.throws(() => readInfrared(JSON.stringify(file)), /outside 150 to 350/);
});

/** An answer in the form of the archive, for the time and the part that the address asks for. */
function answer(url: string): string {
  const [, y, m, d, h] = /B1\.(\d+)\.(\d+)\.(\d+)\.(\d+)\./.exec(url)!;
  const hours = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h)) / 3_600_000;
  const [lat, lon] = [...decodeURIComponent(url).matchAll(/\[(\d+):(\d+):(\d+)\]/g)].slice(1).map(([, a, step, b]) => {
    const list: number[] = [];
    for (let i = Number(a); i <= Number(b); i += Number(step)) list.push(i);
    return list;
  }) as [number[], number[]];
  const degrees = (list: number[], first: number): string => list.map((i) => (first + i * 0.07).toFixed(2)).join(', ');
  return [
    `irwin_cdr.irwin_cdr[1][${lat.length}][${lon.length}]`,
    ...lat.map((_, j) => `[0][${j}], ${lon.map(() => 2500 + j).join(', ')}`),
    '', 'irwin_cdr.time[1]', `${hours}`,
    '', `irwin_cdr.lat[${lat.length}]`, degrees(lat, -70),
    '', `irwin_cdr.lon[${lon.length}]`, degrees(lon, -180), '',
  ].join('\n');
}
const lines = { out: [] as string[], err: [] as string[] };
const io = { out: (l: string) => void lines.out.push(l), err: (l: string) => void lines.err.push(l) };

test('Images of a track', async () => {
  const out = join(folder, 'images.json');
  assert.equal(await command(['imagery', track, '--out', out], io, async (url) => answer(url)), 0, lines.err.join());
  const images = readInfrared(readFileSync(out, 'utf8'));
  assert.equal(images.length, 17); // Two days, from 06:00 to 06:00.
  assert.equal(images[1]!.time - images[0]!.time, 3 * 3_600_000);
  near(images[0]!.kelvin[0], 225, 1e-9);
  near(images[0]!.southDeg, 22.7, 0.1); // 8 degrees south of the first fix.
});

test('Archive that cannot be reached', async () => {
  const out = join(folder, 'none.json');
  let count = 0;
  const code = await command(['imagery', track, '--out', out], io, async () => {
    count++;
    throw new SyntaxError('no route');
  });
  assert.deepEqual([code, count, existsSync(out)], [1, 3, false]);
  assert.match(lines.out.join('\n'), /No image for .*no route/);
});
