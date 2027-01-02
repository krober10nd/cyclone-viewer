/** The wind field of a storm at one time, on rings around its center, for quick drawing. */
import type { Field } from '../core/index.ts';
import type { Position } from '../core/geometry.ts';
import { centerAt, KNOT } from './types.ts';

const RADIANS = Math.PI / 180;
const METRES_PER_DEGREE = RADIANS * 6_378_206.4;

/** Distances of the rings in metres. They are closer together near the center, where the wind changes fast. */
const RINGS = Array.from({ length: 90 }, (_, k) => 900_000 * (k / 89) ** 1.8);
const SPOKES = 72;

export interface Rings {
  readonly center: Position;
  /** Speed in knots, east and north parts in knots, and pressure in hPa. NaN outside. */
  readonly sample: (place: Position) => { readonly knots: number; readonly east: number; readonly north: number; readonly hpa: number };
  readonly reachM: number;
}

export function ringsOf(field: Field, time: number): Rings | null {
  const center = centerAt(field.fixes, time);
  if (!center || !field.at(time, center)) return null;
  const perEast = METRES_PER_DEGREE * Math.cos(center.latitudeDeg * RADIANS);
  const values = new Float64Array(RINGS.length * SPOKES * 3);
  RINGS.forEach((r, i) => {
    for (let k = 0; k < SPOKES; k++) {
      const a = (2 * Math.PI * k) / SPOKES;
      const v = field.at(time, {
        latitudeDeg: center.latitudeDeg + (r * Math.cos(a)) / METRES_PER_DEGREE,
        longitudeDeg: center.longitudeDeg + (r * Math.sin(a)) / perEast,
      })!;
      values.set([v.eastMps / KNOT, v.northMps / KNOT, v.pressureHpa], 3 * (i * SPOKES + k));
    }
  });
  const none = { knots: NaN, east: NaN, north: NaN, hpa: NaN };
  const last = RINGS.at(-1)!;
  return {
    center,
    reachM: last,
    sample: ({ latitudeDeg, longitudeDeg }) => {
      let d = longitudeDeg - center.longitudeDeg;
      d -= 360 * Math.round(d / 360);
      const [x, y] = [d * perEast, (latitudeDeg - center.latitudeDeg) * METRES_PER_DEGREE];
      const r = Math.hypot(x, y);
      if (!(r < last)) return none;
      const u = 89 * (r / 900_000) ** (1 / 1.8);
      const i = Math.min(RINGS.length - 2, Math.floor(u));
      const a = ((Math.atan2(x, y) / (2 * Math.PI)) * SPOKES + SPOKES) % SPOKES;
      const k = Math.floor(a);
      const [f, g] = [u - i, a - k];
      const mix = (c: number): number => {
        const at = (di: number, dk: number): number => values[3 * ((i + di) * SPOKES + ((k + dk) % SPOKES)) + c]!;
        return (1 - f) * ((1 - g) * at(0, 0) + g * at(0, 1)) + f * ((1 - g) * at(1, 0) + g * at(1, 1));
      };
      const [east, north] = [mix(0), mix(1)];
      return { knots: Math.hypot(east, north), east, north, hpa: mix(2) };
    },
  };
}
