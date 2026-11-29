// Walkable routes through the ship's geometry, for drawing a run on the map (the debrief replays
// the optimal route along real corridors). Visual only: costs always come from the rules.

import type { Action } from '../core/rules';
import type { LogicalMap, RoomId } from '../core/types';
import { cellCenter, cellOf, isWalkable, type Point, type WorldGeometry } from './geometry';

/**
 * BFS over walkable cells whose room label is in `rooms` or corridor (-1), from `from` to the
 * first cell that satisfies `goal`. Returns the cell indices (start included) or null.
 */
export function cellSearch(g: WorldGeometry, from: [number, number], goal: (i: number) => boolean, rooms: readonly RoomId[]): number[] | null {
  const { width, cells, roomOf } = g;
  const start = from[1] * width + from[0];
  const prev = new Int32Array(cells.length).fill(-2);
  prev[start] = -1;
  const queue = [start];
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h]!;
    if (goal(i)) {
      const path: number[] = [];
      for (let c = i; c !== -1; c = prev[c]!) path.push(c);
      return path.reverse();
    }
    const x = i % width;
    for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= cells.length || prev[j] !== -2 || !isWalkable(cells[j]!)) continue;
      const r = roomOf[j]!;
      if (r !== -1 && !rooms.includes(r)) continue; // would enter some other room
      prev[j] = i;
      queue.push(j);
    }
  }
  return null;
}

/** Path from a cell into room `to`, crossing only `rooms` and corridors. */
export function cellPath(g: WorldGeometry, from: [number, number], to: RoomId, rooms: readonly RoomId[]): number[] | null {
  return cellSearch(g, from, (i) => g.roomOf[i] === to, rooms);
}

/** Removes points that lie on a straight line between their neighbours. */
export function simplify(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const n = out.length;
    if (n && out[n - 1]!.x === p.x && out[n - 1]!.y === p.y) continue;
    if (n >= 2) {
      const a = out[n - 2]!, b = out[n - 1]!;
      if ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y)) { out[n - 1] = p; continue; }
    }
    out.push(p);
  }
  return out;
}

/** One action's movement: the points walked to perform it (starting where the previous one ended). */
export interface RouteLeg {
  /** Index of the action in the action list (0-based). */
  readonly action: number;
  readonly points: readonly Point[];
  /** For a rescue: the astronaut actually walked to (astronauts in one room are interchangeable). */
  readonly astronaut?: number;
}

/** Stand this close (world units) to rescue or launch: inside the game's ranges, with margin. */
const RESCUE_REACH = 1.2 * 16;
const CONSOLE_REACH = 1.4 * 16;

/**
 * Lays an action list out on the geometry: entries walk door to door through corridors (never
 * through other rooms), rescues walk up beside the astronaut, a launch walks to the console.
 */
export function routeLegs(g: WorldGeometry, map: LogicalMap, actions: readonly Action[], from: Point = g.spawn): RouteLeg[] {
  const legs: RouteLeg[] = [];
  let cell = cellOf(from);
  let room: RoomId = map.start;
  const toPoints = (path: readonly number[]) => path.map((i) => cellCenter(i % g.width, Math.floor(i / g.width)));
  const near = (target: Point, reach: number) => (i: number) => {
    const c = cellCenter(i % g.width, Math.floor(i / g.width));
    return Math.hypot(c.x - target.x, c.y - target.y) <= reach;
  };
  const rescued = new Set<number>();
  actions.forEach((a, index) => {
    let path: number[] | null;
    let astronaut: number | undefined;
    if (a.kind === 'enter') {
      // Into the room, then one more step past the doorway so the walker is visibly inside.
      path = cellPath(g, cell, a.to, [room, a.to]);
      if (path) {
        const end = path[path.length - 1]!;
        const deeper = cellSearch(g, [end % g.width, Math.floor(end / g.width)], (i) => {
          const dx = Math.abs((i % g.width) - (end % g.width)), dy = Math.abs(Math.floor(i / g.width) - Math.floor(end / g.width));
          return dx + dy >= 1 && g.roomOf[i] === a.to;
        }, [a.to]);
        if (deeper && deeper.length > 1) path = [...path, deeper[deeper.length - 1]!];
      }
      room = a.to;
    } else if (a.kind === 'rescue') {
      // Like the game: walk to the nearest astronaut in this room who hasn't been rescued yet.
      const inRoom = map.astronauts[a.astronaut]!.room;
      path = null;
      for (const cand of map.astronauts) {
        if (cand.room !== inRoom || rescued.has(cand.id)) continue;
        const p = cellSearch(g, cell, near(g.astronauts[cand.id]!, RESCUE_REACH), [room]);
        if (p && (!path || p.length < path.length)) { path = p; astronaut = cand.id; }
      }
      if (astronaut !== undefined) rescued.add(astronaut);
    } else {
      path = cellSearch(g, cell, near(g.podConsole, CONSOLE_REACH), [room]);
    }
    if (!path) throw new Error(`no walkable route for action ${index} (${a.kind})`);
    const last = path[path.length - 1]!;
    cell = [last % g.width, Math.floor(last / g.width)];
    legs.push(astronaut === undefined ? { action: index, points: simplify(toPoints(path)) } : { action: index, points: simplify(toPoints(path)), astronaut });
  });
  return legs;
}

/** World-unit length of a polyline. */
export function polylineLength(points: readonly Point[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i++) n += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  return n;
}

/** The point at distance `d` along a polyline (clamped to its ends). */
export function pointAlong(points: readonly Point[], d: number): Point {
  if (!points.length) return { x: 0, y: 0 };
  if (d <= 0) return points[0]!;
  let left = d;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= seg) return seg === 0 ? b : { x: a.x + ((b.x - a.x) * left) / seg, y: a.y + ((b.y - a.y) * left) / seg };
    left -= seg;
  }
  return points[points.length - 1]!;
}

