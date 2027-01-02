/**
 * A first judgment of each observation, before anything is fitted to it.
 *
 * It asks whether an observation differs from the track by more than both their errors allow. This is
 * the "background check" of weather analysis. It can only raise a question: where the track is wrong,
 * good observations look doubtful. The user decides what to leave out.
 */
import type { Track } from '../track.ts';
import { varianceFromTrack } from './adjust.ts';
import { prepare, readingName, type CompareOptions, type ObservationSet, type Source } from './compare.ts';

export type Grade = 'good' | 'look' | 'doubtful';

export const ASSESSMENT = {
  /** Differences, in standard deviations, above which a value needs a look or is doubtful. */
  look: 2,
  doubtful: 3.5,
  /** A reading this many of its own expected errors away from both neighbors stands alone. */
  spike: 5,
  /** Share of doubtful readings that makes a whole source doubtful. */
  share: 0.3,
} as const;

export interface AssessedValue {
  readonly quantity: 'pressure' | 'wind' | 'radius' | 'max-wind' | 'max-wind-radius';
  /** Observed less vortex, in hPa or m/s. For the radius of maximum winds, a logarithm. */
  readonly departure: number;
  /** One standard deviation of what the errors of both explain, in the same unit. */
  readonly expected: number;
  /** Size of the departure over that. */
  readonly score: number;
}

export interface AssessedReading {
  /** As in the option discard. */
  readonly name: string;
  readonly time: number;
  readonly grade: Grade;
  readonly values: readonly AssessedValue[];
  readonly reasons: readonly string[];
}

export interface AssessedSource {
  readonly name: string;
  readonly satellite: boolean;
  readonly grade: Grade;
  readonly reasons: readonly string[];
  /** Root mean square of observed less vortex. Null if there is none. */
  readonly pressureHpa: number | null;
  readonly windMps: number | null;
  /** Root mean square of what the errors of track and observation explain. */
  readonly expectedPressureHpa: number | null;
  readonly expectedWindMps: number | null;
  readonly readings: readonly AssessedReading[];
}

const rms = (v: readonly number[]): number | null => (v.length === 0 ? null : Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length));
const mean = (v: readonly number[]): number => v.reduce((s, x) => s + x, 0) / v.length;
const gradeOf = (score: number): Grade => (score >= ASSESSMENT.doubtful ? 'doubtful' : score >= ASSESSMENT.look ? 'look' : 'good');
const WORST: readonly Grade[] = ['good', 'look', 'doubtful'];
const worst = (grades: readonly Grade[]): Grade => WORST[Math.max(0, ...grades.map((g) => WORST.indexOf(g)))]!;

export function assessObservations(track: Track, observed: ObservationSet, options: CompareOptions = {}): AssessedSource[] {
  const p = prepare(track, observed, { ...options, discard: [] });
  const field = p.field(p.fixes);
  const variance = varianceFromTrack(p);

  const valuesOf = (source: Source): AssessedValue[] => {
    const calculated = source.predict(field);
    const spread = variance(source);
    const values: AssessedValue[] = [];
    source.rows.forEach((row, m) => {
      if (row.kind === 'north') return;
      const error = (k: number): number => source.rows[k]!.error * Math.sqrt(1 + spread[k]!);
      const miss = (k: number): number => source.rows[k]!.observed - calculated[k]!;
      if (row.kind === 'east') {
        // Both parts of the wind are judged together. The departure is that of the speed.
        const score = Math.sqrt(((miss(m) / error(m)) ** 2 + (miss(m + 1) / error(m + 1)) ** 2) / 2);
        const speed = (v: readonly number[]): number => Math.hypot(v[m]!, v[m + 1]!);
        const departure = speed(source.rows.map((r) => r.observed)) - speed(calculated);
        values.push({ quantity: 'wind', departure, expected: Math.sqrt((error(m) ** 2 + error(m + 1) ** 2) / 2), score });
      } else {
        values.push({ quantity: row.kind, departure: miss(m), expected: error(m), score: Math.abs(miss(m)) / error(m) });
      }
    });
    return values;
  };

  return [...Map.groupBy(p.sources, (s) => s.name)].map(([name, list]): AssessedSource => {
    const first = list.map(valuesOf);
    const readings = list.map((source, i): AssessedReading => {
      const reasons: string[] = [];
      const grades = first[i]!.map((value) => {
        const near = [first[i - 1], first[i + 1]].map((v) => v?.find((x) => x.quantity === value.quantity));
        const own = source.rows.find((r) => r.kind === (value.quantity === 'wind' ? 'east' : value.quantity))!.error;
        const alone =
          !source.satellite &&
          near.every((v) => v && Math.abs(value.departure - v.departure) > ASSESSMENT.spike * own && Math.sign(value.departure - v.departure) === Math.sign(value.departure - near[0]!.departure));
        if (alone) reasons.push(`the ${value.quantity} stands alone between its neighbors`);
        const grade = gradeOf(value.score);
        if (grade !== 'good') reasons.push(`the ${NAMES[value.quantity]} is ${value.score.toFixed(1)} times the expected difference from the track`);
        return alone ? 'doubtful' : grade;
      });
      return { name: readingName(name, source.time), time: source.time, grade: worst(grades), values: first[i]!, reasons };
    });

    const all = readings.flatMap((r) => r.values);
    const of = (...q: AssessedValue['quantity'][]): AssessedValue[] => all.filter((v) => q.includes(v.quantity));
    const [pressures, winds] = [of('pressure'), of('wind', 'radius', 'max-wind')];
    const reasons: string[] = [];
    const count = (g: Grade): number => readings.filter((r) => r.grade === g).length;
    for (const [what, list2, unit] of [['pressure', pressures, 'hPa'], ['wind', winds, 'm/s']] as const) {
      if (list2.length === 0) continue;
      const bias = mean(list2.map((v) => v.departure));
      if (Math.abs(bias) > mean(list2.map((v) => v.expected))) {
        reasons.push(`its ${what} is ${Math.abs(bias).toFixed(1)} ${unit} ${bias < 0 ? 'lower' : 'higher'} than the track's on average`);
      }
    }
    if (count('doubtful') > 0) reasons.push(`${count('doubtful')} of ${readings.length} ${readings.length === 1 ? 'reading' : 'readings'} doubtful`);
    if (count('look') >= ASSESSMENT.share * readings.length) reasons.push(`${count('look')} of ${readings.length} differ more than usual`);
    const grade: Grade =
      count('doubtful') >= ASSESSMENT.share * readings.length && count('doubtful') > 0
        ? 'doubtful'
        : count('doubtful') > 0 || reasons.length > 0
          ? 'look'
          : 'good';
    return {
      name,
      satellite: list[0]!.satellite,
      grade,
      reasons,
      pressureHpa: rms(pressures.map((v) => v.departure)),
      windMps: rms(winds.map((v) => v.departure)),
      expectedPressureHpa: rms(pressures.map((v) => v.expected)),
      expectedWindMps: rms(winds.map((v) => v.expected)),
      readings,
    };
  });
}

const NAMES: Readonly<Record<AssessedValue['quantity'], string>> = {
  pressure: 'pressure',
  wind: 'wind',
  radius: 'wind at a wind radius',
  'max-wind': 'strongest wind',
  'max-wind-radius': 'radius of maximum winds',
};
