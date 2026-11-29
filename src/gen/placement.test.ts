import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { cellOf, type Door } from './geometry';
import { placeAstronauts, roomCapacity } from './placement';

const rect = { x: 10, y: 10, w: 9, h: 7 };
const doors: Door[] = [
  { id: 0, room: 0, side: 'N', cells: [[13, 9], [14, 9]] },
  { id: 1, room: 0, side: 'W', cells: [[9, 13], [9, 14]] },
  { id: 2, room: 5, side: 'S', cells: [[12, 17], [13, 17]] }, // another room's door: ignored
];
const cheb = (a: number[], b: number[]) => Math.max(Math.abs(a[0]! - b[0]!), Math.abs(a[1]! - b[1]!));

describe('placeAstronauts', () => {
  it('always succeeds up to capacity and follows every placement rule (3000 runs)', () => {
    const rng = new Rng(9n);
    const cap = roomCapacity(rect, 0, doors, []);
    expect(cap).toBeGreaterThanOrEqual(3);
    for (let t = 0; t < 3000; t++) {
      const count = rng.int(1, cap);
      const pts = placeAstronauts(rng, rect, 0, doors, count, [])!;
      expect(pts).toHaveLength(count);
      const cells = pts.map(cellOf);
      for (const [x, y] of cells) {
        expect(x).toBeGreaterThanOrEqual(rect.x + 1); // off the wall ring
        expect(x).toBeLessThanOrEqual(rect.x + rect.w - 2);
        expect(y).toBeGreaterThanOrEqual(rect.y + 1);
        expect(y).toBeLessThanOrEqual(rect.y + rect.h - 2);
        expect(cheb([x, y], [13, 10])).toBeGreaterThanOrEqual(3); // clear of the N doorway
        expect(cheb([x, y], [10, 13])).toBeGreaterThanOrEqual(3); // clear of the W doorway
      }
      for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) expect(cheb(cells[i]!, cells[j]!)).toBeGreaterThanOrEqual(2);
    }
  });

  it('returns null above capacity', () => {
    const cap = roomCapacity(rect, 0, doors, []);
    expect(placeAstronauts(new Rng(1n), rect, 0, doors, cap + 1, [])).toBeNull();
  });

  it('keeps clear of an avoided cell (the spawn point)', () => {
    const rng = new Rng(3n);
    const big = { x: 10, y: 10, w: 12, h: 10 };
    const cap = roomCapacity(big, 0, doors, [[16, 15]]);
    expect(cap).toBeGreaterThanOrEqual(3);
    for (let t = 0; t < 500; t++) {
      const pts = placeAstronauts(rng, big, 0, doors, cap, [[16, 15]]);
      expect(pts).not.toBeNull();
      for (const p of pts!) expect(cheb(cellOf(p), [16, 15])).toBeGreaterThanOrEqual(3);
    }
  });

  it('is deterministic per seed', () => {
    expect(placeAstronauts(new Rng(4n), rect, 0, doors, 3, [])).toEqual(placeAstronauts(new Rng(4n), rect, 0, doors, 3, []));
  });
});
