/** Each reference file through the public interface: read, edit, check, write and read again. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  editTrack,
  QUANTITIES,
  readBestTrackFile,
  readCustomFile,
  validateTrack,
  valuesAt,
  writeBestTrackFile,
  writeCustomFile,
  type Quantity,
  type Track,
} from '../src/core/index.ts';
import { ALBERTO, BERYL, kt, MILTON, near, nm, OTTO } from './helpers.ts';

const EDITS: Partial<Record<Quantity, number>> = { latitudeDeg: 24.5, maxWindMps: kt(85), maxWindRadiusM: nm(22) };
const FIX = 6;

function edited<S>(track: Track<S>): Track<S> {
  let next = track;
  for (const [quantity, value] of Object.entries(EDITS)) {
    next = editTrack(next, { fixIndex: FIX, quantity: quantity as Quantity, value, origin: 'manual', reason: 'test' });
  }
  validateTrack(next, 'symmetric');
  return next;
}

function onlyEditsDiffer(before: Track, after: Track): void {
  assert.equal(after.fixes.length, before.fixes.length);
  before.fixes.forEach((fix, i) => {
    assert.equal(after.fixes[i]!.time, fix.time);
    const actual = valuesAt(after, i);
    for (const q of QUANTITIES) {
      const expected = i === FIX && q in EDITS ? EDITS[q]! : fix.original[q];
      if (expected === null) assert.equal(actual[q], null);
      else near(actual[q], expected, 1e-6);
    }
  });
}

for (const [name, text] of [['Milton', MILTON], ['Alberto', ALBERTO], ['Otto', OTTO]] as const) {
  test(`${name}: only the edits differ`, () => {
    const file = readBestTrackFile(text);
    const k = file.tracks.findIndex((t) => t.fixes.length > FIX);
    const again = readBestTrackFile(writeBestTrackFile(file, [edited(file.tracks[k]!)]).text);
    assert.equal(again.tracks.length, file.tracks.length);
    onlyEditsDiffer(file.tracks[k]!, again.tracks[k]!);
    file.tracks.forEach((track, i) => {
      if (i !== k) assert.deepEqual(again.tracks[i]!.fixes, track.fixes);
    });
  });
}

test('Beryl: only the edits differ', () => {
  const { track } = readCustomFile(BERYL);
  onlyEditsDiffer(track, readCustomFile(writeCustomFile(edited(track))).track);
});
