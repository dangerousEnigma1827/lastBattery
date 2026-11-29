import { describe, expect, it } from 'vitest';
import { CELL } from '../gen/geometry';
import { CORNER_ASSIST, DIRS, FEET_HH, FEET_HW, moveDiagonal, moveStep, overlapsSolid, type Dir, type SolidFn } from './physics';

/** Solid map from ASCII ('#' solid, anything else open). Outside is solid. */
function solidFrom(rows: string[]): SolidFn {
  return (cx, cy) => cy < 0 || cy >= rows.length || cx < 0 || cx >= rows[0]!.length || rows[cy]![cx] === '#';
}
const c = (cx: number, cy: number) => ({ x: cx * CELL + CELL / 2, y: cy * CELL + CELL / 2 });
const STEP = 80 / 60; // SPEED * TICK

const room = solidFrom([
  '##########',
  '#........#',
  '#........#',
  '#........#',
  '#........#',
  '##########',
]);

function push(p: { x: number; y: number }, dir: Dir, ticks: number, solid: SolidFn) {
  let pos = p;
  for (let i = 0; i < ticks; i++) {
    pos = moveStep(pos, dir, STEP, solid).pos;
    expect(overlapsSolid(pos.x, pos.y, solid)).toBe(false);
  }
  return pos;
}

describe('moveStep: open space', () => {
  it.each(DIRS)('moves exactly one step %s', (dir) => {
    const start = c(4, 2);
    const r = moveStep(start, dir, STEP, room);
    expect(r.blocked).toBe(false);
    const dist = Math.hypot(r.pos.x - start.x, r.pos.y - start.y);
    expect(dist).toBeCloseTo(STEP, 9);
    // Strictly one axis.
    expect(r.pos.x === start.x || r.pos.y === start.y).toBe(true);
  });
});

describe('moveStep: walls', () => {
  it.each<[Dir, (p: { x: number; y: number }) => number]>([
    ['left', (p) => p.x - FEET_HW - CELL],
    ['right', (p) => 9 * CELL - (p.x + FEET_HW)],
    ['up', (p) => p.y - FEET_HH - CELL],
    ['down', (p) => 5 * CELL - (p.y + FEET_HH)],
  ])('stops flush against the wall going %s, never inside it', (dir, gap) => {
    const end = push(c(4, 2), dir, 400, room);
    expect(gap(end)).toBeGreaterThanOrEqual(0);
    expect(gap(end)).toBeLessThan(0.01);
    expect(moveStep(end, dir, STEP, room).blocked).toBe(true);
  });

  it('pushing into an inside corner holds position on both axes', () => {
    let p = push(c(4, 2), 'left', 400, room);
    p = push(p, 'up', 400, room);
    const before = p;
    p = push(p, 'left', 50, room);
    p = push(p, 'up', 50, room);
    expect(p).toEqual(before);
  });

  it('never tunnels, even with steps close to a whole cell', () => {
    const thin = solidFrom(['#####', '#.#.#', '#####']);
    let p = c(1, 1);
    for (let i = 0; i < 1000; i++) {
      p = moveStep(p, 'right', CELL * 0.9, thin).pos;
      expect(Math.floor((p.x + FEET_HW) / CELL)).toBeLessThan(2);
    }
  });
});

describe('moveStep: doorways and corridors (2 cells wide)', () => {
  // A wall with a 2-cell gap at columns 4-5, like a door.
  const door = solidFrom([
    '##########',
    '#........#',
    '#........#',
    '####..####',
    '#........#',
    '#........#',
    '##########',
  ]);

  it('walks straight through a doorway when lined up', () => {
    const end = push({ x: 5 * CELL, y: c(0, 1).y }, 'down', 100, door);
    expect(end.y).toBeGreaterThan(4 * CELL);
  });

  it(`corner assist slides into the gap when up to ${CORNER_ASSIST} units off`, () => {
    // Gap spans x in [64, 96]; the box fits when its centre is in [69, 91].
    const start = { x: 4 * CELL + FEET_HW - CORNER_ASSIST + 0.5, y: c(0, 2).y };
    const end = push(start, 'down', 200, door);
    expect(end.y).toBeGreaterThan(4 * CELL);
  });

  it('no assist when far from the gap: the wall just stops you', () => {
    const start = { x: c(1, 2).x, y: c(0, 2).y };
    const end = push(start, 'down', 200, door);
    expect(end.y).toBeLessThan(3 * CELL);
    expect(end.x).toBe(start.x);
  });

  it('a 2-cell corridor with an L-bend can be walked end to end', () => {
    const bend = solidFrom([
      '########',
      '#..#####',
      '#..#####',
      '#.......',
      '#.......',
      '########',
    ]);
    let p = c(1, 1);
    p = push(p, 'down', 60, bend);
    p = push(p, 'right', 200, bend);
    expect(p.x).toBeGreaterThan(6 * CELL);
  });

  it('a T-junction lets you turn into the branch', () => {
    const tee = solidFrom([
      '#########',
      '#.......#',
      '#.......#',
      '####..###',
      '####..###',
      '#########',
    ]);
    let p = c(1, 1);
    p = push(p, 'right', 40, tee); // past the branch
    p = push(p, 'down', 200, tee); // corner assist lines us up if needed
    expect(p.y).toBeGreaterThan(3 * CELL);
  });
});

describe('diagonal movement', () => {
  const open: SolidFn = () => false;
  it('covers the same distance as a straight step (normalised), in all four diagonals', () => {
    for (const [a, b] of [['up', 'left'], ['up', 'right'], ['down', 'left'], ['down', 'right']] as const) {
      const r = moveDiagonal({ x: 100, y: 100 }, a, b, 2, open);
      expect(Math.hypot(r.pos.x - 100, r.pos.y - 100)).toBeCloseTo(2, 9);
      expect(Math.sign(r.pos.x - 100)).toBe(b === 'left' ? -1 : 1);
      expect(Math.sign(r.pos.y - 100)).toBe(a === 'up' ? -1 : 1);
      expect(r.blocked).toBe(false);
    }
  });
  it('slides along a wall: the blocked axis stops, the other keeps moving, never into the wall', () => {
    // Solid column at cell x = 7 (world x >= 112).
    const wall: SolidFn = (cx) => cx >= 7;
    let p = { x: 104, y: 100 };
    for (let i = 0; i < 40; i++) p = moveDiagonal(p, 'down', 'right', 1.5, wall).pos;
    expect(p.x + FEET_HW).toBeLessThanOrEqual(112);
    expect(p.y).toBeGreaterThan(130);
    expect(overlapsSolid(p.x, p.y, wall)).toBe(false);
  });
});
