/** A table of what an adjustment did, to keep with the adjusted track. */
import { RADIUS_QUANTITIES, type Quantity } from '../track.ts';
import { METRES_PER_NAUTICAL_MILE, MPS_PER_KNOT } from '../units.ts';
import type { AdjustedValue, Adjustment } from './adjust.ts';

/** In the units that forecasters use. */
export const REPORT_UNITS: Readonly<Partial<Record<Quantity, { label: string; factor: number; digits: number }>>> = {
  latitudeDeg: { label: 'latitude_deg', factor: 1, digits: 3 },
  longitudeDeg: { label: 'longitude_deg', factor: 1, digits: 3 },
  maxWindMps: { label: 'maximum_wind_kt', factor: MPS_PER_KNOT, digits: 1 },
  centralPressureHpa: { label: 'central_pressure_hpa', factor: 1, digits: 1 },
  maxWindRadiusM: { label: 'radius_of_maximum_winds_nm', factor: METRES_PER_NAUTICAL_MILE, digits: 1 },
  ...Object.fromEntries(
    RADIUS_QUANTITIES.map((q) => [
      q,
      { label: `radius_of_${q.slice(10, 12)}_kt_winds_${q.slice(12, 14)}_nm`, factor: METRES_PER_NAUTICAL_MILE, digits: 1 },
    ]),
  ),
};

/** Comma-separated: one row for each fitted value, with its uncertainty as one standard deviation. */
export function composeAdjustmentReport(adjustment: Adjustment): string {
  const row = (v: AdjustedValue): string => {
    const unit = REPORT_UNITS[v.quantity]!;
    const show = (value: number): string => (value / unit.factor).toFixed(unit.digits);
    const time = new Date(v.time).toISOString().slice(0, 19).replace('T', ' ');
    return [time, unit.label, show(v.from), show(v.to), show(v.uncertainty), v.remaining.toFixed(2)].join(',');
  };
  return ['datetime_utc,quantity,original,adjusted,uncertainty,share_of_expected_error_left', ...adjustment.values.map(row), ''].join('\n');
}
