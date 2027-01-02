/**
 * Runs every case in docs/adjusting-to-observations.pdf and writes the numbers as JSON.
 * Run: node scripts/adjustment_cases.ts > cases.json
 */
import { readFileSync } from 'node:fs';
import {
  adjustToObservations, allValues, compareWithObservations, METRES_PER_NAUTICAL_MILE, MPS_PER_KNOT, readBestTrackFile,
  assessObservations, fieldMaker, RADIUS_QUANTITIES, readAirportReports, readCustomFile, readObservations, readSatelliteFixes,
  factorTo10M, type GeneralizedFix, type ObservationSet, type Track, type Vortex,
} from '../src/core/index.ts';

const folder = new URL('../data/observations/', import.meta.url);
const text = (name: string): string => readFileSync(new URL(name, folder), 'utf8');
const fixesOf = (track: Track): GeneralizedFix[] =>
  allValues(track).map((v, i) => ({ ...v, time: track.fixes[i]!.time, radiiM: RADIUS_QUANTITIES.map((q) => v[q] ?? 0) }) as unknown as GeneralizedFix);
/** The adjusted values as if they were the original ones, so that a comparison does not undo them. */
const settled = (track: Track): Track => ({ ...track, edits: [], fixes: track.fixes.map((f, i) => ({ ...f, original: allValues(track)[i]! })) });
const VORTICES: readonly Vortex[] = ['symmetric', 'generalized'];

const result: Record<string, unknown> = {};
for (const [storm, file] of [['dorian-2019', 'track.csv'], ['ike-2008', 'track.csv'], ['helene-2024', 'track.dat']] as const) {
  const content = text(`${storm}-${file}`);
  const track: Track = file.endsWith('dat') ? readBestTrackFile(content).tracks[0]! : readCustomFile(content).track;
  const stations = readObservations(text(`${storm}-buoys.csv`));
  const satellites = storm === 'ike-2008' ? undefined : readSatelliteFixes(text(`${storm}-fixes.dat`));
  const sets: Record<string, ObservationSet> = { stations: { stations }, ...(satellites ? { satellites: { satellites }, both: { stations, satellites } } : {}) };
  const cases: Record<string, unknown> = {};
  const fitted: Partial<Record<Vortex, Track>> = {};
  for (const vortex of VORTICES) for (const [name, set] of Object.entries(sets)) {
    for (const maxWind of ['adjust', 'keep'] as const) {
      const a = adjustToObservations(track, set, { maxWind, vortex });
      if (name === 'stations' && maxWind === 'adjust') fitted[vortex] = a.track;
      console.error(storm, vortex, name, maxWind, a.supported, a.checkBefore, a.checkAfter);
      cases[`${vortex} ${name} ${maxWind}`] = {
        supported: a.supported, before: a.checkBefore, after: a.checkAfter, check: a.check, factors: Object.fromEntries(a.factors),
        fitted: a.after.overall,
        values: a.values.map((v) => ({ ...v, from: v.from, to: v.to })),
      };
    }
  }
  const fields = [
    fieldMaker('symmetric', {})(fixesOf(track)), fieldMaker('symmetric', {})(fixesOf(fitted.symmetric!)),
    fieldMaker('generalized', {})(fixesOf(track)), fieldMaker('generalized', {})(fixesOf(fitted.generalized!)),
  ];
  const series = Object.fromEntries([...Map.groupBy(stations.readings, (r) => r.station)].map(([station, list]) => [
    station,
    list.flatMap((r) => {
      const at = fields.map((f) => f.at(r.time, r));
      if (at.some((v) => v === null) || at[0]!.distanceM > 300_000) return [];
      return [{
        time: r.time, pressure: r.pressureHpa, wind: r.wind ? r.wind.speedMps * factorTo10M(r.heightM!) : null,
        calculated: at.map((v) => [v!.pressureHpa, Math.hypot(v!.eastMps, v!.northMps)]),
      }];
    }),
  ]));
  if (storm === 'dorian-2019') {
    // Airports were never used in these fits, which makes them an independent check.
    const airports = readAirportReports(text('dorian-2019-airports.csv'));
    result['airports'] = Object.fromEntries(VORTICES.map((vortex) => [vortex, [track, settled(fitted[vortex]!)].map((t) =>
      compareWithObservations(t, { stations: airports }, { vortex }).sources.map((s) => [s.name, s.pressureHpa]))]));
    console.error(JSON.stringify(result['airports']));
  }
  const assessed = VORTICES.map((vortex) => assessObservations(track, { stations, satellites }, { vortex }).map((s) => [s.name, s.grade, s.reasons]));
  result[storm] = { cases, series, assessed, compared: compareWithObservations(track, { stations, satellites }).sources };
}
// Strongest wind in each quadrant against distance, for Helene as the three radars passed.
{
  const track = readBestTrackFile(text('helene-2024-track.dat')).tracks[0]!;
  const fixes = fixesOf(track);
  const time = Date.parse('2024-09-26T23:37:00Z');
  const [a, b] = [fixes[9]!, fixes[10]!];
  const part = (time - a.time) / (b.time - a.time);
  const center = { lat: a.latitudeDeg + part * (b.latitudeDeg - a.latitudeDeg), lon: a.longitudeDeg + part * (b.longitudeDeg - a.longitudeDeg) };
  const profiles = VORTICES.map((vortex) => fieldMaker(vortex, {})(fixes)).map((field) => [0, 1, 2, 3].map((q) =>
    Array.from({ length: 100 }, (_, k) => {
      const nm = 2 + 1.5 * k;
      const winds = [0, 22.5, 45, 67.5, 90].map((d) => {
        const bearing = ((q * 90 + d) * Math.PI) / 180;
        const v = field.at(time, {
          latitudeDeg: center.lat + (nm * Math.cos(bearing)) / 60.05,
          longitudeDeg: center.lon + (nm * Math.sin(bearing)) / 60.05 / Math.cos((center.lat * Math.PI) / 180),
        })!;
        return Math.hypot(v.eastMps, v.northMps) / 0.8928 / MPS_PER_KNOT;
      });
      return [nm, Math.max(...winds)];
    }),
  ));
  const passes = readSatelliteFixes(text('helene-2024-fixes.dat')).passes.filter((p) => Math.abs(p.time - time) < 600_000);
  result['profiles'] = { profiles, passes };
}
console.log(JSON.stringify({ units: { MPS_PER_KNOT, METRES_PER_NAUTICAL_MILE }, ...result }));
