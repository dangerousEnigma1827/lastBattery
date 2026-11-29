// In-room positions for the player spawn, the pod console and astronauts.
// Astronauts stand off the wall ring (left for props later), away from doorways and each other.

import type { Rng } from '../core/rng';
import { CELL, cellCenter, type Door, type Point, type Rect } from './geometry';

const centerCell = (r: Rect): [number, number] => [r.x + (r.w >> 1), r.y + (r.h >> 1)];

export const spawnPoint = (start: Rect): Point => cellCenter(...centerCell(start));
export const podConsolePoint = (pod: Rect): Point => cellCenter(...centerCell(pod));

/** The floor cell just inside each door cell of `room`. */
function doorInnerCells(doors: readonly Door[], room: number, rect: Rect): [number, number][] {
  const out: [number, number][] = [];
  for (const d of doors) {
    if (d.room !== room) continue;
    for (const [x, y] of d.cells) {
      out.push([Math.min(Math.max(x, rect.x), rect.x + rect.w - 1), Math.min(Math.max(y, rect.y), rect.y + rect.h - 1)]);
    }
  }
  return out;
}

const cheb = (a: readonly [number, number], b: readonly [number, number]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

function candidateCells(rect: Rect, room: number, doors: readonly Door[], avoid: readonly [number, number][]): [number, number][] {
  const blockers = [...doorInnerCells(doors, room, rect), ...avoid];
  const out: [number, number][] = [];
  for (let y = rect.y + 1; y <= rect.y + rect.h - 2; y++) {
    for (let x = rect.x + 1; x <= rect.x + rect.w - 2; x++) {
      if (blockers.every((b) => cheb(b, [x, y]) >= 3)) out.push([x, y]);
    }
  }
  return out;
}

/** Greedy row-major packing with spacing 2: how many astronauts the room is guaranteed to hold. */
function greedyPack(candidates: readonly [number, number][]): [number, number][] {
  const taken: [number, number][] = [];
  for (const c of candidates) if (taken.every((t) => cheb(t, c) >= 2)) taken.push(c);
  return taken;
}

/** Astronaut capacity of a room under the placement rules. */
export function roomCapacity(rect: Rect, room: number, doors: readonly Door[], avoid: readonly [number, number][]): number {
  return greedyPack(candidateCells(rect, room, doors, avoid)).length;
}

/**
 * Picks `count` astronaut positions (world units) inside `rect`.
 * Rules: not on the wall ring, >= 3 cells (Chebyshev) from door cells and from `avoid` cells,
 * >= 2 cells from each other. Random picks first; if they paint themselves into a corner, the
 * greedy packing is used, so any count <= roomCapacity() always succeeds. Returns null above capacity.
 */
export function placeAstronauts(
  rng: Rng, rect: Rect, room: number, doors: readonly Door[], count: number, avoid: readonly [number, number][],
): Point[] | null {
  const candidates = candidateCells(rect, room, doors, avoid);
  let cells: [number, number][] | null = null;
  for (let tryNo = 0; tryNo < 4 && !cells; tryNo++) {
    const taken: [number, number][] = [];
    for (let i = 0; i < count; i++) {
      const free = candidates.filter((c) => taken.every((t) => cheb(t, c) >= 2));
      if (!free.length) break;
      taken.push(free[rng.below(free.length)]!);
    }
    if (taken.length === count) cells = taken;
  }
  if (!cells) {
    const packed = greedyPack(candidates);
    if (packed.length < count) return null;
    cells = packed.slice(0, count);
  }
  const q = CELL >> 2; // jitter up to a quarter cell so they don't look grid-aligned
  return cells.map(([cx, cy]) => ({ x: cx * CELL + CELL / 2 + rng.int(-q, q), y: cy * CELL + CELL / 2 + rng.int(-q, q) }));
}
