// Player collision against the logic grid. The player is a small axis-aligned "feet box"
// (semi-2D: only the feet collide; the body is drawn above them). Movement is applied one axis
// at a time and clamped to the first solid cell, so it can never tunnel (steps are << 1 cell).

import { CELL } from '../gen/geometry';

export type Dir = 'up' | 'down' | 'left' | 'right';
export const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right'];
export const DIR_VECTOR: Readonly<Record<Dir, readonly [number, number]>> = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
};

/** Half extents of the feet box in world units (CELL = 16). Corridors and doors are 32 wide. */
export const FEET_HW = 5;
export const FEET_HH = 3;
/** How far (world units) the player is slid sideways to line up with a gap they are pushing into. */
export const CORNER_ASSIST = 6;

export interface Vec {
  readonly x: number;
  readonly y: number;
}

/** True when the grid cell (cx, cy) blocks movement. Must treat out-of-bounds as solid. */
export type SolidFn = (cx: number, cy: number) => boolean;

const EPS = 1e-4;

/** Does the feet box centred at (x, y) overlap any solid cell? */
export function overlapsSolid(x: number, y: number, solid: SolidFn): boolean {
  const x0 = Math.floor((x - FEET_HW) / CELL), x1 = Math.floor((x + FEET_HW - EPS) / CELL);
  const y0 = Math.floor((y - FEET_HH) / CELL), y1 = Math.floor((y + FEET_HH - EPS) / CELL);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) if (solid(cx, cy)) return true;
  return false;
}

/** Moves along one axis by `delta` (|delta| < CELL), stopping flush against the first solid cell. */
export function moveAxis(p: Vec, axis: 'x' | 'y', delta: number, solid: SolidFn): Vec {
  if (delta === 0) return p;
  const next = axis === 'x' ? { x: p.x + delta, y: p.y } : { x: p.x, y: p.y + delta };
  if (!overlapsSolid(next.x, next.y, solid)) return next;
  const half = axis === 'x' ? FEET_HW : FEET_HH;
  const pos = axis === 'x' ? p.x : p.y;
  // Flush against the cell boundary the leading edge would cross.
  const edge = delta > 0 ? Math.floor((pos + half + delta) / CELL) * CELL - half - EPS : Math.ceil((pos - half + delta) / CELL) * CELL + half + EPS;
  const clamped = delta > 0 ? Math.max(pos, Math.min(pos + delta, edge)) : Math.min(pos, Math.max(pos + delta, edge));
  const flush = axis === 'x' ? { x: clamped, y: p.y } : { x: p.x, y: clamped };
  return overlapsSolid(flush.x, flush.y, solid) ? p : flush;
}

export interface MoveResult {
  readonly pos: Vec;
  /** True when the requested movement was (at least partly) blocked. */
  readonly blocked: boolean;
}

/**
 * One movement step in a single cardinal direction. If the way ahead is blocked but sliding
 * sideways by at most CORNER_ASSIST would open it (a doorway or corridor mouth), slide toward it
 * instead, so 4-direction movement never snags on corners.
 */
export function moveStep(p: Vec, dir: Dir, distance: number, solid: SolidFn): MoveResult {
  const [dx, dy] = DIR_VECTOR[dir];
  const axis = dx !== 0 ? 'x' : 'y';
  const delta = (dx || dy) * distance;
  const moved = moveAxis(p, axis, delta, solid);
  const progressed = axis === 'x' ? moved.x - p.x : moved.y - p.y;
  if (Math.abs(progressed - delta) < EPS) return { pos: moved, blocked: false };

  // Blocked: look for the nearest sideways offset that would let us continue.
  const side = axis === 'x' ? 'y' : 'x';
  const probe = Math.sign(delta) * Math.min(1, Math.abs(delta) + EPS);
  for (let k = 1; k <= CORNER_ASSIST; k++) {
    for (const s of [-1, 1]) {
      const sx = side === 'x' ? moved.x + s * k : moved.x;
      const sy = side === 'y' ? moved.y + s * k : moved.y;
      if (overlapsSolid(sx, sy, solid)) continue;
      const fx = axis === 'x' ? sx + probe : sx;
      const fy = axis === 'y' ? sy + probe : sy;
      if (overlapsSolid(fx, fy, solid)) continue;
      const slide = moveAxis(moved, side, s * Math.min(distance, k), solid);
      return { pos: slide, blocked: true };
    }
  }
  return { pos: moved, blocked: true };
}

/**
 * One diagonal step: `distance` split evenly over both axes (each axis gets distance / sqrt 2, so
 * diagonal speed equals straight speed). Axes are applied one at a time, so a blocked axis simply
 * stops while the other slides along the wall.
 */
export function moveDiagonal(p: Vec, a: Dir, b: Dir, distance: number, solid: SolidFn): MoveResult {
  const [ax, ay] = DIR_VECTOR[a], [bx, by] = DIR_VECTOR[b];
  const dx = (ax + bx) * distance * Math.SQRT1_2, dy = (ay + by) * distance * Math.SQRT1_2;
  const afterX = moveAxis(p, 'x', dx, solid);
  const afterY = moveAxis(afterX, 'y', dy, solid);
  const blocked = Math.abs(afterY.x - p.x - dx) > EPS || Math.abs(afterY.y - p.y - dy) > EPS;
  return { pos: afterY, blocked };
}
