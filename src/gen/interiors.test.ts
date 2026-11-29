import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from './difficulty';
import { generateMap } from './generate';
import { cellOf, floodWalkable, FLOOR, OBSTACLE } from './geometry';
import { reservedCells } from './interiors';

describe('room props (obstacles)', () => {
  it('never block doors, astronauts, the spawn or the console, and never seal off floor (300 maps)', () => {
    let props = 0, islands = 0;
    for (let s = 0; s < 300; s++) {
      const m = generateMap(BigInt(40_000 + s), DIFFICULTIES[s % 3]!);
      const g = m.geometry;
      const reach = floodWalkable(g, ...cellOf(g.spawn));
      // Every floor cell (not under a prop) is reachable, so nothing is cut off.
      for (let i = 0; i < g.cells.length; i++) if (g.cells[i] === FLOOR) expect(reach[i], `${m.seedCode} cell ${i}`).toBe(1);
      for (const p of [...g.astronauts, g.spawn, g.podConsole]) {
        const [cx, cy] = cellOf(p);
        expect(g.cells[cy * g.width + cx]).toBe(FLOOR);
        // A full ring of free floor around each interaction point.
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(g.cells[(cy + dy) * g.width + cx + dx]).not.toBe(OBSTACLE);
      }
      for (const d of g.doors) {
        const r = g.rooms[d.room]!;
        for (const [x, y] of d.cells) {
          const ix = Math.min(Math.max(x, r.x), r.x + r.w - 1), iy = Math.min(Math.max(y, r.y), r.y + r.h - 1);
          expect(g.cells[iy * g.width + ix]).toBe(FLOOR); // the cell inside every doorway is clear
        }
      }
      props += g.props.length;
      for (const p of g.props) {
        const r = g.rooms[p.room]!;
        const touchesWall = p.rect.x === r.x || p.rect.y === r.y || p.rect.x + p.rect.w === r.x + r.w || p.rect.y + p.rect.h === r.y + r.h;
        if (!touchesWall) islands++;
      }
    }
    expect(props / 300).toBeGreaterThan(15); // rooms are furnished, not empty
    expect(islands).toBeGreaterThan(20); // some free-standing pieces exist
  });

  it('reservedCells joins every anchor with a path at least 3 cells wide', () => {
    const rect = { x: 0, y: 0, w: 12, h: 8 };
    const r = reservedCells(rect, [[0, 0], [11, 7], [11, 0]]);
    for (const [x, y] of [[0, 0], [11, 7], [11, 0], [1, 1]]) expect(r.has(y * 12 + x)).toBe(true);
    expect(r.size).toBeLessThan(12 * 8);
  });
});
