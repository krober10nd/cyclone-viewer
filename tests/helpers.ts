import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  knotsToMps,
  readBestTrackFile,
  readCustomFile,
  readObservations,
  readSatelliteFixes,
  nauticalMilesToMetres,
  type BestTrack,
  type CustomFileError,
  type CustomFileProblem,
  type CustomReadOptions,
  type Track,
} from '../src/core/index.ts';

const root = new URL('../', import.meta.url);
export const readText = (path: string): string => readFileSync(new URL(path, root), 'utf8');

export const MILTON = readText('data/bal142024.dat.txt');
export const ALBERTO = readText('data/bal012024.dat.txt');
export const OTTO = readText('data/aal162004.dat');
export const BERYL = readText('data/beryl_processed_v2.csv');

export const onlyTrack = (text: string): BestTrack => {
  const file = readBestTrackFile(text);
  assert.equal(file.tracks.length, 1);
  assert.deepEqual(file.refused, []);
  return file.tracks[0]!;
};
export const milton = (): BestTrack => onlyTrack(MILTON);
export const beryl = (options?: CustomReadOptions) => readCustomFile(BERYL, options).track;

/** Index of the fix at a time like "2024-10-07 18:00". */
export function at(track: Track, time: string): number {
  const i = track.fixes.findIndex((f) => f.time === Date.parse(`${time.replace(' ', 'T')}:00Z`));
  assert.ok(i >= 0, `no fix at ${time}`);
  return i;
}

export const near = (actual: number | null | undefined, expected: number, tolerance: number): void => {
  assert.ok(
    actual != null && Math.abs(actual - expected) <= tolerance,
    `${actual} is not within ${tolerance} of ${expected}`,
  );
};

export const nm = nauticalMilesToMetres;
export const kt = knotsToMps;

/** Milton's 34-knot row for 2024-10-07 00:00. */
export const SAMPLE_ROW = MILTON.split('\n').find((line) => /^AL, 14, 2024100700,.* 34, NEQ/.test(line))!;

/** The sample row, with fields replaced by number (from 1). */
export function row(changes: Record<number, string> = {}): string {
  const cells = SAMPLE_ROW.split(',');
  for (const [n, text] of Object.entries(changes)) {
    const i = Number(n) - 1;
    cells[i] = text.padStart(cells[i]!.length);
  }
  return cells.join(',');
}

export const csv = (...lines: string[]): string => lines.join('\n') + '\n';

export function refusal(text: string, problem: CustomFileProblem, options?: CustomReadOptions): CustomFileError {
  let caught: unknown;
  try {
    readCustomFile(text, options);
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, 'the file was accepted');
  assert.equal((caught as CustomFileError).problem, problem, String(caught));
  return caught as CustomFileError;
}

/** A storm in data/observations, with its buoys and satellite fixes. */
export function storm(name: 'dorian-2019' | 'ike-2008' | 'helene-2024') {
  const text = (end: string): string => readText(`data/observations/${name}-${end}`);
  const track: Track = name === 'helene-2024' ? onlyTrack(text('track.dat')) : readCustomFile(text('track.csv')).track;
  return {
    track,
    stations: readObservations(text('buoys.csv')),
    satellites: name === 'ike-2008' ? undefined : readSatelliteFixes(text('fixes.dat')),
  };
}

export const utc = (time: string): number => Date.parse(`${time.replace(' ', 'T')}:00Z`);
