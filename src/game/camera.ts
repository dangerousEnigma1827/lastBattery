// Smooth follow camera (plan §K): frame-rate-independent exponential smoothing, a small deadzone,
// and the VIEW (not the centre) clamped to the ship so nothing outside the hull is shown
// unless the ship is smaller than the view, in which case it is centred on that axis.

import type { Vec } from './physics';

export interface Camera {
  /** World position at the centre of the screen (world units). */
  x: number;
  y: number;
}

export const FOLLOW_RATE = 8; // higher = snappier
export const DEADZONE: Vec = { x: 12, y: 8 }; // world units

/** Extra room (world units) allowed beyond the ship's top and bottom edges, e.g. for the HUD. */
export interface Headroom {
  readonly top: number;
  readonly bottom: number;
}
const NO_HEADROOM: Headroom = { top: 0, bottom: 0 };

/**
 * Clamps a camera centre so a view of (viewW, viewH) world units stays inside
 * [0, worldW] x [-headroom.top, worldH + headroom.bottom].
 */
export function clampCenter(c: Vec, viewW: number, viewH: number, worldW: number, worldH: number, room: Headroom = NO_HEADROOM): Vec {
  const axis = (v: number, view: number, lo: number, hi: number) =>
    view >= hi - lo ? (lo + hi) / 2 : Math.min(Math.max(v, lo + view / 2), hi - view / 2);
  return { x: axis(c.x, viewW, 0, worldW), y: axis(c.y, viewH, -room.top, worldH + room.bottom) };
}

/** Where the camera wants to be: the target, but only once it leaves the deadzone. */
export function deadzoneGoal(cam: Vec, target: Vec): Vec {
  const axis = (c: number, t: number, dz: number) => (t > c + dz ? t - dz : t < c - dz ? t + dz : c);
  return { x: axis(cam.x, target.x, DEADZONE.x), y: axis(cam.y, target.y, DEADZONE.y) };
}

/** One follow step of `dt` seconds. */
export function followCamera(cam: Camera, target: Vec, dt: number, viewW: number, viewH: number, worldW: number, worldH: number, room: Headroom = NO_HEADROOM): void {
  const goal = clampCenter(deadzoneGoal(cam, target), viewW, viewH, worldW, worldH, room);
  const t = 1 - Math.exp(-FOLLOW_RATE * dt);
  cam.x += (goal.x - cam.x) * t;
  cam.y += (goal.y - cam.y) * t;
}

/** Snap straight to the target (new game / restart): no swoop across the map. */
export function snapCamera(cam: Camera, target: Vec, viewW: number, viewH: number, worldW: number, worldH: number, room: Headroom = NO_HEADROOM): void {
  const c = clampCenter(target, viewW, viewH, worldW, worldH, room);
  cam.x = c.x;
  cam.y = c.y;
}

/** A rectangle in world units: what must be on screen to show a room (walls included). */
export interface Extent { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }

/**
 * Room-aware framing: the world point to put at the centre of the usable view (the area the HUD
 * leaves free). A room that fits is centred and stays still; a larger room is followed, but the
 * view never scrolls past the room's own edges. Outside rooms (corridors) the player is followed.
 */
export function frameTarget(p: Vec, extent: Extent | null, usableW: number, usableH: number): Vec {
  if (!extent) return p;
  const axis = (v: number, view: number, lo: number, hi: number) =>
    view >= hi - lo ? (lo + hi) / 2 : Math.min(Math.max(v, lo + view / 2), hi - view / 2);
  return { x: axis(p.x, usableW, extent.x0, extent.x1), y: axis(p.y, usableH, extent.y0, extent.y1) };
}
