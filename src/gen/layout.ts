// Room + corridor layout on an invisible logic grid. Rooms grow next to existing structure;
// corridors are 2 cells wide and may branch (T-junctions), which costs nothing to walk.
// Integer-only and driven entirely by the passed RNG, so a seed always reproduces the layout.

import type { Rng } from '../core/rng';
import {
  CORRIDOR, DOOR, FLOOR, VOID, WALL, isWalkable,
  type Corridor, type Door, type Rect, type Side,
} from './geometry';

export interface LayoutOptions {
  readonly rooms: number;
  readonly minRooms: number;
  readonly maxRoomsPerCorridor: number;
  readonly branchChance: number;
  readonly loops: number;
}

export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly cells: Uint8Array;
  readonly roomOf: Int16Array;
  readonly rooms: Rect[];
  readonly doors: Door[];
  readonly corridors: Corridor[];
  /** Rooms reached by each tracked corridor component (layout bookkeeping, checked against the grid). */
  readonly componentRooms: number[][];
  readonly loopsAdded: number;
  readonly bends: number;
  readonly branches: number;
}

const SIZE = 320; // working grid; cropped at the end
const CORR_OWNER = 10_000; // owner ids >= this are corridors
const ROOM_W: readonly [number, number] = [7, 12];
const ROOM_H: readonly [number, number] = [6, 10];
const CORRIDOR_LEN: readonly [number, number] = [4, 7]; // min 4: the doors at both ends of a corridor must read as two separate doorways
const LOOP_LEN: readonly [number, number] = [4, 10];
const BEND_CHANCE = 35; // percent of grown corridors with one 90-degree turn
const SIDES: readonly Side[] = ['N', 'E', 'S', 'W'];
const OPPOSITE: Readonly<Record<Side, Side>> = { N: 'S', S: 'N', E: 'W', W: 'E' };

const expand = (r: Rect, n: number): Rect => ({ x: r.x - n, y: r.y - n, w: r.w + 2 * n, h: r.h + 2 * n });

class Builder {
  readonly kind = new Uint8Array(SIZE * SIZE);
  readonly owner = new Int32Array(SIZE * SIZE).fill(-1);
  readonly rooms: Rect[] = [];
  readonly roomSides: Set<Side>[] = [];
  readonly doors: { room: number; side: Side; cells: [number, number][] }[] = [];
  readonly corridors: (Corridor & { component: number })[] = [];
  readonly components: Set<number>[] = [];
  bends = 0;
  branches = 0;

  inBounds(r: Rect): boolean {
    return r.x >= 1 && r.y >= 1 && r.x + r.w <= SIZE - 1 && r.y + r.h <= SIZE - 1;
  }

  /** Every cell of r is empty or owned by one of `allowed`. */
  free(r: Rect, allowed: readonly number[]): boolean {
    if (!this.inBounds(r)) return false;
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const o = this.owner[y * SIZE + x]!;
        if (o !== -1 && !allowed.includes(o)) return false;
      }
    }
    return true;
  }

  paint(r: Rect, kind: number, owner: number): void {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        this.kind[y * SIZE + x] = kind;
        this.owner[y * SIZE + x] = owner;
      }
    }
  }

  addRoom(interior: Rect): number {
    const id = this.rooms.length;
    this.paint(expand(interior, 1), WALL, id);
    this.paint(interior, FLOOR, id);
    this.rooms.push(interior);
    this.roomSides.push(new Set());
    return id;
  }

  addDoor(room: number, side: Side, cells: [number, number][]): void {
    for (const [x, y] of cells) this.kind[y * SIZE + x] = DOOR; // owner stays the room
    this.roomSides[room]!.add(side);
    this.doors.push({ room, side, cells });
  }

  addCorridor(rect: Rect, vertical: boolean, component: number): number {
    const id = this.corridors.length;
    this.paint(rect, CORRIDOR, CORR_OWNER + id);
    this.corridors.push({ id, rect, vertical, component });
    return id;
  }

  newComponent(rooms: number[]): number {
    this.components.push(new Set(rooms));
    return this.components.length - 1;
  }

  /** Room-graph BFS depth from room 0 using the tracked corridor components. */
  roomDepths(): number[] {
    const depth = this.rooms.map(() => -1);
    depth[0] = 0;
    const queue = [0];
    for (let h = 0; h < queue.length; h++) {
      const u = queue[h]!;
      for (const c of this.components) {
        if (!c.has(u)) continue;
        for (const v of c) if (depth[v] === -1) { depth[v] = depth[u]! + 1; queue.push(v); }
      }
    }
    return depth;
  }

  adjacent(a: number, b: number): boolean {
    return this.components.some((c) => c.has(a) && c.has(b));
  }
}

/** Door cells on a room wall, the corridor pieces and the child room's interior for one attachment. */
interface Attachment {
  parentDoor: [number, number][] | null;
  pieces: { rect: Rect; vertical: boolean }[];
  /** Clearance rects that must be empty (or the parent's) before carving. */
  pads: Rect[];
  child: Rect;
  childDoor: [number, number][];
  childSide: Side;
}

/**
 * Geometry for attaching a child room on `side` of a parent rect.
 * depth = 1 for a room parent (its wall row becomes the door), 0 for a corridor parent (branch).
 * With `turn`, the corridor runs L cells out, turns 90 degrees through a 2x2 elbow and runs L2 more.
 */
function attachment(
  P: Rect, depth: number, side: Side, a0: number, L: number, cw: number, ch: number, along: number,
  turn: Side | null = null, L2 = 0,
): Attachment {
  const vertical = side === 'N' || side === 'S';
  const parentDoor: [number, number][] | null = !depth ? null
    : side === 'N' ? [[a0, P.y - 1], [a0 + 1, P.y - 1]]
    : side === 'S' ? [[a0, P.y + P.h], [a0 + 1, P.y + P.h]]
    : side === 'W' ? [[P.x - 1, a0], [P.x - 1, a0 + 1]]
    : [[P.x + P.w, a0], [P.x + P.w, a0 + 1]];
  const len = turn ? L + 2 : L; // the elbow is the last 2 cells of the first leg
  // First leg, running outward from the parent.
  let leg: Rect;
  if (side === 'N') leg = { x: a0, y: P.y - depth - len, w: 2, h: len };
  else if (side === 'S') leg = { x: a0, y: P.y + P.h + depth, w: 2, h: len };
  else if (side === 'W') leg = { x: P.x - depth - len, y: a0, w: len, h: 2 };
  else leg = { x: P.x + P.w + depth, y: a0, w: len, h: 2 };
  const legPad: Rect = vertical
    ? { x: a0 - 1, y: side === 'N' ? leg.y - (turn ? 1 : 0) : leg.y, w: 4, h: leg.h + (turn ? 1 : 0) }
    : { x: side === 'W' ? leg.x - (turn ? 1 : 0) : leg.x, y: a0 - 1, w: leg.w + (turn ? 1 : 0), h: 4 };

  const runDir: Side = turn ?? side; // direction the final stretch travels toward the child
  // Corner (top-left cell) of the 2x2 block where the final stretch starts.
  const ex = vertical ? a0 : side === 'W' ? leg.x : leg.x + leg.w - 2;
  const ey = vertical ? (side === 'N' ? leg.y : leg.y + leg.h - 2) : a0;
  const pieces = [{ rect: leg, vertical }];
  const pads = [legPad];
  let doorAxis: number; // child door row/column position along the run
  if (turn) {
    let run: Rect;
    if (turn === 'E') run = { x: ex + 2, y: ey, w: L2, h: 2 };
    else if (turn === 'W') run = { x: ex - L2, y: ey, w: L2, h: 2 };
    else if (turn === 'S') run = { x: ex, y: ey + 2, w: 2, h: L2 };
    else run = { x: ex, y: ey - L2, w: 2, h: L2 };
    const runVertical = turn === 'N' || turn === 'S';
    pieces.push({ rect: run, vertical: runVertical });
    pads.push(runVertical ? { x: run.x - 1, y: run.y, w: 4, h: run.h } : { x: run.x, y: run.y - 1, w: run.w, h: 4 });
    doorAxis = turn === 'E' ? run.x + run.w : turn === 'W' ? run.x - 1 : turn === 'S' ? run.y + run.h : run.y - 1;
  } else {
    doorAxis = side === 'N' ? leg.y - 1 : side === 'S' ? leg.y + leg.h : side === 'W' ? leg.x - 1 : leg.x + leg.w;
  }
  const lane = runDir === 'N' || runDir === 'S' ? ex : ey; // the 2-cell lane the child door sits on
  let child: Rect, childDoor: [number, number][];
  if (runDir === 'N' || runDir === 'S') {
    child = { x: along, y: runDir === 'N' ? doorAxis - ch : doorAxis + 1, w: cw, h: ch };
    childDoor = [[lane, doorAxis], [lane + 1, doorAxis]];
  } else {
    child = { x: runDir === 'W' ? doorAxis - cw : doorAxis + 1, y: along, w: cw, h: ch };
    childDoor = [[doorAxis, lane], [doorAxis, lane + 1]];
  }
  return { parentDoor, pieces, pads, child, childDoor, childSide: OPPOSITE[runDir] };
}

/** Valid door offsets along a span [start, start + len): 2-wide, at least 1 cell from corners. */
const doorRange = (start: number, len: number): [number, number] => [start + 1, start + len - 3];

function tryGrow(b: Builder, rng: Rng, o: LayoutOptions): boolean {
  const cw = rng.int(ROOM_W[0], ROOM_W[1]);
  const ch = rng.int(ROOM_H[0], ROOM_H[1]);
  const L = rng.int(CORRIDOR_LEN[0], CORRIDOR_LEN[1]);

  const branchable = b.corridors.filter((c) => (c.vertical ? c.rect.h : c.rect.w) >= 4 && b.components[c.component]!.size < o.maxRoomsPerCorridor);
  const branch = branchable.length > 0 && rng.below(100) < o.branchChance;

  let P: Rect, depth: number, side: Side, parentOwner: number, parentRoom = -1, parentCorridor = -1;
  if (branch) {
    const c = branchable[rng.below(branchable.length)]!;
    P = c.rect;
    depth = 0;
    side = c.vertical ? (rng.below(2) ? 'E' : 'W') : (rng.below(2) ? 'N' : 'S');
    parentOwner = CORR_OWNER + c.id;
    parentCorridor = c.id;
  } else {
    // Prefer rooms with free walls, and (mildly) rooms far from the start so ships stretch out.
    const roomDepth = b.roomDepths();
    const weights = b.rooms.map((_, i) => (b.roomSides[i]!.size < 4 ? Math.max(1, 5 - b.roomSides[i]!.size) * (2 + roomDepth[i]!) : 0));
    if (weights.every((w) => w === 0)) return false;
    parentRoom = rng.weightedIndex(weights);
    const sides = SIDES.filter((s) => !b.roomSides[parentRoom]!.has(s));
    side = sides[rng.below(sides.length)]!;
    P = b.rooms[parentRoom]!;
    depth = 1;
    parentOwner = parentRoom;
  }

  const vertical = side === 'N' || side === 'S';
  const [lo, hi] = vertical ? doorRange(P.x, P.w) : doorRange(P.y, P.h);
  if (hi < lo) return false;
  const a0 = rng.int(lo, hi);
  // Some corridors bend once (L-shape) so the ship doesn't look like a grid of straight tubes.
  const bend = rng.below(100) < BEND_CHANCE;
  const turn: Side | null = bend ? (vertical ? (rng.below(2) ? 'E' : 'W') : (rng.below(2) ? 'N' : 'S')) : null;
  const L2 = bend ? rng.int(CORRIDOR_LEN[0], CORRIDOR_LEN[1]) : 0;
  const runDir = turn ?? side;
  const lane = runDir === 'N' || runDir === 'S' ? 'x' : 'y';
  const childLen = lane === 'x' ? cw : ch;
  // The child door must sit on the final 2-cell lane, at least 1 cell from the child's corners.
  const probe = attachment(P, depth, side, a0, L, cw, ch, 0, turn, L2);
  const laneStart = lane === 'x' ? probe.childDoor[0]![0] : probe.childDoor[0]![1];
  const along = rng.int(laneStart + 3 - childLen, laneStart - 1);
  const a = attachment(P, depth, side, a0, L, cw, ch, along, turn, L2);

  if (!b.free(expand(a.child, 2), [])) return false; // wall ring + 1 cell of clearance
  if (!a.pads.every((pad) => b.free(pad, [parentOwner]))) return false;

  const child = b.addRoom(a.child);
  if (a.parentDoor) b.addDoor(parentRoom, side, a.parentDoor);
  b.addDoor(child, a.childSide, a.childDoor);
  let comp: number;
  if (branch) {
    comp = b.corridors[parentCorridor]!.component;
    b.components[comp]!.add(child);
  } else {
    comp = b.newComponent([parentRoom, child]);
  }
  for (const piece of a.pieces) b.addCorridor(piece.rect, piece.vertical, comp);
  if (turn) b.bends++;
  if (branch) b.branches++;
  return true;
}

interface LoopCandidate {
  a: number; b: number; sideA: Side; corridor: (a0: number) => Rect; pad: (a0: number) => Rect;
  range: [number, number]; vertical: boolean; doorA: (a0: number) => [number, number][]; doorB: (a0: number) => [number, number][];
}

function loopCandidates(b: Builder): LoopCandidate[] {
  const out: LoopCandidate[] = [];
  const R = b.rooms;
  for (let i = 0; i < R.length; i++) {
    for (let j = 0; j < R.length; j++) {
      if (i === j) continue;
      const A = R[i]!, B = R[j]!;
      // A above B (vertical corridor from A's S wall to B's N wall).
      const Lv = B.y - A.y - A.h - 2;
      if (Lv >= LOOP_LEN[0] && Lv <= LOOP_LEN[1]) {
        const range: [number, number] = [Math.max(A.x, B.x) + 1, Math.min(A.x + A.w, B.x + B.w) - 3];
        if (range[0] <= range[1]) {
          const top = A.y + A.h + 1;
          out.push({
            a: i, b: j, sideA: 'S', vertical: true, range,
            corridor: (a0) => ({ x: a0, y: top, w: 2, h: Lv }),
            pad: (a0) => ({ x: a0 - 1, y: top, w: 4, h: Lv }),
            doorA: (a0) => [[a0, A.y + A.h], [a0 + 1, A.y + A.h]],
            doorB: (a0) => [[a0, B.y - 1], [a0 + 1, B.y - 1]],
          });
        }
      }
      // A left of B (horizontal corridor from A's E wall to B's W wall).
      const Lh = B.x - A.x - A.w - 2;
      if (Lh >= LOOP_LEN[0] && Lh <= LOOP_LEN[1]) {
        const range: [number, number] = [Math.max(A.y, B.y) + 1, Math.min(A.y + A.h, B.y + B.h) - 3];
        if (range[0] <= range[1]) {
          const left = A.x + A.w + 1;
          out.push({
            a: i, b: j, sideA: 'E', vertical: false, range,
            corridor: (a0) => ({ x: left, y: a0, w: Lh, h: 2 }),
            pad: (a0) => ({ x: left, y: a0 - 1, w: Lh, h: 4 }),
            doorA: (a0) => [[A.x + A.w, a0], [A.x + A.w, a0 + 1]],
            doorB: (a0) => [[B.x - 1, a0], [B.x - 1, a0 + 1]],
          });
        }
      }
    }
  }
  return out;
}

function addLoops(b: Builder, rng: Rng, wanted: number): number {
  const candidates = loopCandidates(b);
  // Deterministic shuffle (Fisher-Yates with the seeded RNG).
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = rng.below(i + 1);
    [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
  }
  let added = 0;
  for (const c of candidates) {
    if (added >= wanted) break;
    const sideB = OPPOSITE[c.sideA];
    if (b.adjacent(c.a, c.b) || b.roomSides[c.a]!.has(c.sideA) || b.roomSides[c.b]!.has(sideB)) continue;
    const a0 = rng.int(c.range[0], c.range[1]);
    if (!b.free(c.pad(a0), [c.a, c.b])) continue;
    b.addDoor(c.a, c.sideA, c.doorA(a0));
    b.addDoor(c.b, sideB, c.doorB(a0));
    b.addCorridor(c.corridor(a0), c.vertical, b.newComponent([c.a, c.b]));
    added++;
  }
  return added;
}

export function generateLayout(rng: Rng, o: LayoutOptions): Layout | null {
  const b = new Builder();
  const w0 = rng.int(8, 11), h0 = rng.int(7, 9);
  b.addRoom({ x: (SIZE - w0) >> 1, y: (SIZE - h0) >> 1, w: w0, h: h0 });

  let budget = o.rooms * 40;
  while (b.rooms.length < o.rooms && budget-- > 0) tryGrow(b, rng, o);
  if (b.rooms.length < o.minRooms) return null;
  const loopsAdded = addLoops(b, rng, o.loops);
  return crop(b, loopsAdded);
}

function crop(b: Builder, loopsAdded: number): Layout {
  let x0 = SIZE, y0 = SIZE, x1 = 0, y1 = 0;
  for (let i = 0; i < b.kind.length; i++) {
    if (b.kind[i] === VOID) continue;
    const x = i % SIZE, y = (i - x) / SIZE;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const M = 2; // margin of void around the hull
  const ox = x0 - M, oy = y0 - M;
  const width = x1 - x0 + 1 + 2 * M, height = y1 - y0 + 1 + 2 * M;
  const cells = new Uint8Array(width * height);
  const roomOf = new Int16Array(width * height).fill(-1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y + oy) * SIZE + (x + ox);
      cells[y * width + x] = b.kind[src]!;
      if (b.kind[src] === FLOOR) roomOf[y * width + x] = b.owner[src]!;
    }
  }
  // Corridor side walls: any void cell touching walkable space (8-neighbourhood) becomes wall.
  const walls: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (cells[y * width + x] !== VOID) continue;
      let touches = false;
      for (let dy = -1; dy <= 1 && !touches; dy++) {
        for (let dx = -1; dx <= 1 && !touches; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && isWalkable(cells[ny * width + nx]!)) touches = true;
        }
      }
      if (touches) walls.push(y * width + x);
    }
  }
  for (const i of walls) cells[i] = WALL;

  const shift = (r: Rect): Rect => ({ x: r.x - ox, y: r.y - oy, w: r.w, h: r.h });
  return {
    width, height, cells, roomOf,
    rooms: b.rooms.map(shift),
    doors: b.doors.map((d, id) => ({ id, room: d.room, side: d.side, cells: d.cells.map(([x, y]) => [x - ox, y - oy] as const) })),
    corridors: b.corridors.map((c) => ({ id: c.id, rect: shift(c.rect), vertical: c.vertical })),
    componentRooms: b.components.map((s) => [...s].sort((p, q) => p - q)),
    loopsAdded,
    bends: b.bends,
    branches: b.branches,
  };
}
