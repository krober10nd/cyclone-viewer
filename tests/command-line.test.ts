import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli/main.ts';
import { readCustomFile, readSymmetricForcing } from '../src/core/index.ts';
import { beryl, BERYL, csv, readText } from './helpers.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const MILTON = `${root}data/bal142024.dat.txt`;
const OTTO = `${root}data/aal162004.dat`;
const BERYL_FILE = `${root}data/beryl_processed_v2.csv`;
const folder = mkdtempSync(join(tmpdir(), 'cyclone-'));
after(() => rmSync(folder, { recursive: true }));

function run(...args: string[]): { code: number; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const code = main(args, { out: (line) => out.push(line), err: (line) => err.push(line) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const RUN = ['--start', '2024-10-05T00:00', '--end', '2024-10-10T12:00'];

test('Inspect each kind of file', () => {
  assert.match(run('inspect', MILTON).out, /^MILTON AL14, best track: 28 fixes/);
  const otto = run('inspect', OTTO);
  assert.match(otto.out, /^765 tracks/);
  assert.match(otto.out, /323 rows without a position/);
  assert.match(run('inspect', BERYL_FILE).out, /^BERYL, custom track: 121 fixes/);
  // By content: the same text under a misleading name.
  const path = join(folder, 'milton.csv');
  writeFileSync(path, readFileSync(MILTON));
  assert.match(run('inspect', path).out, /best track: 28 fixes/);
});

test('Forecast file without a choice', () => {
  const none = run('check', OTTO);
  assert.equal(none.code, 1);
  assert.match(none.err, /--technique: .*OFCL/);
  const technique = run('check', OTTO, '--technique', 'OFCL');
  assert.match(technique.err, /--forecast-start: 2004-11-30T18:00/);
  const both = run('check', OTTO, '--technique', 'OFCL', '--forecast-start', '2004-11-30T18:00');
  assert.match(both.out, /forecast OFCL from 2004-11-30 18:00/);
  assert.match(run('check', OTTO, '--technique', 'NONE').err, /no track matches/);
});

test('Check a track with errors', () => {
  const { code, out } = run('check', MILTON);
  assert.equal(code, 1);
  assert.equal(out.match(/^error /gm)!.length, 4);
  assert.match(out, /Not fit for the symmetric vortex: 4 errors, 0 warnings/);
  assert.equal(run('check', `${root}data/bal012024.dat.txt`).code, 0);
});

test('Unknown option', () => {
  const wrong: string[][] = [
    ['check', MILTON, '--colour', 'red'],
    ['inspect', MILTON, '--start', '2024-10-05'],
    ['launch', MILTON],
    ['toString', MILTON],
    ['check'],
    ['check', MILTON, OTTO],
    ['check', MILTON, '--vortex', 'square'],
    ['export', MILTON, '--start', 'tomorrow', '--out', join(folder, 'x')],
    ['export', MILTON, '--start', '2024-02-30', '--out', join(folder, 'x')],
    ['export', MILTON],
    ['convert', MILTON, '--out', join(folder, 'x')],
    ['check', MILTON, '--averaging', '10'],
    ['check', BERYL_FILE, '--averaging', 'ten'],
    [],
  ];
  for (const args of wrong) {
    const { code, out, err } = run(...args);
    assert.equal(code, 2, args.join(' '));
    assert.match(out + err, /Usage:/);
  }
  assert.equal(run('--help').code, 0);
  assert.equal(existsSync(join(folder, 'x')), false);
});

test('export writes the file and the run settings', () => {
  const path = join(folder, 'fort.22');
  const { code, out } = run('export', MILTON, ...RUN, '--out', path);
  assert.equal(code, 0);
  assert.match(out, /wind line {9}2024 10 05 00 1 0\.9/);
  assert.match(out, /run length, days {2}5\.5/);
  assert.equal(readSymmetricForcing(readFileSync(path, 'utf8')).length, 24);
});

test('Output exists', () => {
  const path = join(folder, 'taken');
  writeFileSync(path, 'mine');
  const { code, err } = run('export', MILTON, ...RUN, '--out', path);
  assert.equal(code, 1);
  assert.match(err, /--overwrite/);
  assert.equal(readFileSync(path, 'utf8'), 'mine');
  assert.equal(run('export', MILTON, ...RUN, '--out', path, '--overwrite').code, 0);
  assert.match(readFileSync(path, 'utf8'), /^AL, 14/);
});

test('a refused export writes nothing, and keeps a file it was allowed to replace', () => {
  const path = join(folder, 'kept');
  writeFileSync(path, 'mine');
  const { code, err } = run('export', MILTON, '--out', path, '--overwrite');
  assert.equal(code, 1);
  assert.match(err, /2024-10-05 00:00 to 2024-10-10 18:00/);
  assert.equal(readFileSync(path, 'utf8'), 'mine');
});

test('Beryl to a best track and back', () => {
  const best = join(folder, 'beryl.dat');
  const custom = join(folder, 'beryl.csv');
  const first = run('convert', BERYL_FILE, '--to', 'best-track', '--basin', 'AL', '--number', '2', '--out', best);
  assert.equal(first.code, 0);
  assert.match(first.out, /Rounded: maxWindRadiusM at 48 times, by up to 926 m/);
  assert.equal(run('convert', best, '--to', 'custom', '--out', custom).code, 0);
  const { track } = readCustomFile(readFileSync(custom, 'utf8'));
  assert.deepEqual(track.fixes.map((f) => f.time), beryl().fixes.map((f) => f.time));
  assert.equal(readFileSync(custom, 'utf8').trimEnd().split('\n').length, 122);

  const missing = run('convert', BERYL_FILE, '--to', 'best-track', '--out', join(folder, 'no'));
  assert.equal(missing.code, 1);
  assert.match(missing.err, /basin, cyclone number.*--basin/);
  assert.equal(existsSync(join(folder, 'no')), false);
});

test('Edited file exported by the 2025 application', () => {
  const path = join(folder, 'edited.csv');
  const text = BERYL.trimEnd()
    .split('\n')
    .map((line, i) => `${line},${i === 0 ? 'wind_speed' : i === 50 ? '50' : line.split(',')[8]}`);
  writeFileSync(path, csv(...text));
  const refused = run('check', path);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /--use-column maximum_sustained_wind_mps or --use-column wind_speed/);
  assert.match(run('check', path, '--use-column', 'wind_speed').out, /BERYL, custom track: 121 fixes/);
  assert.equal(run('check', path, '--use-column', 'speed').code, 2);
});

test('a file that is missing, empty or something else is refused plainly', () => {
  assert.match(run('inspect', join(folder, 'absent')).err, /cannot read .*ENOENT/);
  for (const content of ['', 'hello\n', '{"a": 1}\n']) {
    const path = join(folder, 'other');
    writeFileSync(path, content);
    const { code, err } = run('inspect', path);
    assert.equal(code, 1);
    assert.ok(err.length > 0 && !err.includes('    at '));
  }
});

test('the program itself returns the exit code and uses standard error', () => {
  const result = spawnSync(process.execPath, [`${root}src/cli/cyclone.ts`, 'export', MILTON, '--out', join(folder, 'z')], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^the track is not fit/);
});

test('every command in the README and the guides runs', () => {
  const lines = ['README.md', 'docs/user-guide.md', 'docs/surge-forcing.md'].flatMap((f) => readText(f).split('\n')).filter((line) => line.startsWith('node src/cli/cyclone.ts '));
  assert.ok(lines.length >= 8);
  let n = 0;
  for (const line of lines) {
    const args = line.split(/\s+/).slice(2).map((a) => (a.startsWith('data/') ? root + a : a));
    const out = args.indexOf('--out');
    if (out >= 0) args[out + 1] = join(folder, `readme-${n++}-${args[out + 1]}`);
    const { code, err } = run(...args);
    assert.equal(err, '', line);
    assert.ok(code === 0 || args[0] === 'check', line);
  }
});

test('Export for the generalized vortex', () => {
  const helene = fileURLToPath(new URL('../data/observations/helene-2024-track.dat', import.meta.url));
  const [out, input] = [join(folder, 'generalized.22'), join(folder, 'track.22')];
  const result = run('export', helene, '--vortex', 'generalized', '--out', out, '--preprocessor-input', input);
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /NWS +20\n +wind line +2024 09 24 12 1 0\.9 1\n/);
  const [finished, track] = [out, input].map((p) => readFileSync(p, 'utf8').trimEnd().split('\n'));
  assert.deepEqual(finished!.map((l) => l.split(',').slice(0, 17).filter((_, i) => i !== 10)), track!.map((l) => l.split(',').slice(0, 17).filter((_, i) => i !== 10)));
  assert.equal(run('export', helene, '--out', join(folder, 'x.22'), '--preprocessor-input', input).code, 2);
});

test('Option of the other vortex', () => {
  const result = run('export', 'any', '--vortex', 'generalized', '--boundary-layer', '0.9', '--out', join(folder, 'never.22'));
  assert.equal(result.code, 2);
  assert.match(result.err, /fixes it at 0\.9/);
});
