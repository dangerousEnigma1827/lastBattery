// Test-only "player": drives a GameSession with ordinary 4-way inputs along a cell path.

import type { RoomId } from '../../core/types';
import { CELL, cellOf, type Point } from '../../gen/geometry';
import type { Dir } from '../physics';
import { SPEED, TICK, type GameSession, type SessionEvent } from '../session';

/** BFS over cells the session can walk right now, only through the given rooms (and corridors). */
export function planPath(s: GameSession, from: [number, number], to: [number, number], rooms: readonly RoomId[] | null): [number, number][] | null {
  const g = s.map.geometry;
  const W = g.width;
  const start = from[1] * W + from[0], goal = to[1] * W + to[0];
  const prev = new Int32Array(g.cells.length).fill(-2);
  prev[start] = -1;
  const queue = [start];
  for (let h = 0; h < queue.length && prev[goal] === -2; h++) {
    const i = queue[h]!;
    const x = i % W, y = (i - x) / W;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      const j = ny * W + nx;
      if (prev[j] !== -2 || s.solid(nx, ny)) continue;
      const r = g.roomOf[j]!;
      if (rooms && r >= 0 && !rooms.includes(r)) continue;
      prev[j] = i;
      queue.push(j);
    }
  }
  if (prev[goal] === -2) return null;
  const path: [number, number][] = [];
  for (let i = goal; i !== -1; i = prev[i]!) path.push([i % W, Math.floor(i / W)]);
  return path.reverse();
}

const centerOf = ([cx, cy]: [number, number]): Point => ({ x: cx * CELL + CELL / 2, y: cy * CELL + CELL / 2 });

export interface WalkResult {
  readonly arrived: boolean;
  readonly ticks: number;
  readonly events: SessionEvent[];
  readonly dirsUsed: Set<Dir>;
}

/** Walks to the centre of `target` (or an exact point) following `path`, one 4-way input per tick. */
export function followPath(s: GameSession, path: readonly [number, number][], finalPoint?: Point, maxTicks = 20_000): WalkResult {
  const step = SPEED * TICK;
  const events: SessionEvent[] = [];
  const dirsUsed = new Set<Dir>();
  const waypoints = path.slice(1).map(centerOf);
  if (finalPoint) waypoints.push(finalPoint);
  let ticks = 0;
  for (const wp of waypoints) {
    while (ticks < maxTicks) {
      const dx = wp.x - s.pos.x, dy = wp.y - s.pos.y;
      let dir: Dir | null = null;
      if (Math.abs(dx) > step / 2) dir = dx > 0 ? 'right' : 'left';
      else if (Math.abs(dy) > step / 2) dir = dy > 0 ? 'down' : 'up';
      if (!dir) break;
      dirsUsed.add(dir);
      events.push(...s.tick({ dir, interact: false }));
      ticks++;
    }
  }
  const end = waypoints[waypoints.length - 1];
  const arrived = !end || (Math.abs(end.x - s.pos.x) <= step && Math.abs(end.y - s.pos.y) <= step);
  return { arrived, ticks, events, dirsUsed };
}

/** Plans and walks to a point; null when no path exists right now. */
export function walkTo(s: GameSession, point: Point, rooms: readonly RoomId[] | null = null): WalkResult | null {
  const path = planPath(s, cellOf(s.pos), cellOf(point), rooms);
  return path ? followPath(s, path, point) : null;
}

/** A walkable cell near the middle of a room (room centres can be under furniture). */
export function roomAnchor(s: GameSession, room: RoomId): Point {
  const r = s.map.geometry.rooms[room]!;
  const g = s.map.geometry;
  const cx = r.x + (r.w >> 1), cy = r.y + (r.h >> 1);
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    if (g.cells[y * g.width + x] !== 2) continue;
    const d = Math.abs(x - cx) + Math.abs(y - cy);
    if (d < bestD) { bestD = d; best = [x, y]; }
  }
  return centerOf(best!);
}

/** Presses interact for one tick. */
export function interact(s: GameSession): SessionEvent[] {
  return s.tick({ dir: null, interact: true });
}

/** Idles for n ticks (lets the rescue lock run out). */
export function idle(s: GameSession, n: number): void {
  for (let i = 0; i < n; i++) s.tick({ dir: null, interact: false });
}
