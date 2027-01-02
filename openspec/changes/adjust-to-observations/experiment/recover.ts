/**
 * Makes an official track wrong on purpose, and sees how far real observations bring it back.
 * This measures what observations can correct. It is not a measure of truth, because the official
 * track had probably used the same observations. Run: node <this file> [draws] [symmetric or generalized]
 */
import { readFileSync } from 'node:fs';
import {
  adjustToObservations, allValues, distanceM, editTrack, readBestTrackFile, readCustomFile, readObservations,
  readSatelliteFixes, RADIUS_QUANTITIES, type ObservationSet, type Track,
} from '../../../../src/core/index.ts';

const folder = new URL('../../../../data/observations/', import.meta.url);
const text = (name: string): string => readFileSync(new URL(name, folder), 'utf8');
let seed = 7;
const uniform = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const vortex = process.argv[3] === 'generalized' ? 'generalized' : 'symmetric';
const normal = (): number => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());

const baked = (track: Track): Track => ({
  ...track, edits: [], fixes: track.fixes.map((f, i) => ({ ...f, original: allValues(track)[i]! })),
});

/** Errors of the expected size, smooth over 12 hours. */
function disturb(track: Track): Track {
  const n = track.fixes.length;
  const smooth = (sd: number): number[] => {
    const raw = track.fixes.map(() => normal());
    const weight = (i: number, j: number): number => Math.exp(-(((track.fixes[i]!.time - track.fixes[j]!.time) / 3.6e6 / 12) ** 2));
    return raw.map((_, i) => {
      let sum = 0, squares = 0;
      for (let j = 0; j < n; j++) { sum += weight(i, j) * raw[j]!; squares += weight(i, j) ** 2; }
      return (sd * sum) / Math.sqrt(squares);
    });
  };
  const [east, north, wind, deficit, radius] = [smooth(20), smooth(20), smooth(0.1), smooth(0.1), smooth(0.35)];
  /** One error for each quadrant, the same at every threshold. */
  const reach = vortex === 'symmetric' ? [] : [0, 1, 2, 3].map(() => smooth(0.3));
  const now = allValues(track);
  let result = track;
  now.forEach((v, i) => {
    const set = (quantity: Parameters<typeof editTrack>[1]['quantity'], value: number): void => {
      result = editTrack(result, { fixIndex: i, quantity, value, origin: 'manual', reason: 'disturbed' });
    };
    set('latitudeDeg', v.latitudeDeg! + north![i]! / 111.2);
    set('longitudeDeg', v.longitudeDeg! + east![i]! / 111.2 / Math.cos((v.latitudeDeg! * Math.PI) / 180));
    set('maxWindMps', v.maxWindMps! * Math.exp(wind![i]!));
    set('centralPressureHpa', 1013 - (1013 - v.centralPressureHpa!) * Math.exp(deficit![i]!));
    if (vortex === 'symmetric') set('maxWindRadiusM', v.maxWindRadiusM! * Math.exp(radius![i]!));
    else for (const q of RADIUS_QUANTITIES) if (v[q]) set(q, v[q]! * Math.exp(reach[RADIUS_QUANTITIES.indexOf(q) % 4]![i]!));
  });
  return baked(result);
}

function errors(track: Track, truth: Track, from: number, to: number): number[] {
  const [a, b] = [allValues(track), allValues(truth)];
  const sums = [0, 0, 0, 0];
  let count = 0;
  truth.fixes.forEach((f, i) => {
    if (f.time < from || f.time > to) return;
    count++;
    sums[0]! += (distanceM(a[i] as never, b[i] as never) / 1000) ** 2;
    sums[1]! += (100 * Math.log(a[i]!.maxWindMps! / b[i]!.maxWindMps!)) ** 2;
    sums[2]! += (a[i]!.centralPressureHpa! - b[i]!.centralPressureHpa!) ** 2;
    const sizes = vortex === 'symmetric' ? (['maxWindRadiusM'] as const) : RADIUS_QUANTITIES.filter((q) => b[i]![q]);
    sums[3]! += sizes.reduce((sum, q) => sum + (100 * Math.log(a[i]![q]! / b[i]![q]!)) ** 2, 0) / sizes.length;
  });
  return sums.map((s) => s / count);
}

const DRAWS = Number(process.argv[2] ?? 30);
for (const [storm, file, from, to] of [
  ['helene-2024', 'helene-2024-track.dat', '2024-09-25T00:00Z', '2024-09-27T00:00Z'],
  ['dorian-2019', 'dorian-2019-track.csv', '2019-09-05T12:00Z', '2019-09-06T18:00Z'],
  ['ike-2008', 'ike-2008-track.csv', '2008-09-11T18:00Z', '2008-09-13T06:00Z'],
] as const) {
  const truth: Track = file.endsWith('.dat') ? readBestTrackFile(text(file)).tracks[0]! : readCustomFile(text(file)).track;
  const stations = readObservations(text(`${storm}-buoys.csv`));
  const satellites = storm === 'ike-2008' ? undefined : readSatelliteFixes(text(`${storm}-fixes.dat`));
  const sets: [string, ObservationSet][] = [['stations', { stations }]];
  if (satellites) sets.push(['satellites', { satellites }], ['both', { stations, satellites }]);
  const total = new Map<string, number[]>();
  const add = (name: string, e: number[]): void => void total.set(name, e.map((v, k) => v + (total.get(name)?.[k] ?? 0)));
  for (let d = 0; d < DRAWS; d++) {
    const wrong = disturb(truth);
    add('disturbed', errors(wrong, truth, Date.parse(from), Date.parse(to)));
    for (const [name, set] of sets) add(name, errors(adjustOnly(wrong, set), truth, Date.parse(from), Date.parse(to)));
  }
  for (const [name, sums] of total) {
    const [position, wind, pressure, radius] = sums.map((s) => Math.sqrt(s / DRAWS));
    console.log(`${storm} ${name.padEnd(11)} position ${position!.toFixed(0)} km | maximum wind ${wind!.toFixed(1)} % | pressure ${pressure!.toFixed(1)} hPa | ${vortex === 'symmetric' ? 'radius of maximum winds' : 'wind radii'} ${radius!.toFixed(0)} %`);
  }
}

function adjustOnly(track: Track, set: ObservationSet): Track {
  return adjustToObservations(track, set, { check: false, vortex }).track;
}
