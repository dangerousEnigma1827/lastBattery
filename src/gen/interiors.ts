// Room furnishing by recipe (not random scattering). Each room type has an ordered program of
// placements in architectural zones: a rhythm along the back wall, a landmark island, side-wall runs,
// the front wall and corners. The seeded RNG varies counts, variants, alignment and mirroring, so
// rooms differ between maps but always read as their type. Doorway approaches and the space around
// astronauts, the spawn and the pod console stay clear, and every placement must keep the room's
// free floor connected, so nothing can block movement.

import type { Rng } from '../core/rng';
import { cellOf, OBSTACLE, type Door, type Point, type Prop, type Rect } from './geometry';

type Zone = 'back' | 'backCenter' | 'backEnd' | 'west' | 'east' | 'front' | 'center' | 'corner';

interface Piece { readonly kind: string; readonly w: number; readonly h: number }

interface Placement {
  readonly zone: Zone;
  /** Pieces placed in order, cycling (e.g. bed, nightstand, bed, nightstand...). */
  readonly seq: readonly Piece[];
  /** Alternative sequences; one is chosen per room. */
  readonly alt?: readonly (readonly Piece[])[];
  readonly count: readonly [number, number];
  /** Empty cells kept between consecutive pieces of this placement. */
  readonly gap?: number;
  /** Percent chance this placement is used at all. */
  readonly chance?: number;
  /** Zone to try when nothing fits in the main zone (e.g. a landmark that doesn't fit the centre goes to the back wall). */
  readonly fallback?: Zone;
}

const P = (kind: string, w: number, h: number): Piece => ({ kind, w, h });

/** Furnishing programs per room type (sizes in cells; 1 cell = 1 m, docs/world-scale.md). */
export const RECIPES: Readonly<Record<string, readonly Placement[]>> = {
  medbay: [
    { zone: 'backEnd', seq: [P('scanner', 3, 2)], count: [1, 1], chance: 85 },
    { zone: 'back', seq: [P('medBed', 1, 2), P('nightstand', 1, 1)], alt: [[P('medBed', 1, 2), P('ivStand', 1, 1)]], count: [3, 7] , fallback: 'front' },
    { zone: 'west', seq: [P('cabinet', 1, 1), P('cabinet', 1, 1), P('sink', 1, 1)], count: [2, 3] },
    { zone: 'east', seq: [P('terminal', 2, 2)], count: [1, 1], chance: 80 },
    { zone: 'corner', seq: [P('plant', 1, 1)], count: [1, 2] },
  ],
  engine: [
    { zone: 'center', seq: [P('engineCore', 3, 3)], alt: [[P('engineCore', 2, 2)]], count: [1, 1], fallback: 'backCenter' },
    { zone: 'back', seq: [P('pipeBank', 1, 1), P('generator', 2, 2), P('pipeBank', 1, 1)], count: [2, 5] },
    { zone: 'west', seq: [P('workbench', 2, 1), P('barrels', 1, 1)], count: [1, 3], gap: 1 },
    { zone: 'east', seq: [P('controlPanel', 1, 1), P('barrels', 1, 1)], count: [1, 3] },
    { zone: 'corner', seq: [P('barrels', 1, 1)], count: [1, 2] },
    { zone: 'front', seq: [P('controlPanel', 1, 1), P('barrels', 1, 1)], count: [1, 3], chance: 60 },
  ],
  reactor: [
    { zone: 'center', seq: [P('reactorCore', 2, 2)], alt: [[P('reactorCore', 3, 3)]], count: [1, 1], fallback: 'backCenter' },
    { zone: 'back', seq: [P('coolantTank', 1, 1), P('pipeBank', 1, 1)], count: [2, 6] },
    { zone: 'east', seq: [P('controlPanel', 1, 1)], count: [1, 2], gap: 1 },
    { zone: 'west', seq: [P('coolantTank', 1, 1)], count: [1, 2], gap: 1 },
    { zone: 'corner', seq: [P('barrels', 1, 1)], count: [1, 2] },
    { zone: 'front', seq: [P('coolantTank', 1, 1), P('barrels', 1, 1)], count: [1, 3], chance: 70 },
  ],
  control: [
    { zone: 'backCenter', seq: [P('consoleBank', 3, 2)], alt: [[P('consoleBank', 4, 2)], [P('consoleBank', 2, 2)]], count: [1, 2], gap: 1, fallback: 'front' },
    { zone: 'center', seq: [P('navTable', 2, 2)], count: [1, 1], chance: 90 },
    { zone: 'east', seq: [P('serverRack', 1, 1)], count: [1, 3] },
    { zone: 'west', seq: [P('locker', 1, 1), P('cabinet', 1, 1)], count: [1, 2] },
    { zone: 'corner', seq: [P('plant', 1, 1)], count: [1, 2] },
  ],
  crewQuarters: [
    { zone: 'back', seq: [P('bunk', 1, 2), P('locker', 1, 1)], alt: [[P('bunk', 1, 2), P('nightstand', 1, 1)]], count: [2, 7] , fallback: 'front' },
    { zone: 'center', seq: [P('table', 2, 2)], count: [1, 1], chance: 85 },
    { zone: 'west', seq: [P('desk', 2, 2)], count: [1, 1], chance: 70 },
    { zone: 'east', seq: [P('locker', 1, 1)], count: [1, 2], chance: 70 },
    { zone: 'corner', seq: [P('plant', 1, 1)], count: [1, 2] },
    { zone: 'front', seq: [P('locker', 1, 1)], count: [1, 3], chance: 50 },
  ],
  storage: [
    { zone: 'back', seq: [P('shelf', 2, 1)], count: [2, 5] , fallback: 'front' },
    { zone: 'west', seq: [P('crates', 1, 1), P('barrels', 1, 1)], count: [2, 4] },
    { zone: 'center', seq: [P('crateStack', 2, 2)], count: [1, 1], chance: 80 },
    { zone: 'east', seq: [P('container', 2, 1)], count: [1, 2], gap: 1 },
    { zone: 'corner', seq: [P('barrels', 1, 1), P('crates', 1, 1)], count: [1, 3] },
    { zone: 'front', seq: [P('barrels', 1, 1), P('crates', 1, 1)], count: [1, 3], chance: 65 },
  ],
  cargo: [
    { zone: 'back', seq: [P('container', 2, 1)], alt: [[P('container', 3, 1)]], count: [2, 4] , fallback: 'front' },
    { zone: 'center', seq: [P('crateStack', 2, 2)], count: [1, 1], chance: 85 },
    { zone: 'west', seq: [P('crates', 1, 1)], count: [1, 3] },
    { zone: 'east', seq: [P('crates', 1, 1), P('barrels', 1, 1)], count: [1, 3] },
    { zone: 'corner', seq: [P('barrels', 1, 1)], count: [1, 2] },
    { zone: 'front', seq: [P('crates', 1, 1), P('barrels', 1, 1)], count: [1, 3], chance: 65 },
  ],
  comms: [
    { zone: 'center', seq: [P('dishArray', 2, 2)], count: [1, 1], chance: 85, fallback: 'backEnd' },
    { zone: 'back', seq: [P('commsConsole', 2, 2)], count: [1, 3], gap: 1 , fallback: 'front' },
    { zone: 'east', seq: [P('serverRack', 1, 1)], count: [1, 3] },
    { zone: 'west', seq: [P('antennaRack', 1, 1)], count: [1, 2], gap: 1 },
    { zone: 'corner', seq: [P('plant', 1, 1)], count: [1, 1] },
    { zone: 'front', seq: [P('antennaRack', 1, 1)], count: [1, 2], chance: 50, gap: 2 },
  ],
  lab: [
    { zone: 'center', seq: [P('labIsland', 3, 2)], alt: [[P('labIsland', 2, 2)]], count: [1, 1], chance: 90, fallback: 'front' },
    { zone: 'back', seq: [P('fumeHood', 2, 1), P('workbench', 2, 1)], count: [2, 4] , fallback: 'front' },
    { zone: 'west', seq: [P('specimenTank', 1, 1)], count: [2, 3] },
    { zone: 'east', seq: [P('cabinet', 1, 1), P('specimenTank', 1, 1)], count: [1, 3] },
    { zone: 'corner', seq: [P('plant', 1, 1)], count: [1, 1] },
    { zone: 'front', seq: [P('workbench', 2, 1)], count: [1, 2], chance: 75, gap: 1 },
  ],
  cryoBay: [
    { zone: 'back', seq: [P('cryoPod', 1, 2), P('monitor', 1, 1)], count: [2, 7] , fallback: 'front' },
    { zone: 'west', seq: [P('locker', 1, 1)], count: [1, 3] },
    { zone: 'east', seq: [P('terminal', 2, 2)], count: [1, 1], chance: 70 },
    { zone: 'corner', seq: [P('plant', 1, 1)], count: [1, 1] },
  ],
  escapePod: [
    { zone: 'back', seq: [P('seatRow', 3, 1)], alt: [[P('seatRow', 2, 1)]], count: [2, 2] },
    { zone: 'east', seq: [P('locker', 1, 2)], count: [1, 1] },
    { zone: 'corner', seq: [P('fuelCell', 1, 1)], count: [1, 2] },
  ],
};

/** Every prop kind each room type can contain (used by tests and the renderer). */
export const PROP_KINDS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(RECIPES).map(([type, list]) => [type, [...new Set(list.flatMap((p) => [...p.seq, ...(p.alt ?? []).flat()].map((x) => x.kind)))]]),
);

export interface RoomInteriorInput {
  readonly room: number;
  readonly type: string;
  readonly rect: Rect;
  readonly doors: readonly Door[];
  /** Points that must stay reachable with free space around them (astronauts, spawn, console). */
  readonly keepClear: readonly Point[];
}

const cheb = (ax: number, ay: number, bx: number, by: number) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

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

/** Cells that must stay walkable: doorway approaches, keep-clear rings, the escape pod hatch bay. */
export function blockedCells(input: RoomInteriorInput): Uint8Array {
  const { rect, room } = input;
  const W = rect.w, H = rect.h;
  const blocked = new Uint8Array(W * H);
  const mark = (x: number, y: number) => { if (x >= rect.x && y >= rect.y && x < rect.x + W && y < rect.y + H) blocked[(y - rect.y) * W + (x - rect.x)] = 1; };
  for (const d of input.doors) {
    if (d.room !== room) continue;
    for (const [dx, dy] of d.cells) {
      const ix = Math.min(Math.max(dx, rect.x), rect.x + W - 1), iy = Math.min(Math.max(dy, rect.y), rect.y + H - 1);
      for (let y = iy - 1; y <= iy + 1; y++) for (let x = ix - 1; x <= ix + 1; x++) mark(x, y);
      // Two more cells straight in from the doorway, so entrances never feel cramped.
      const sx = Math.sign(ix - dx), sy = Math.sign(iy - dy);
      for (let i = 1; i <= 2; i++) mark(ix + sx * i, iy + sy * i);
    }
  }
  for (const p of input.keepClear) {
    const [cx, cy] = cellOf(p);
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) mark(x, y);
  }
  if (input.type === 'escapePod') {
    // Keep the floor in front of the airlock hatch (back wall centre) open.
    const hx = rect.x + Math.floor((W - 2) / 2);
    for (let x = hx; x < hx + 2; x++) for (let y = rect.y; y < rect.y + 2; y++) mark(x, y);
  }
  return blocked;
}

/** Candidate top-left cells for a piece in a zone, in order of preference. */
function candidates(zone: Zone, rect: Rect, w: number, h: number, rng: Rng, mirrored: boolean): [number, number][] {
  const out: [number, number][] = [];
  const xs: number[] = [];
  for (let x = rect.x; x + w <= rect.x + rect.w; x++) xs.push(x);
  const ys: number[] = [];
  for (let y = rect.y; y + h <= rect.y + rect.h; y++) ys.push(y);
  const top = rect.y, bottom = rect.y + rect.h - h, left = rect.x, right = rect.x + rect.w - w;
  const mid = rect.x + Math.floor((rect.w - w) / 2);
  switch (zone) {
    case 'back': for (const x of mirrored ? [...xs].reverse() : xs) out.push([x, top]); break;
    case 'backCenter': for (const x of [...xs].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))) out.push([x, top]); break;
    case 'backEnd': for (const x of mirrored ? xs : [...xs].reverse()) out.push([x, top]); break;
    case 'front': for (const x of mirrored ? [...xs].reverse() : xs) out.push([x, bottom]); break;
    case 'west': for (const y of ys.slice(1)) out.push([left, y]); break;
    case 'east': for (const y of ys.slice(1)) out.push([right, y]); break;
    case 'center': {
      const cx = rect.x + (rect.w - w) / 2, cy = rect.y + (rect.h - h) / 2 + 0.5;
      const all: [number, number][] = [];
      for (let y = rect.y + 1; y + h <= rect.y + rect.h - 1; y++) for (let x = rect.x + 1; x + w <= rect.x + rect.w - 1; x++) all.push([x, y]);
      all.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy) || a[1] - b[1] || a[0] - b[0]);
      out.push(...all.slice(0, 12));
      break;
    }
    case 'corner': {
      const cs: [number, number][] = [[left, bottom], [right, bottom], [left, top], [right, top]];
      for (let i = cs.length - 1; i > 0; i--) { const j = rng.below(i + 1); [cs[i], cs[j]] = [cs[j]!, cs[i]!]; }
      out.push(...cs);
      break;
    }
  }
  return out;
}

/** Furnishes one room by its recipe. Returns props (cells are not modified here). */
export function placeRoomProps(rng: Rng, input: RoomInteriorInput, firstId: number): Prop[] {
  const { rect, room } = input;
  const W = rect.w, H = rect.h;
  const recipe = RECIPES[input.type] ?? RECIPES.storage!;
  const blocked = blockedCells(input);
  const taken = new Uint8Array(W * H);
  const props: Prop[] = [];
  const mirrored = rng.below(2) === 1;
  const idx = (x: number, y: number) => (y - rect.y) * W + (x - rect.x);

  const fits = (x: number, y: number, w: number, h: number, island: boolean): boolean => {
    if (x < rect.x || y < rect.y || x + w > rect.x + W || y + h > rect.y + H) return false;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (taken[idx(xx, yy)] || blocked[idx(xx, yy)]) return false;
    if (island) {
      // Islands keep a ring of walkable floor all round (and stay off the walls).
      if (x === rect.x || y === rect.y || x + w === rect.x + W || y + h === rect.y + H) return false;
      for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) if (taken[idx(xx, yy)]) return false;
    }
    return true;
  };
  const place = (x: number, y: number, piece: Piece): boolean => {
    const cells: number[] = [];
    for (let yy = y; yy < y + piece.h; yy++) for (let xx = x; xx < x + piece.w; xx++) cells.push(idx(xx, yy));
    for (const i of cells) taken[i] = 1;
    if (!allFreeConnected(taken, W, H)) { for (const i of cells) taken[i] = 0; return false; }
    props.push({ id: firstId + props.length, room, rect: { x, y, w: piece.w, h: piece.h }, kind: piece.kind });
    return true;
  };
  /** Keeps the floor ring around a free-standing landmark walkable for everything placed later. */
  const reserveRing = (x: number, y: number, w: number, h: number) => {
    for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) {
      if (xx >= rect.x && yy >= rect.y && xx < rect.x + W && yy < rect.y + H && !taken[idx(xx, yy)]) blocked[idx(xx, yy)] = 1;
    }
  };

  for (const pl of recipe) {
    if (pl.chance !== undefined && rng.below(100) >= pl.chance) continue;
    const options = [pl.seq, ...(pl.alt ?? [])];
    const seq = options[rng.below(options.length)]!;
    const want = rng.int(pl.count[0], pl.count[1]);
    const gap = pl.gap ?? 0;
    const zoneMirrored = pl.zone === 'west' || pl.zone === 'east' ? false : mirrored;
    const zone: Zone = mirrored && pl.zone === 'west' ? 'east' : mirrored && pl.zone === 'east' ? 'west' : pl.zone;
    // Sequences advance along their wall: `edge` is the next free position in the walking direction.
    const linear = zone !== 'center' && zone !== 'corner';
    const vertical = zone === 'west' || zone === 'east';
    let edge = zoneMirrored && !vertical ? Infinity : -Infinity;
    let placed = 0;
    for (let n = 0; n < want; n++) {
      const piece = seq[n % seq.length]!;
      let ok = false;
      for (const [x, y] of candidates(zone, rect, piece.w, piece.h, rng, zoneMirrored)) {
        if (linear) {
          if (vertical ? y < edge : zoneMirrored ? x + piece.w > edge : x < edge) continue;
        }
        if (!fits(x, y, piece.w, piece.h, zone === 'center')) continue;
        if (place(x, y, piece)) {
          if (zone === 'center') reserveRing(x, y, piece.w, piece.h);
          edge = vertical ? y + piece.h + gap : zoneMirrored ? x - gap : x + piece.w + gap;
          ok = true;
          break;
        }
      }
      if (ok) placed++;
      else if (linear) break; // the wall is full
    }
    if (placed === 0 && pl.fallback) {
      // Smallest variant first, in the fallback zone, then along the back or front wall.
      const pieces = options.map((o) => o[0]!).sort((a, b) => a.w * a.h - b.w * b.h);
      search: for (const piece of pieces) {
        for (const z of [pl.fallback, 'back', 'front'] as const) {
          for (const [x, y] of candidates(z, rect, piece.w, piece.h, rng, mirrored)) {
            if (fits(x, y, piece.w, piece.h, false) && place(x, y, piece)) break search;
          }
        }
      }
    }
    void placed;
  }
  return props;
}

/** Marks prop footprints as solid obstacle cells. */
export function paintProps(cells: Uint8Array, width: number, props: readonly Prop[]): void {
  for (const p of props) {
    for (let y = p.rect.y; y < p.rect.y + p.rect.h; y++) for (let x = p.rect.x; x < p.rect.x + p.rect.w; x++) cells[y * width + x] = OBSTACLE;
  }
}
