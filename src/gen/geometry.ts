// Visual/physical layout produced by the generator. The DP never sees this; it only gets the
// LogicalMap whose edges are derived from these corridors (see deriveEdges).

import type { RoomId } from '../core/types';

/** Cell kinds of the invisible logic grid. */
export const VOID = 0; // outside the ship
export const WALL = 1;
export const FLOOR = 2; // room floor
export const CORRIDOR = 3; // free traversal space
export const DOOR = 4; // doorway; counts as corridor (free)
export const OBSTACLE = 5; // furniture/machinery on room floor: solid, still labelled with its room

export type Side = 'N' | 'S' | 'E' | 'W';

/** Sub-cell resolution used for positions (integer world units per cell). */
export const CELL = 16;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Door {
  readonly id: number;
  readonly room: RoomId;
  readonly side: Side;
  /** Door cells (2 wide), in grid coordinates. */
  readonly cells: readonly (readonly [number, number])[];
}

export interface Corridor {
  readonly id: number;
  readonly rect: Rect;
  readonly vertical: boolean;
}

export interface Prop {
  readonly id: number;
  readonly room: RoomId;
  /** Footprint in grid cells (solid). */
  readonly rect: Rect;
  readonly kind: string;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface WorldGeometry {
  readonly width: number;
  readonly height: number;
  /** Cell kind per cell (row-major, index = y * width + x). */
  readonly cells: Uint8Array;
  /** Room id for room cells (floor and obstacles), -1 everywhere else (corridors, doors, walls, void). */
  readonly roomOf: Int16Array;
  /** Interior floor rectangle per room, indexed by room id. */
  readonly rooms: readonly Rect[];
  readonly doors: readonly Door[];
  readonly corridors: readonly Corridor[];
  /** Solid furniture/machinery inside rooms. */
  readonly props: readonly Prop[];
  /** Positions in world units (CELL per cell), indexed by astronaut id. */
  readonly astronauts: readonly Point[];
  /** Player spawn (world units), in the start room. */
  readonly spawn: Point;
  /** Escape-pod console interaction point (world units), in the pod room. */
  readonly podConsole: Point;
}

export const isWalkable = (kind: number) => kind === FLOOR || kind === CORRIDOR || kind === DOOR;
export const isCorridorLike = (kind: number) => kind === CORRIDOR || kind === DOOR;

export const cellCenter = (cx: number, cy: number): Point => ({ x: cx * CELL + CELL / 2, y: cy * CELL + CELL / 2 });
export const cellOf = (p: Point): [number, number] => [Math.floor(p.x / CELL), Math.floor(p.y / CELL)];

/** Flood fill over walkable cells (4-connected). Returns a visited mask. */
export function floodWalkable(g: Pick<WorldGeometry, 'width' | 'height' | 'cells'>, sx: number, sy: number): Uint8Array {
  const { width, height, cells } = g;
  const seen = new Uint8Array(width * height);
  const start = sy * width + sx;
  if (sx < 0 || sy < 0 || sx >= width || sy >= height || !isWalkable(cells[start]!)) return seen;
  const stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    const y = (i - x) / width;
    const next = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
    for (const j of next) {
      if (j >= 0 && !seen[j] && isWalkable(cells[j]!)) {
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  return seen;
}

export interface CorridorComponent {
  /** Rooms with a door into this connected stretch of corridor, ascending. */
  readonly rooms: RoomId[];
  readonly cellCount: number;
}

/**
 * Connected stretches of corridor space (corridor + door cells, 4-connected) and the rooms
 * each one reaches. A room is reached when one of its floor cells touches a door cell.
 */
export function corridorComponents(g: Pick<WorldGeometry, 'width' | 'height' | 'cells' | 'roomOf'>): CorridorComponent[] {
  const { width, height, cells, roomOf } = g;
  const comp = new Int32Array(width * height).fill(-1);
  const out: CorridorComponent[] = [];
  for (let s = 0; s < cells.length; s++) {
    if (comp[s] !== -1 || !isCorridorLike(cells[s]!)) continue;
    const id = out.length;
    const rooms = new Set<RoomId>();
    let count = 0;
    const stack = [s];
    comp[s] = id;
    while (stack.length) {
      const i = stack.pop()!;
      count++;
      const x = i % width;
      const y = (i - x) / width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) {
        if (j < 0) continue;
        if (isCorridorLike(cells[j]!)) {
          if (comp[j] === -1) {
            comp[j] = id;
            stack.push(j);
          }
        } else if (cells[i] === DOOR && roomOf[j]! >= 0) {
          rooms.add(roomOf[j]!);
        }
      }
    }
    out.push({ rooms: [...rooms].sort((a, b) => a - b), cellCount: count });
  }
  return out;
}

/**
 * Room graph edges from the actual corridors: rooms A and B are adjacent when one stretch of
 * corridor reaches both (you can walk A -> B through corridor space without entering another room).
 */
export function deriveEdges(g: Pick<WorldGeometry, 'width' | 'height' | 'cells' | 'roomOf'>): [RoomId, RoomId][] {
  const keys = new Set<string>();
  const edges: [RoomId, RoomId][] = [];
  for (const c of corridorComponents(g)) {
    for (let i = 0; i < c.rooms.length; i++) {
      for (let j = i + 1; j < c.rooms.length; j++) {
        const a = c.rooms[i]!, b = c.rooms[j]!;
        const k = `${a}-${b}`;
        if (!keys.has(k)) {
          keys.add(k);
          edges.push([a, b]);
        }
      }
    }
  }
  return edges.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
}
