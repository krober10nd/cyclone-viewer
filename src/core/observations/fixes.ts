/**
 * Reads satellite winds as storm fixes: wind radii, maximum wind and radius of maximum winds from
 * each satellite pass, in the fix format of the Automated Tropical Cyclone Forecasting system.
 *
 * Format: https://science.nrlmry.navy.mil/atcf/docs/database/new/newfdeck.txt
 */
import { THRESHOLDS_KT, type Threshold } from '../track.ts';
import { knotsToMps, nauticalMilesToMetres } from '../units.ts';

export interface Sensor {
  readonly name: string;
  /** Averaging period that its winds stand for, in minutes. */
  readonly averagingMinutes: 1 | 10;
  /** Strongest threshold whose radius is used. */
  readonly strongestKt: Threshold;
  /** Width in metres of the area that one value averages over. */
  readonly footprintM: number;
  /** Whether its strongest wind and the radius of it are used. */
  readonly peak: boolean;
}

const scatterometer = (name: string): Sensor => ({
  name, averagingMinutes: 10, strongestKt: 34, footprintM: 25_000, peak: false,
});
const radiometer = (name: string, footprintM: number, strongestKt: Threshold = 64): Sensor => ({
  name, averagingMinutes: 10, strongestKt, footprintM, peak: true,
});
const radar = (name: string): Sensor => ({
  name, averagingMinutes: 1, strongestKt: 64, footprintM: 3_000, peak: true,
});

/** Satellite products that measure the wind at the sea surface, by fix type. See docs/observations.md. */
export const SENSORS: Readonly<Record<string, Sensor>> = {
  ASCT: scatterometer('Advanced Scatterometer'),
  OSCT: scatterometer('OceanSat scatterometer'),
  QSCT: scatterometer('QuikSCAT'),
  ERS2: scatterometer('European Remote Sensing satellite 2'),
  SMAP: radiometer('Soil Moisture Active Passive', 40_000),
  SMOS: radiometer('Soil Moisture and Ocean Salinity', 43_000),
  AMSR: radiometer('Advanced Microwave Scanning Radiometer', 35_000),
  WSAT: radiometer('WindSat', 40_000),
  SEN1: radar('Sentinel-1'),
  RS2: radar('RADARSAT-2'),
  RCM: radar('RADARSAT Constellation'),
  SAR: radar('Synthetic aperture radar'),
};

/** One value from a pass, in stored units. */
export type PassValue =
  | { readonly kind: 'radius'; readonly thresholdKt: Threshold; readonly quadrant: 0 | 1 | 2 | 3; readonly radiusM: number }
  | { readonly kind: 'max-wind'; readonly speedMps: number }
  | { readonly kind: 'max-wind-radius'; readonly radiusM: number };

export interface Pass {
  readonly type: string;
  readonly sensor: Sensor;
  readonly time: number;
  readonly values: readonly PassValue[];
}

export interface FixLeftOut {
  readonly line: number;
  readonly type: string;
  readonly time: number | null;
  readonly reason: string;
}

export interface SatelliteFixes {
  readonly passes: readonly Pass[];
  readonly leftOut: readonly FixLeftOut[];
}

const QUADRANT_CODES: Readonly<Record<string, number>> = { NEQ: 0, SEQ: 1, SWQ: 2, NWQ: 3 };

export function readSatelliteFixes(text: string): SatelliteFixes {
  const leftOut: FixLeftOut[] = [];
  const found = new Map<string, { type: string; sensor: Sensor; time: number; values: Map<string, PassValue> }>();
  let rows = 0;
  text.split(/\r\n?|\n/).forEach((row, index) => {
    if (row.trim() === '') return;
    const line = index + 1;
    const cells = row.split(',').map((c) => c.trim());
    const cell = (field: number): string => cells[field - 1] ?? '';
    const type = cell(5);
    const time = parseTime(cell(3));
    if (!/^[A-Z]{2}$/.test(cell(1)) || time === null || !/^\d\d$/.test(cell(4))) {
      throw new SyntaxError(`line ${line} is not a fix row`);
    }
    rows++;
    const drop = (reason: string): void => void leftOut.push({ line, type, time, reason });
    const sensor = Object.hasOwn(SENSORS, type) ? SENSORS[type]! : undefined;
    if (!sensor) return drop('not a satellite measurement of surface wind');
    const number = (field: number): number | null => {
      const value = cell(field);
      if (value === '') return null;
      if (!/^\d+$/.test(value)) throw new SyntaxError(`line ${line}: "${value}" in field ${field} is not a whole number`);
      // Zero stands for "not given". Files use it where land or the edge of the pass hides the radius.
      return Number(value) || null;
    };
    const key = `${type} ${time}`;
    const pass = found.get(key) ?? { type, sensor, time, values: new Map<string, PassValue>() };
    found.set(key, pass);
    const add = (name: string, value: PassValue): void => {
      if (!pass.values.has(name)) return void pass.values.set(name, value);
      // Two analysts may describe one pass. The first is kept, and the second said so.
      if (JSON.stringify(pass.values.get(name)) !== JSON.stringify(value)) drop(`${name} was already given for this pass`);
    };

    const flagged = cell(7);
    const speed = number(12);
    const peakRadius = number(28);
    if (sensor.peak && cell(6).includes('I') && flagged !== 'F' && flagged !== 'I' && cell(13) !== '3') {
      if (speed !== null) add('maximum wind', { kind: 'max-wind', speedMps: knotsToMps(speed) });
    }
    if (sensor.peak && peakRadius !== null && flagged !== 'F') {
      add('radius of maximum winds', { kind: 'max-wind-radius', radiusM: nauticalMilesToMetres(peakRadius) });
    }

    const threshold = THRESHOLDS_KT.find((t) => String(t) === cell(17));
    if (!threshold || !cell(6).includes('R')) return;
    if (flagged === 'F' || flagged === 'R') return drop('the wind radii are marked as doubtful');
    if (cell(27) === '3') return drop('the confidence in the wind radii is poor');
    if (threshold > sensor.strongestKt) {
      return drop(`${threshold} knots is beyond what this kind of sensor measures well`);
    }
    const first = QUADRANT_CODES[cell(18)];
    if (first === undefined) return drop(`wind radii coded ${cell(18) || 'blank'} are not by quadrant`);
    for (let k = 0; k < 4; k++) {
      const radius = number(19 + k);
      if (radius === null) continue;
      const quadrant = ((first + k) % 4) as 0 | 1 | 2 | 3;
      const name = `${threshold}-knot radius, ${['northeast', 'southeast', 'southwest', 'northwest'][quadrant]}`;
      if (cell(23 + k) !== '') {
        drop(`${name}: cut off by land or the edge of the pass`);
        continue;
      }
      add(name, { kind: 'radius', thresholdKt: threshold, quadrant, radiusM: nauticalMilesToMetres(radius) });
    }
  });
  if (rows === 0) throw new SyntaxError('the file of fixes is empty');
  const passes = [...found.values()]
    .filter((p) => p.values.size > 0)
    .map((p): Pass => ({ type: p.type, sensor: p.sensor, time: p.time, values: [...p.values.values()] }))
    .sort((a, b) => a.time - b.time || (a.type < b.type ? -1 : 1));
  return { passes, leftOut };
}

function parseTime(text: string): number | null {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(text);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
  const time = Date.parse(`${iso}:00Z`);
  return Number.isNaN(time) || !new Date(time).toISOString().startsWith(iso) ? null : time;
}
