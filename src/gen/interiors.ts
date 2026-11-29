// Room furniture/machinery (solid obstacles). Walkways between every door, astronaut, the spawn
// and the pod console are reserved first, so props can never cut a room off or block a rescue.

import type { Rng } from '../core/rng';
import { cellOf, OBSTACLE, type Door, type Point, type Prop, type Rect } from './geometry';

/** Prop kinds per room type (greybox labels now, art later). */
export const PROP_KINDS: Readonly<Record<string, readonly string[]>> = {
  cryoBay: ['cryoPod', 'locker', 'monitor'],
  escapePod: ['seatRow', 'locker', 'fuelCell'],
  medbay: ['medBed', 'scanner', 'cabinet'],
  engine: ['turbine', 'pipeBank', 'toolRack'],
  reactor: ['coolantTank', 'pipeBank', 'controlPanel'],
  control: ['console', 'chartTable', 'serverRack'],
  comms: ['antennaRack', 'terminal', 'serverRack'],
  lab: ['workbench', 'specimenTank', 'cabinet'],
  storage: ['crates', 'shelf', 'barrels'],
  cargo: ['crates', 'container', 'barrels'],
  crewQuarters: ['bunk', 'locker', 'table'],
};

const SHAPES: readonly (readonly [number, number])[] = [[1, 1], [2, 1], [1, 2], [2, 2], [3, 1], [1, 3]];

export interface RoomInteriorInput {
  readonly room: number;
  readonly type: string;
  readonly rect: Rect;
  readonly doors: readonly Door[];
  /** Points that must stay reachable with free space around them (astronauts, spawn, console). */
  readonly keepClear: readonly Point[];
}

const cheb = (ax: number, ay: number, bx: number, by: number) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** Cells inside `rect` reserved for walking: a tree of shortest paths joining all anchors, widened by 1. */
export function reservedCells(rect: Rect, anchors: readonly (readonly [number, number])[]): Set<number> {
  const W = rect.w, H = rect.h;
  const local = (x: number, y: number) => (y - rect.y) * W + (x - rect.x);
  const reserved = new Set<number>();
  if (!anchors.length) return reserved;
  // BFS from the first anchor over the (still empty) room floor.
  const [ax, ay] = anchors[0]!;
  const prev = new Int32Array(W * H).fill(-2);
  const start = local(ax, ay);
  prev[start] = -1;
  const queue = [start];
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h]!;
    const x = i % W, y = (i - x) / W;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (prev[j] === -2) { prev[j] = i; queue.push(j); }
    }
  }
  const path = new Set<number>();
  for (const [x, y] of anchors) for (let i = local(x, y); i !== -1; i = prev[i]!) path.add(i);
  for (const i of path) {
    const x = i % W, y = (i - x) / W;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H) reserved.add(ny * W + nx);
    }
  }
  return reserved;
}

/**
 * Places props in one room and returns them (cells are not modified here).
 * Most props hug a wall; big rooms may get one free-standing island with clearance all round.
 */
export function placeRoomProps(rng: Rng, input: RoomInteriorInput, firstId: number): Prop[] {
  const { rect, room } = input;
  const kinds = PROP_KINDS[input.type] ?? ['crates'];
  // Anchors: door inner cells and keep-clear points.
  const anchors: [number, number][] = [];
  for (const d of input.doors) {
    if (d.room !== room) continue;
    for (const [x, y] of d.cells) anchors.push([Math.min(Math.max(x, rect.x), rect.x + rect.w - 1), Math.min(Math.max(y, rect.y), rect.y + rect.h - 1)]);
  }
  const clear = input.keepClear.map(cellOf);
  anchors.push(...clear);
  const reserved = reservedCells(rect, anchors);
  const blocked = new Uint8Array(rect.w * rect.h);
  for (const i of reserved) blocked[i] = 1;
  for (const [cx, cy] of clear) {
    for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) {
      if (cheb(x, y, cx, cy) <= 1) blocked[(y - rect.y) * rect.w + (x - rect.x)] = 1;
    }
  }

  const area = rect.w * rect.h;
  const target = Math.min(7, Math.max(2, 1 + Math.floor(area / 16)));
  const props: Prop[] = [];
  const taken = new Uint8Array(rect.w * rect.h);
  const fits = (r: Rect, island: boolean) => {
    if (r.x < rect.x || r.y < rect.y || r.x + r.w > rect.x + rect.w || r.y + r.h > rect.y + rect.h) return false;
    const pad = island ? 1 : 0;
    for (let y = r.y - pad; y < r.y + r.h + pad; y++) for (let x = r.x - pad; x < r.x + r.w + pad; x++) {
      if (x < rect.x || y < rect.y || x >= rect.x + rect.w || y >= rect.y + rect.h) {
        if (island) return false; // islands keep a cell of floor from every wall
        continue;
      }
      const i = (y - rect.y) * rect.w + (x - rect.x);
      if (taken[i] || ((x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) && blocked[i])) return false;
    }
    return true;
  };
  let islandUsed = area < 60;
  for (let tries = 0; tries < target * 12 && props.length < target; tries++) {
    const [w, h] = SHAPES[rng.below(SHAPES.length)]!;
    const island = !islandUsed && rng.below(100) < 20;
    let x: number, y: number;
    if (island) {
      x = rng.int(rect.x + 1, rect.x + rect.w - w - 1);
      y = rng.int(rect.y + 1, rect.y + rect.h - h - 1);
    } else {
      // Snap against one wall.
      const wall = rng.below(4);
      x = wall === 1 ? rect.x : wall === 3 ? rect.x + rect.w - w : rng.int(rect.x, rect.x + rect.w - w);
      y = wall === 0 ? rect.y : wall === 2 ? rect.y + rect.h - h : rng.int(rect.y, rect.y + rect.h - h);
    }
    const r = { x, y, w, h };
    if (!fits(r, island)) continue;
    const cellsOf: number[] = [];
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) cellsOf.push((yy - rect.y) * rect.w + (xx - rect.x));
    for (const i of cellsOf) taken[i] = 1;
    if (!allFreeConnected(taken, rect.w, rect.h)) {
      for (const i of cellsOf) taken[i] = 0; // would seal off a pocket of floor
      continue;
    }
    if (island) islandUsed = true;
    props.push({ id: firstId + props.length, room, rect: r, kind: kinds[rng.below(kinds.length)]! });
  }
  return props;
}

/** True when every free (non-taken) cell of the room is 4-connected to every other. */
function allFreeConnected(taken: Uint8Array, W: number, H: number): boolean {
  let start = -1, free = 0;
  for (let i = 0; i < taken.length; i++) if (!taken[i]) { free++; if (start < 0) start = i; }
  if (start < 0) return true;
  const seen = new Uint8Array(taken.length);
  const stack = [start];
  seen[start] = 1;
  let count = 0;
  while (stack.length) {
    const i = stack.pop()!;
    count++;
    const x = i % W, y = (i - x) / W;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (!taken[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
  }
  return count === free;
}

/** Marks prop footprints as solid obstacle cells. */
export function paintProps(cells: Uint8Array, width: number, props: readonly Prop[]): void {
  for (const p of props) {
    for (let y = p.rect.y; y < p.rect.y + p.rect.h; y++) for (let x = p.rect.x; x < p.rect.x + p.rect.w; x++) cells[y * width + x] = OBSTACLE;
  }
}
