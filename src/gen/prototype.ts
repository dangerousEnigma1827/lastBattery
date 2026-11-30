// Hand-built map used as a render-test fixture (no longer reachable in the game): one furnished Medbay, one corridor
// with a bend, and a small escape-pod chamber so the scene is fully playable.
// It is a normal GeneratedMap (validated like any other), just not random.

import { computeMetrics } from '../core/metrics';
import { freezeMap } from '../core/map';
import { explore, solve } from '../core/solver';
import type { LogicalMap } from '../core/types';
import { PRESETS } from './difficulty';
import type { GeneratedMap } from './generate';
import { CELL, cellCenter, corridorComponents, CORRIDOR, deriveEdges, DOOR, FLOOR, OBSTACLE, VOID, WALL, isWalkable, type Door, type Prop, type Rect, type WorldGeometry } from './geometry';
import { qualityScore } from './quality';

export const PROTOTYPE_SEED_CODE = 'LB-PROTOTYPE';

export function makePrototypeMap(): GeneratedMap {
  const width = 30, height = 26;
  const cells = new Uint8Array(width * height);
  const roomOf = new Int16Array(width * height).fill(-1);
  const set = (x: number, y: number, k: number, room = -1) => { cells[y * width + x] = k; roomOf[y * width + x] = room; };
  const rect = (r: Rect, k: number, room = -1) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) set(x, y, k, room); };

  const medbay: Rect = { x: 3, y: 12, w: 12, h: 9 };
  const pod: Rect = { x: 17, y: 3, w: 8, h: 6 };
  rect(medbay, FLOOR, 0);
  rect(pod, FLOOR, 1);
  const doors: Door[] = [
    { id: 0, room: 0, side: 'E', cells: [[15, 15], [15, 16]] },
    { id: 1, room: 1, side: 'S', cells: [[20, 9], [21, 9]] },
  ];
  const corridorRects: Rect[] = [{ x: 16, y: 15, w: 4, h: 2 }, { x: 20, y: 10, w: 2, h: 7 }];
  for (const c of corridorRects) rect(c, CORRIDOR);
  for (const d of doors) for (const [x, y] of d.cells) set(x, y, DOOR);
  // Walls: every empty cell touching walkable space (8-neighbourhood).
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (cells[y * width + x] !== VOID) continue;
    let touch = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < width && ny < height && isWalkable(cells[ny * width + nx]!)) touch = true;
    }
    if (touch) cells[y * width + x] = WALL;
  }

  // Medbay composition: a bed bay along the back wall, the diagnostic pod as the room's landmark,
  // supplies along the west wall, the doctor's workstation by the entrance, an open treatment area.
  const props: Prop[] = [
    { id: 0, room: 0, rect: { x: 3, y: 12, w: 1, h: 1 }, kind: 'plant' },
    { id: 1, room: 0, rect: { x: 4, y: 12, w: 1, h: 2 }, kind: 'medBed' },
    { id: 2, room: 0, rect: { x: 5, y: 12, w: 1, h: 1 }, kind: 'nightstand' },
    { id: 3, room: 0, rect: { x: 6, y: 12, w: 1, h: 2 }, kind: 'medBed' },
    { id: 4, room: 0, rect: { x: 7, y: 12, w: 1, h: 1 }, kind: 'ivStand' },
    { id: 5, room: 0, rect: { x: 8, y: 12, w: 1, h: 2 }, kind: 'medBed' },
    { id: 6, room: 0, rect: { x: 11, y: 12, w: 3, h: 2 }, kind: 'scanner' },
    { id: 7, room: 0, rect: { x: 3, y: 15, w: 1, h: 1 }, kind: 'cabinet' },
    { id: 8, room: 0, rect: { x: 3, y: 16, w: 1, h: 1 }, kind: 'cabinet' },
    { id: 9, room: 0, rect: { x: 3, y: 18, w: 1, h: 1 }, kind: 'sink' },
    { id: 10, room: 0, rect: { x: 12, y: 18, w: 2, h: 2 }, kind: 'terminal' },
    // Escape pod: seat rows either side of the airlock hatch, lockers, a fuel cell.
    { id: 11, room: 1, rect: { x: 17, y: 3, w: 3, h: 1 }, kind: 'seatRow' },
    { id: 12, room: 1, rect: { x: 22, y: 3, w: 3, h: 1 }, kind: 'seatRow' },
    { id: 13, room: 1, rect: { x: 24, y: 6, w: 1, h: 2 }, kind: 'locker' },
    { id: 14, room: 1, rect: { x: 17, y: 7, w: 1, h: 1 }, kind: 'fuelCell' },
  ];
  for (const p of props) rect(p.rect, OBSTACLE, p.room);

  const astronauts = [{ x: 9 * CELL + 7, y: 16 * CELL + 6 }];
  const geometry: WorldGeometry = {
    width, height, cells, roomOf,
    rooms: [medbay, pod], doors,
    corridors: corridorRects.map((r, id) => ({ id, rect: r, vertical: r.h > r.w })),
    props, astronauts,
    spawn: cellCenter(6, 17),
    podConsole: cellCenter(20, 5),
  };
  const logical: LogicalMap = freezeMap({
    seed: PROTOTYPE_SEED_CODE, version: 0,
    rooms: [{ id: 0, type: 'medbay' }, { id: 1, type: 'escapePod' }],
    edges: deriveEdges(geometry), start: 0, pod: 1,
    astronauts: [{ id: 0, room: 0 }],
    battery: 3,
  });
  const exp = explore(logical);
  const metrics = computeMetrics(exp);
  return {
    seed: 0n, seedCode: PROTOTYPE_SEED_CODE, difficulty: 'easy', attempt: 0, fallback: false,
    logical, geometry, metrics, score: qualityScore(metrics, PRESETS.easy), solution: solve(logical, exp),
    layoutStats: { bends: 1, branches: 0, loops: 0 },
  };
}

/** Corridor bookkeeping for validation (the prototype has one corridor stretch). */
export const prototypeComponents = (g: WorldGeometry) => corridorComponents(g).map((c) => c.rooms);
