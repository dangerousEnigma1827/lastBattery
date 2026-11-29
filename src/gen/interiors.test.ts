import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { DIFFICULTIES } from './difficulty';
import { generateMap } from './generate';
import { cellOf, floodWalkable, FLOOR, OBSTACLE, type Door, type Rect } from './geometry';
import { blockedCells, placeRoomProps, PROP_KINDS, RECIPES } from './interiors';

const expectAll = (problems: string[]) => expect(problems.slice(0, 5)).toEqual([]);
const maps = Array.from({ length: 400 }, (_, s) => generateMap(BigInt(40_000 + s), DIFFICULTIES[s % 3]!));

describe('room furnishing: safety (400 maps)', () => {
  it('never blocks doors, astronauts, the spawn or the console, and never seals off floor', () => {
    const problems: string[] = [];
    const expect = (v: unknown, msg?: string) => ({
      toBe: (x: unknown) => { if (v !== x) problems.push(`${msg ?? ''} expected ${String(x)} got ${String(v)}`); },
      not: { toBe: (x: unknown) => { if (v === x) problems.push(`${msg ?? ''} unexpected ${String(x)}`); } },
    });
    for (const m of maps) {
      const g = m.geometry;
      const reach = floodWalkable(g, ...cellOf(g.spawn));
      for (let i = 0; i < g.cells.length; i++) if (g.cells[i] === FLOOR) expect(reach[i], `${m.seedCode} cell ${i}`).toBe(1);
      for (const p of [...g.astronauts, g.spawn, g.podConsole]) {
        const [cx, cy] = cellOf(p);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(g.cells[(cy + dy) * g.width + cx + dx]).not.toBe(OBSTACLE);
      }
      for (const d of g.doors) {
        const r = g.rooms[d.room]!;
        for (const [x, y] of d.cells) {
          const ix = Math.min(Math.max(x, r.x), r.x + r.w - 1), iy = Math.min(Math.max(y, r.y), r.y + r.h - 1);
          for (let yy = iy - 1; yy <= iy + 1; yy++) for (let xx = ix - 1; xx <= ix + 1; xx++) {
            if (xx < r.x || yy < r.y || xx >= r.x + r.w || yy >= r.y + r.h) continue;
            expect(g.cells[yy * g.width + xx], `${m.seedCode} door ${d.id}`).not.toBe(OBSTACLE); // doorway approach is clear
          }
        }
      }
    }
    expectAll(problems);
  }, 120_000);

  it('props never overlap and stay inside their room', () => {
    for (const m of maps.slice(0, 150)) {
      const owner = new Map<number, number>();
      for (const p of m.geometry.props) {
        const r = m.geometry.rooms[p.room]!;
        expect(p.rect.x >= r.x && p.rect.y >= r.y && p.rect.x + p.rect.w <= r.x + r.w && p.rect.y + p.rect.h <= r.y + r.h).toBe(true);
        for (let y = p.rect.y; y < p.rect.y + p.rect.h; y++) for (let x = p.rect.x; x < p.rect.x + p.rect.w; x++) {
          const i = y * m.geometry.width + x;
          expect(owner.has(i), `${m.seedCode} overlap at ${x},${y}`).toBe(false);
          owner.set(i, p.id);
        }
      }
    }
  });
});

describe('room furnishing: identity', () => {
  /** Signature furniture each room type should show in nearly every room of that type. */
  const SIGNATURE: Record<string, string[]> = {
    medbay: ['medBed'], engine: ['engineCore', 'generator'], reactor: ['reactorCore'], control: ['consoleBank'],
    crewQuarters: ['bunk'], storage: ['shelf'], cargo: ['container'], comms: ['commsConsole', 'dishArray'],
    lab: ['fumeHood', 'workbench', 'labIsland'], cryoBay: ['cryoPod'], escapePod: ['seatRow'],
  };

  it('every room type gets its signature pieces (>= 95% of rooms over 400 maps)', () => {
    const seen: Record<string, { rooms: number; hits: number }> = {};
    for (const m of maps) {
      m.logical.rooms.forEach((room) => {
        const kinds = new Set(m.geometry.props.filter((p) => p.room === room.id).map((p) => p.kind));
        const rec = (seen[room.type] ??= { rooms: 0, hits: 0 });
        rec.rooms++;
        if (SIGNATURE[room.type]!.some((k) => kinds.has(k))) rec.hits++;
      });
    }
    void 0;
    for (const [type, { rooms, hits }] of Object.entries(seen)) {
      expect(rooms, type).toBeGreaterThan(20);
      expect(hits / rooms, `${type}: ${hits}/${rooms}`).toBeGreaterThanOrEqual(0.95);
    }
  });

  it('only uses furniture from each room type recipe', () => {
    for (const m of maps.slice(0, 150)) {
      for (const p of m.geometry.props) expect(PROP_KINDS[m.logical.rooms[p.room]!.type]).toContain(p.kind);
    }
  });

  it('landmarks standing free in the room keep a walkable ring all round', () => {
    const islands = new Set(['engineCore', 'reactorCore', 'navTable', 'table', 'dishArray', 'labIsland']);
    let free = 0;
    for (const m of maps.slice(0, 200)) {
      const g = m.geometry;
      for (const p of g.props) {
        if (!islands.has(p.kind)) continue;
        const r = g.rooms[p.room]!;
        const touchesWall = p.rect.x === r.x || p.rect.y === r.y || p.rect.x + p.rect.w === r.x + r.w || p.rect.y + p.rect.h === r.y + r.h;
        if (touchesWall) continue; // landmark moved to a wall (fallback)
        free++;
        for (let y = p.rect.y - 1; y <= p.rect.y + p.rect.h; y++) for (let x = p.rect.x - 1; x <= p.rect.x + p.rect.w; x++) {
          const inside = x >= p.rect.x && x < p.rect.x + p.rect.w && y >= p.rect.y && y < p.rect.y + p.rect.h;
          if (!inside) expect(g.cells[y * g.width + x], `${m.seedCode} ${p.kind}`).not.toBe(OBSTACLE);
        }
      }
    }
    expect(free).toBeGreaterThan(200);
  });

  it('arrangements vary between maps (not one fixed layout per type)', () => {
    const layouts: Record<string, Set<string>> = {};
    for (const m of maps) {
      m.logical.rooms.forEach((room) => {
        const r = m.geometry.rooms[room.id]!;
        const sig = m.geometry.props.filter((p) => p.room === room.id)
          .map((p) => `${p.kind}@${p.rect.x - r.x},${p.rect.y - r.y}`).sort().join(';');
        (layouts[room.type] ??= new Set()).add(sig);
      });
    }
    for (const [type, set] of Object.entries(layouts)) expect(set.size, type).toBeGreaterThan(15);
  });
});

describe('blockedCells', () => {
  it('reserves the doorway approach and the hatch bay, and nothing far from them', () => {
    const rect: Rect = { x: 10, y: 10, w: 8, h: 6 };
    const doors: Door[] = [{ id: 0, room: 0, side: 'S', cells: [[13, 16], [14, 16]] }];
    const b = blockedCells({ room: 0, type: 'escapePod', rect, doors, keepClear: [] });
    const at = (x: number, y: number) => b[(y - 10) * 8 + (x - 10)];
    expect(at(13, 15)).toBe(1); // inside the doorway
    expect(at(13, 13)).toBe(1); // straight in from the doorway
    expect(at(13, 10)).toBe(1); // hatch bay (centre of the back wall)
    expect(at(10, 10)).toBe(0); // back corner stays usable
  });

  it('a recipe never breaks connectivity even in the smallest rooms', () => {
    const rng = new Rng(5n);
    for (const type of Object.keys(RECIPES)) {
      for (let t = 0; t < 60; t++) {
        const rect: Rect = { x: 0, y: 0, w: rng.int(7, 12), h: rng.int(6, 10) };
        const doors: Door[] = [{ id: 0, room: 0, side: 'S', cells: [[3, rect.h], [4, rect.h]] }];
        const props = placeRoomProps(rng, { room: 0, type, rect, doors, keepClear: [] }, 0);
        const taken = new Uint8Array(rect.w * rect.h);
        for (const p of props) for (let y = p.rect.y; y < p.rect.y + p.rect.h; y++) for (let x = p.rect.x; x < p.rect.x + p.rect.w; x++) taken[y * rect.w + x] = 1;
        // Flood from the doorway: every free cell must be reached.
        const seen = new Uint8Array(taken.length);
        const stack = [(rect.h - 1) * rect.w + 3];
        seen[stack[0]!] = 1;
        while (stack.length) {
          const i = stack.pop()!; const x = i % rect.w, y = (i - x) / rect.w;
          for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
            if (nx < 0 || ny < 0 || nx >= rect.w || ny >= rect.h) continue;
            const j = ny * rect.w + nx;
            if (!taken[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
          }
        }
        for (let i = 0; i < taken.length; i++) if (!taken[i]) expect(seen[i], `${type} ${rect.w}x${rect.h}`).toBe(1);
        expect(props.length, `${type} ${rect.w}x${rect.h}`).toBeGreaterThan(2);
      }
    }
  });
});

describe('doorways (400 maps)', () => {
  it('doors of different rooms are never close enough to read as one doubled doorway', () => {
    let worst = Infinity;
    for (const m of maps) {
      const doors = m.geometry.doors;
      for (const a of doors) for (const b of doors) {
        if (a.id >= b.id || a.room === b.room) continue;
        for (const [ax, ay] of a.cells) for (const [bx, by] of b.cells) worst = Math.min(worst, Math.max(Math.abs(ax - bx), Math.abs(ay - by)));
      }
    }
    expect(worst).toBeGreaterThanOrEqual(5); // at least 4 corridor cells between them
  });

  it('every door is one 2-cell opening owned by exactly one room, with no two doors sharing a cell', () => {
    for (const m of maps) {
      const seen = new Set<string>();
      for (const d of m.geometry.doors) {
        expect(d.cells.length).toBe(2);
        for (const [x, y] of d.cells) {
          const key = `${x},${y}`;
          expect(seen.has(key), `${m.seedCode} door ${d.id}`).toBe(false);
          seen.add(key);
        }
      }
    }
  });
});
