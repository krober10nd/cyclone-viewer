/** The generalized vortex against values calculated from the text of ADCIRC's source. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  composeGeneralized,
  generalizedAt,
  readGeneralizedForcing,
  readTrackRows,
  solveGeneralized,
  type GeneralizedFix,
  type SolvedFix,
} from '../src/core/index.ts';
import { near, nm, kt, readText } from './helpers.ts';

interface Case {
  storm: string;
  rows: string[];
  finished: string[];
  places: [number, number][];
  values: { hour: number; eastNorthPressure: [number, number, number][] }[];
}
const { cases }: { cases: Case[] } = JSON.parse(readText('tests/reference/generalized.json'));
const HOUR = 3_600_000;

const groupsOf = (c: Case) => [...Map.groupBy(readTrackRows(c.rows.join('\n')), (r) => r.hours).values()];
const fixesOf = (c: Case): GeneralizedFix[] =>
  groupsOf(c).map((group) => ({
    time: group[0]!.hours * HOUR,
    latitudeDeg: group[0]!.latitudeTenths / 10,
    longitudeDeg: group[0]!.longitudeTenths / 10,
    maxWindMps: kt(group[0]!.windKt),
    centralPressureHpa: group[0]!.pressureHpa,
    maxWindRadiusM: nm(group[0]!.maxWindRadiusNm),
    radiiM: [34, 50, 64].flatMap((t) => (group.find((r) => r.thresholdKt === t)?.radiiNm ?? [0, 0, 0, 0]).map(nm)),
  }));

/** Largest differences from the reference, in m/s and hPa. */
function differences(c: Case, solved: readonly SolvedFix[]): { wind: number; pressure: number } {
  let [wind, pressure] = [0, 0];
  for (const { hour, eastNorthPressure } of c.values) {
    c.places.forEach(([latitudeDeg, longitudeDeg], i) => {
      const v = generalizedAt(solved, hour * HOUR, { latitudeDeg, longitudeDeg })!;
      const [e, n, p] = eastNorthPressure[i]!;
      wind = Math.max(wind, Math.hypot(v.eastMps - e, v.northMps - n));
      pressure = Math.max(pressure, Math.abs(v.pressureHpa - p));
    });
  }
  return { wind, pressure };
}

test('Same file as the preprocessor', () => {
  assert.equal(cases.length, 4);
  let [rows, same] = [0, 0];
  for (const c of cases) {
    const text = composeGeneralized(groupsOf(c), solveGeneralized(fixesOf(c)));
    const lines = text.trimEnd().split('\n');
    assert.equal(lines.length, c.finished.length);
    lines.forEach((line, i) => {
      rows++;
      if (line === c.finished[i]) same++;
      // Where the wind at a radius is the maximum itself, ADCIRC's search ends on rounding error.
      assert.equal(line.slice(0, 187), c.finished[i]!.slice(0, 187));
      const numbers = (l: string): number[] => l.slice(187).split(',').map(Number);
      numbers(line).forEach((n, k) => near(n, numbers(c.finished[i]!)[k]!, k < 4 ? 0.1 : 0.002));
    });
  }
  assert.deepEqual([rows, same], [111, 110]);
});

test('Same wind and pressure as the model', () => {
  let count = 0;
  for (const c of cases) {
    const read = readGeneralizedForcing(c.finished.join('\n'));
    for (const solved of [read, solveGeneralized(fixesOf(c))]) {
      const { wind, pressure } = differences(c, solved);
      assert.ok(wind < 0.001 && pressure < 0.001, `${c.storm}: ${wind} m/s, ${pressure} hPa`);
    }
    count += c.values.length * c.places.length;
  }
  assert.ok(count > 5000);
});

test('Without steps, for a fit', () => {
  for (const c of cases) {
    const { wind, pressure } = differences(c, solveGeneralized(fixesOf(c), true));
    assert.ok(wind < 0.7 && pressure < 0.6, `${c.storm}: ${wind} m/s, ${pressure} hPa`);
  }
  // Half a percent more wind changes the solution by little, and without a jump.
  const fixes = fixesOf(cases[0]!);
  const place = { latitudeDeg: fixes[5]!.latitudeDeg + 0.5, longitudeDeg: fixes[5]!.longitudeDeg + 0.5 };
  const winds = Array.from({ length: 21 }, (_, k) => {
    const changed = fixes.map((f) => ({ ...f, maxWindMps: f.maxWindMps * (1 + k * 2.5e-4) }));
    const v = generalizedAt(solveGeneralized(changed, true), fixes[5]!.time, place)!;
    return Math.hypot(v.eastMps, v.northMps);
  });
  const steps = winds.slice(1).map((w, k) => w - winds[k]!);
  for (let k = 1; k < steps.length; k++) near(steps[k], steps[k - 1]!, 1e-5);
});
