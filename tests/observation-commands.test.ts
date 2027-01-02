import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli/main.ts';
import { readBestTrackFile, readCustomFile } from '../src/core/index.ts';

const data = fileURLToPath(new URL('../data/observations/', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'observed-'));
after(() => rmSync(folder, { recursive: true }));
function run(...args: string[]): { code: number; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const code = main(args, { out: (line) => out.push(line), err: (line) => err.push(line) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const HELENE = [`${data}helene-2024-track.dat`, '--satellites', `${data}helene-2024-fixes.dat`];
const DORIAN = [`${data}dorian-2019-track.csv`, '--stations', `${data}dorian-2019-buoys.csv`];

test('Compare Helene with buoys and satellites', () => {
  const { code, out } = run('compare', ...HELENE, '--stations', `${data}helene-2024-buoys.csv`);
  assert.equal(code, 0);
  assert.equal(out.match(/^420\d\d /gm)!.length, 2);
  assert.equal(out.match(/^(RCM|ASCT)\S* 09-2\d /gm)!.length, 7);
  assert.match(out, /Not used: AMSU: .* \(37 times\)/);
});

test('Adjust Dorian and export it', () => {
  const [path, report, forcing] = ['adjusted.csv', 'report.csv', 'fort.22'].map((n) => join(folder, n)) as [string, string, string];
  const { code, out } = run('adjust', ...DORIAN, '--out', path, '--report', report);
  assert.equal(code, 0, out);
  assert.match(out, /The check supports the adjustment/);
  assert.match(out, /not an estimate of intensity/);
  const [before, now] = [DORIAN[0]!, path].map((p) => readFileSync(p, 'utf8')) as [string, string];
  assert.equal(now.split('\n')[0], before.split('\n')[0]);
  const times = (text: string): number[] => readCustomFile(text).track.fixes.map((f) => f.time);
  assert.deepEqual(times(now), times(before));
  assert.match(readFileSync(report, 'utf8'), /^datetime_utc,quantity,original,adjusted,uncertainty/);
  assert.equal(run('export', path, '--averaging', '1', '--out', forcing).code, 0);
});

test('Helene is already as good as its observations', () => {
  const path = join(folder, 'helene.dat');
  const refused = run('adjust', ...HELENE, '--out', path);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /--insist/);
  assert.ok(!existsSync(path));
  assert.equal(run('adjust', ...HELENE, '--out', path, '--insist').code, 0);
  assert.equal(readBestTrackFile(readFileSync(path, 'utf8')).tracks[0]!.fixes.length, 13);
});

test('wrong use is explained', () => {
  assert.equal(run('compare', DORIAN[0]!).code, 2);
  assert.match(run('compare', DORIAN[0]!).err, /--stations, --satellites or both/);
  assert.equal(run('adjust', ...DORIAN).code, 2);
  const same = join(folder, 'same.csv');
  assert.match(run('adjust', ...DORIAN, '--out', same, '--report', same).err, /same file/);
  assert.match(run('compare', DORIAN[0]!, '--stations', HELENE[2]!).err, /observation file has no column/);
});

test('the maximum wind can be kept', () => {
  const { code, out } = run('adjust', ...DORIAN, '--keep-max-wind', '--out', join(folder, 'kept.csv'));
  assert.equal(code, 1);
  assert.match(out, /does not support/);
});
