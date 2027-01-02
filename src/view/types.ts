/** Small things that several parts of the viewer share. */
import type { Position } from '../core/geometry.ts';

/** Where the storm is between two fixes, or null outside the track. */
export function centerAt(fixes: readonly (Position & { readonly time: number })[], time: number): Position | null {
  const k = fixes.findIndex((f) => f.time >= time);
  if (k < 0 || time < fixes[0]!.time) return null;
  const [a, b] = [fixes[Math.max(0, k - 1)]!, fixes[k]!];
  const part = b.time === a.time ? 0 : (time - a.time) / (b.time - a.time);
  return {
    latitudeDeg: a.latitudeDeg + part * (b.latitudeDeg - a.latitudeDeg),
    longitudeDeg: a.longitudeDeg + part * (b.longitudeDeg - a.longitudeDeg),
  };
}

export const KNOT = 1852 / 3600;
