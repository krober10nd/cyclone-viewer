/** Names accepted for the columns of a custom track. Anything else is kept but not used. */
import { QUADRANTS, radiusQuantity, THRESHOLDS_KT, type Quantity } from '../track.ts';
import { MPS_PER_KNOT, METRES_PER_NAUTICAL_MILE } from '../units.ts';

export interface ColumnUnit {
  /** Multiply by this to get the stored unit. */
  readonly factor: number;
  readonly label: string;
}

const METRE: ColumnUnit = { factor: 1, label: 'm' };
const DEGREE: ColumnUnit = { factor: 1, label: 'degrees' };
const MPS: ColumnUnit = { factor: 1, label: 'm/s' };
const HPA: ColumnUnit = { factor: 1, label: 'hPa' };

const LENGTHS: Readonly<Record<string, ColumnUnit>> = {
  _m: METRE,
  _km: { factor: 1000, label: 'km' },
  _nm: { factor: METRES_PER_NAUTICAL_MILE, label: 'nautical miles' },
};
const SPEEDS: Readonly<Record<string, ColumnUnit>> = {
  _mps: MPS,
  _kt: { factor: MPS_PER_KNOT, label: 'knots' },
};
const PRESSURES: Readonly<Record<string, ColumnUnit>> = { _hpa: HPA };

export interface KnownColumn {
  readonly quantity: Quantity;
  readonly unit: ColumnUnit;
}

/** In order of preference: the first is used when this project writes a new file. */
export interface ColumnNames {
  readonly quantity: Quantity;
  /** Need a unit ending. */
  readonly stems: readonly string[];
  /** May stand alone, in the unit given in the 2025 documentation. */
  readonly short: readonly string[];
  readonly units: Readonly<Record<string, ColumnUnit>>;
  readonly shortUnit: ColumnUnit;
}

export const COLUMN_NAMES: readonly ColumnNames[] = [
  { quantity: 'latitudeDeg', stems: [], short: ['latitude', 'lat'], units: {}, shortUnit: DEGREE },
  { quantity: 'longitudeDeg', stems: [], short: ['longitude', 'lon'], units: {}, shortUnit: DEGREE },
  {
    quantity: 'maxWindMps',
    stems: ['maximum_sustained_wind'],
    short: ['wind_speed'],
    units: SPEEDS,
    shortUnit: MPS,
  },
  {
    quantity: 'centralPressureHpa',
    stems: ['minimum_pressure'],
    short: ['mslp'],
    units: PRESSURES,
    shortUnit: HPA,
  },
  {
    quantity: 'outerPressureHpa',
    // The second spelling is the one in existing files.
    stems: ['environmental_pressure', 'enviromental_pressure'],
    short: [],
    units: PRESSURES,
    shortUnit: HPA,
  },
  {
    quantity: 'maxWindRadiusM',
    stems: ['radius_of_maximum_winds'],
    short: ['rmw'],
    units: LENGTHS,
    shortUnit: METRE,
  },
  {
    quantity: 'outerRadiusM',
    stems: ['radius_of_outer_closed_isobar'],
    short: ['roci'],
    units: LENGTHS,
    shortUnit: METRE,
  },
  { quantity: 'gustMps', stems: ['wind_gust'], short: [], units: SPEEDS, shortUnit: MPS },
  ...THRESHOLDS_KT.flatMap((threshold) =>
    QUADRANTS.map(
      (quadrant): ColumnNames => ({
        quantity: radiusQuantity(threshold, quadrant),
        stems: [`radius_of_${threshold}_kt_winds_${quadrant}`],
        short: [`r${threshold}_${quadrant}`],
        units: LENGTHS,
        shortUnit: METRE,
      }),
    ),
  ),
];

const KNOWN: ReadonlyMap<string, KnownColumn> = new Map(
  COLUMN_NAMES.flatMap(({ quantity, stems, short, units, shortUnit }) => [
    ...short.map((name): [string, KnownColumn] => [name, { quantity, unit: shortUnit }]),
    ...[...stems, ...short].flatMap((stem) =>
      Object.entries(units).map(([end, unit]): [string, KnownColumn] => [stem + end, { quantity, unit }]),
    ),
  ]),
);

export const normalizeName = (header: string): string => header.trim().toLowerCase();

export const knownColumn = (header: string): KnownColumn | undefined => KNOWN.get(normalizeName(header));

/** Every accepted name for a quantity, for messages and documentation. */
export function acceptedNames(quantity: Quantity): string[] {
  const names = COLUMN_NAMES.find((c) => c.quantity === quantity)!;
  return [
    ...names.stems.flatMap((stem) => Object.keys(names.units).map((end) => stem + end)),
    ...names.short,
  ];
}

/** The name and unit used when a new custom file is written: the long name in stored units. */
export function outputName(quantity: Quantity): string {
  const names = COLUMN_NAMES.find((c) => c.quantity === quantity)!;
  const end = Object.entries(names.units).find(([, unit]) => unit.factor === 1)?.[0] ?? '';
  return names.stems.length > 0 ? names.stems[0]! + end : names.short[0]!;
}

export const TIME_COLUMN = 'datetime_utc';
export const TIME_PARTS = ['year_utc', 'month_utc', 'day_utc', 'hour_utc', 'minute_utc'] as const;
