/** The earth seen from far away: an orthographic view that turns and zooms. */
import type { Position } from '../core/geometry.ts';

const RADIANS = Math.PI / 180;

export interface View {
  /** The place in the middle of the picture. */
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  /** Radius of the earth, in pixels. */
  readonly radius: number;
}

export interface Frame {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Projection {
  readonly view: View;
  readonly frame: Frame;
  /** Pixels across and down, and whether the place is on the near side. */
  readonly toScreen: (latitudeDeg: number, longitudeDeg: number) => readonly [x: number, y: number, near: boolean];
  /** The place under a pixel, or null beside the earth. */
  readonly toPlace: (x: number, y: number) => Position | null;
  /** Angle from the middle to the farthest corner that shows the earth, in degrees. At most 90. */
  readonly reachDeg: number;
}

export function project(view: View, frame: Frame): Projection {
  const [cx, cy] = [frame.left + frame.width / 2, frame.top + frame.height / 2];
  const r = view.radius;
  const [s0, c0] = [Math.sin(view.latitudeDeg * RADIANS), Math.cos(view.latitudeDeg * RADIANS)];
  return {
    view,
    frame,
    toScreen: (latitudeDeg, longitudeDeg) => {
      const [s, c] = [Math.sin(latitudeDeg * RADIANS), Math.cos(latitudeDeg * RADIANS)];
      const d = (longitudeDeg - view.longitudeDeg) * RADIANS;
      const cd = Math.cos(d);
      return [cx + r * c * Math.sin(d), cy - r * (c0 * s - s0 * c * cd), s0 * s + c0 * c * cd > 0];
    },
    toPlace: (x, y) => {
      const [u, v] = [(x - cx) / r, (cy - y) / r];
      const q = u * u + v * v;
      if (q > 1) return null;
      const w = Math.sqrt(1 - q);
      return {
        latitudeDeg: Math.asin(Math.max(-1, Math.min(1, w * s0 + v * c0))) / RADIANS,
        longitudeDeg: wrap(view.longitudeDeg + Math.atan2(u, w * c0 - v * s0) / RADIANS),
      };
    },
    reachDeg: Math.asin(Math.min(1, Math.hypot(frame.width, frame.height) / 2 / r)) / RADIANS,
  };
}

export const wrap = (longitudeDeg: number): number => longitudeDeg - 360 * Math.floor((longitudeDeg + 180) / 360);

/** Turns the earth so that the place under one pixel comes to lie under another. North stays up. */
export function turn(p: Projection, from: readonly [number, number], to: readonly [number, number]): View {
  const a = p.toPlace(...from);
  const b = p.toPlace(...to);
  if (!a || !b) {
    const perPixel = 1 / p.view.radius / RADIANS;
    return move(p.view, (to[1] - from[1]) * perPixel, (from[0] - to[0]) * perPixel);
  }
  return bring(p.view, p.frame, a, to);
}

/** Moves the view until a place lies under a pixel. */
function bring(view: View, frame: Frame, place: Position, at: readonly [number, number]): View {
  let now = view;
  for (let i = 0; i < 6; i++) {
    const there = project(now, frame).toPlace(...at);
    if (!there) break;
    now = move(now, place.latitudeDeg - there.latitudeDeg, wrap(place.longitudeDeg - there.longitudeDeg));
  }
  return now;
}

const move = (view: View, north: number, east: number): View => ({
  ...view,
  latitudeDeg: Math.max(-85, Math.min(85, view.latitudeDeg + north)),
  longitudeDeg: wrap(view.longitudeDeg + east),
});

/** Nearer or farther, with the place under a pixel kept there. */
export function zoom(p: Projection, factor: number, at: readonly [number, number], limits: readonly [number, number]): View {
  const radius = Math.max(limits[0], Math.min(limits[1], p.view.radius * factor));
  const nearer = project({ ...p.view, radius }, p.frame);
  const held = p.toPlace(...at);
  return held && nearer.toPlace(...at) ? bring(nearer.view, p.frame, held, at) : nearer.view;
}
