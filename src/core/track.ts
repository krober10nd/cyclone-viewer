/**
 * The track model: fixes, missing values and edits.
 *
 * Every value is a number or null. Null means the source did not give it. Zero is kept only where
 * it is a measurement, which happens for one thing: a wind radius in a quadrant that the threshold
 * does not reach, while it does reach another quadrant.
 */
import { checkLatitude, normalizeLongitude } from './units.ts';

export const THRESHOLDS_KT = [34, 50, 64] as const;
export type Threshold = (typeof THRESHOLDS_KT)[number];

/** Always in this order. */
export const QUADRANTS = ['ne', 'se', 'sw', 'nw'] as const;
export type Quadrant = (typeof QUADRANTS)[number];

export type RadiusQuantity = `windRadius${Threshold}${Quadrant}M`;

/** Names carry the stored unit. */
export type Quantity =
  | 'latitudeDeg'
  | 'longitudeDeg'
  | 'maxWindMps'
  | 'centralPressureHpa'
  | 'outerPressureHpa'
  | 'outerRadiusM'
  | 'maxWindRadiusM'
  | 'gustMps'
  | RadiusQuantity;

export const radiusQuantity = (threshold: Threshold, quadrant: Quadrant): RadiusQuantity =>
  `windRadius${threshold}${quadrant}M`;

export const RADIUS_QUANTITIES: readonly RadiusQuantity[] = THRESHOLDS_KT.flatMap((t) =>
  QUADRANTS.map((q) => radiusQuantity(t, q)),
);

export const QUANTITIES: readonly Quantity[] = [
  'latitudeDeg',
  'longitudeDeg',
  'maxWindMps',
  'centralPressureHpa',
  'outerPressureHpa',
  'outerRadiusM',
  'maxWindRadiusM',
  'gustMps',
  ...RADIUS_QUANTITIES,
];

export type Values = Readonly<Record<Quantity, number | null>>;
export type QuadrantRadii = readonly [number | null, number | null, number | null, number | null];

export interface Fix {
  /** Valid time in milliseconds, Coordinated Universal Time. */
  readonly time: number;
  /** As read from the source. Edits are kept in the track, never here. */
  readonly original: Values;
}

export type EditOrigin = 'manual' | 'column-choice' | 'calculation';

export interface Edit {
  readonly fixIndex: number;
  readonly quantity: Quantity;
  readonly value: number | null;
  readonly origin: EditOrigin;
  readonly reason: string;
  /** One standard deviation, in the unit of the quantity. */
  readonly uncertainty: number | null;
}

export interface TrackIdentity {
  readonly basin: string | null;
  readonly cycloneNumber: number | null;
  readonly technique: string | null;
  readonly name: string | null;
  /** Start of a forecast, in milliseconds. Null for best tracks and custom tracks. */
  readonly startTime: number | null;
}

export type TrackKind = 'best-track' | 'forecast' | 'custom';

/**
 * S is what a file reader needs to write the track back: see BestTrackSource and CustomSource.
 */
export interface Track<S = unknown> {
  readonly kind: TrackKind;
  readonly identity: TrackIdentity;
  /** Averaging period of the maximum wind in minutes, or null if unknown. Never converted here. */
  readonly windAveragingMinutes: number | null;
  readonly fixes: readonly Fix[];
  /** Oldest first. The newest edit of a quantity is its current value. */
  readonly edits: readonly Edit[];
  readonly source: S;
}

export interface EditRequest {
  readonly fixIndex: number;
  readonly quantity: Quantity;
  readonly value: number | null;
  readonly origin: EditOrigin;
  readonly reason: string;
  readonly uncertainty?: number | null;
}

const EMPTY: Values = Object.freeze(
  Object.fromEntries(QUANTITIES.map((q) => [q, null])),
) as Values;

/** Quantities for which zero cannot be a measurement, so that a zero in a file means "not given". */
const ZERO_IS_MISSING: readonly Quantity[] = [
  'maxWindMps',
  'centralPressureHpa',
  'outerPressureHpa',
  'outerRadiusM',
  'maxWindRadiusM',
  'gustMps',
];

/**
 * Builds the values of a fix from what a file gives, applying the one shared rule for zeros.
 * Throws RangeError for a position off the earth or a negative value.
 */
export function makeValues(
  given: { latitudeDeg: number; longitudeDeg: number } & Partial<Record<Quantity, number | null>>,
): Values {
  const values: Record<Quantity, number | null> = { ...EMPTY, ...given };
  values.latitudeDeg = checkLatitude(given.latitudeDeg);
  values.longitudeDeg = normalizeLongitude(given.longitudeDeg);
  for (const quantity of QUANTITIES) checkValue(quantity, values[quantity]);
  for (const quantity of ZERO_IS_MISSING) if (values[quantity] === 0) values[quantity] = null;
  for (const threshold of THRESHOLDS_KT) {
    const names = QUADRANTS.map((q) => radiusQuantity(threshold, q));
    if (names.every((name) => !values[name])) for (const name of names) values[name] = null;
  }
  return Object.freeze(values);
}

function checkValue(quantity: Quantity, value: number | null): void {
  if (value === null) {
    if (quantity === 'latitudeDeg' || quantity === 'longitudeDeg') {
      throw new RangeError(`${quantity} cannot be missing`);
    }
    return;
  }
  if (!Number.isFinite(value)) throw new RangeError(`${quantity} is not a number`);
  if (quantity === 'latitudeDeg') checkLatitude(value);
  else if (quantity === 'longitudeDeg') normalizeLongitude(value);
  else if (value < 0) throw new RangeError(`${quantity} cannot be negative: ${value}`);
}

function fixAt(track: Track, fixIndex: number): Fix {
  const fix = track.fixes[fixIndex];
  if (!fix) throw new RangeError(`there is no fix ${fixIndex}: the track has ${track.fixes.length}`);
  return fix;
}

/** The values of a fix with its edits applied. */
export function valuesAt(track: Track, fixIndex: number): Values {
  const values: Record<Quantity, number | null> = { ...fixAt(track, fixIndex).original };
  for (const edit of track.edits) if (edit.fixIndex === fixIndex) values[edit.quantity] = edit.value;
  return values;
}

/** The values of every fix with edits applied, in one pass over the edits. */
export function allValues(track: Track): Values[] {
  const all = track.fixes.map((fix): Record<Quantity, number | null> => ({ ...fix.original }));
  for (const edit of track.edits) {
    const values = all[edit.fixIndex];
    if (values) values[edit.quantity] = edit.value;
  }
  return all;
}

/**
 * A track of some of the fixes, in the order given, with their edits. The source is left out,
 * because only the reader of a format knows how to divide it.
 */
export function selectFixes(track: Track, fixIndexes: readonly number[]): Track<null> {
  const position = new Map(fixIndexes.map((old, now) => [old, now]));
  return {
    ...track,
    source: null,
    fixes: fixIndexes.map((i) => fixAt(track, i)),
    edits: track.edits.flatMap((edit) => {
      const fixIndex = position.get(edit.fixIndex);
      return fixIndex === undefined ? [] : [{ ...edit, fixIndex }];
    }),
  };
}

/**
 * A track up to a moment, for a tool that looks back. Later fixes are forecasts. The source is kept, because
 * both formats hold one entry for each fix.
 */
export function untilMoment<S>(track: Track<S>, moment: number): { readonly track: Track<S>; readonly removed: number } {
  const kept = track.fixes.flatMap((f, i) => (f.time <= moment ? [i] : []));
  const removed = track.fixes.length - kept.length;
  if (removed === 0) return { track, removed };
  const source = track.source as { rows?: readonly unknown[]; lines?: readonly unknown[]; lineOfFix?: readonly number[] } | null;
  let cut: object | null = source;
  if (source?.rows) cut = { ...source, rows: kept.map((i) => source.rows![i]) };
  else if (source?.lines && source.lineOfFix) {
    const gone = new Set(source.lineOfFix.filter((_, i) => track.fixes[i]!.time > moment));
    const before = (line: number): number => [...gone].filter((g) => g < line).length;
    cut = {
      ...source,
      lines: source.lines.filter((_, line) => !gone.has(line)),
      lineOfFix: kept.map((i) => source.lineOfFix![i]! - before(source.lineOfFix![i]!)),
    };
  }
  return { track: { ...selectFixes(track, kept), source: cut as S }, removed };
}

export function radiiOf(values: Values, threshold: Threshold): QuadrantRadii | null {
  const radii = QUADRANTS.map((q) => values[radiusQuantity(threshold, q)]);
  return radii.every((r) => r === null) ? null : (radii as unknown as QuadrantRadii);
}

/** Returns a new track with one more edit. Nothing but the named quantity changes. */
export function editTrack<S>(track: Track<S>, request: EditRequest): Track<S> {
  fixAt(track, request.fixIndex);
  checkValue(request.quantity, request.value);
  const uncertainty = request.uncertainty ?? null;
  if (uncertainty !== null && !(uncertainty >= 0)) {
    throw new RangeError(`uncertainty must be zero or more: ${uncertainty}`);
  }
  const value =
    request.quantity === 'longitudeDeg' && request.value !== null
      ? normalizeLongitude(request.value)
      : request.value;
  const edit: Edit = {
    fixIndex: request.fixIndex,
    quantity: request.quantity,
    value,
    origin: request.origin,
    reason: request.reason,
    uncertainty,
  };
  return { ...track, edits: [...track.edits, edit] };
}

/** Restores the original value of one quantity. */
export function revertQuantity<S>(track: Track<S>, fixIndex: number, quantity: Quantity): Track<S> {
  return {
    ...track,
    edits: track.edits.filter((e) => e.fixIndex !== fixIndex || e.quantity !== quantity),
  };
}

/** Removes every edit of one origin. An earlier edit of another origin becomes current again. */
export function revertOrigin<S>(track: Track<S>, origin: EditOrigin): Track<S> {
  return { ...track, edits: track.edits.filter((e) => e.origin !== origin) };
}

export interface Change {
  readonly fixIndex: number;
  readonly time: number;
  readonly quantity: Quantity;
  readonly original: number | null;
  readonly edit: Edit;
}

/** The current edit of each edited quantity, with its original value, in order of time. */
export function listChanges(track: Track): Change[] {
  const latest = new Map<string, Change>();
  for (const edit of track.edits) {
    const fix = fixAt(track, edit.fixIndex);
    latest.set(`${edit.fixIndex} ${edit.quantity}`, {
      fixIndex: edit.fixIndex,
      time: fix.time,
      quantity: edit.quantity,
      original: fix.original[edit.quantity],
      edit,
    });
  }
  return [...latest.values()].sort(
    (a, b) =>
      a.fixIndex - b.fixIndex || QUANTITIES.indexOf(a.quantity) - QUANTITIES.indexOf(b.quantity),
  );
}
