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

/** Clamps a camera centre so a view of (viewW, viewH) world units stays inside [0, worldW] x [0, worldH]. */
export function clampCenter(c: Vec, viewW: number, viewH: number, worldW: number, worldH: number): Vec {
  const axis = (v: number, view: number, world: number) =>
    view >= world ? world / 2 : Math.min(Math.max(v, view / 2), world - view / 2);
  return { x: axis(c.x, viewW, worldW), y: axis(c.y, viewH, worldH) };
}

/** Where the camera wants to be: the target, but only once it leaves the deadzone. */
export function deadzoneGoal(cam: Vec, target: Vec): Vec {
  const axis = (c: number, t: number, dz: number) => (t > c + dz ? t - dz : t < c - dz ? t + dz : c);
  return { x: axis(cam.x, target.x, DEADZONE.x), y: axis(cam.y, target.y, DEADZONE.y) };
}

/** One follow step of `dt` seconds. */
export function followCamera(cam: Camera, target: Vec, dt: number, viewW: number, viewH: number, worldW: number, worldH: number): void {
  const goal = clampCenter(deadzoneGoal(cam, target), viewW, viewH, worldW, worldH);
  const t = 1 - Math.exp(-FOLLOW_RATE * dt);
  cam.x += (goal.x - cam.x) * t;
  cam.y += (goal.y - cam.y) * t;
}

/** Snap straight to the target (new game / restart): no swoop across the map. */
export function snapCamera(cam: Camera, target: Vec, viewW: number, viewH: number, worldW: number, worldH: number): void {
  const c = clampCenter(target, viewW, viewH, worldW, worldH);
  cam.x = c.x;
  cam.y = c.y;
}
