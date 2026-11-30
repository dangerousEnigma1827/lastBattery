import { describe, expect, it } from 'vitest';
import { runBot } from '../core/bots';
import { CONSOLE_RANGE, GameSession, RESCUE_RANGE, TRAIL_SPACING } from '../game/session';
import { followPath, idle, interact } from '../game/testing/autopilot';
import { DIFFICULTIES } from './difficulty';
import { generateMap } from './generate';
import { CELL, cellOf, isWalkable } from './geometry';
import { pointAlong, polylineLength, routeLegs, simplify } from './paths';

const maps = Array.from({ length: 300 }, (_, i) => generateMap(BigInt(31_000 + i), DIFFICULTIES[i % 3]!));

/** Every cell a polyline of axis-aligned segments passes through. */
function cellsOf(points: readonly { x: number; y: number }[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < points.length; i++) {
    const [x, y] = cellOf(points[i]!);
    if (i === 0) { out.push([x, y]); continue; }
    const [px, py] = cellOf(points[i - 1]!);
    expect(px === x || py === y).toBe(true); // axis-aligned
    const n = Math.max(Math.abs(x - px), Math.abs(y - py));
    for (let k = 1; k <= n; k++) out.push([px + Math.sign(x - px) * k, py + Math.sign(y - py) * k]);
  }
  return out;
}

describe('routeLegs: the optimal route laid out on the ship', () => {
  it('is continuous, walkable, and crosses exactly the rooms its actions enter (300 maps, plus a bot route)', () => {
    for (const m of maps) {
      const g = m.geometry;
      for (const actions of [m.solution.actions, runBot(m.logical, 'nearest').actions]) {
        const legs = routeLegs(g, m.logical, actions);
        expect(legs.length).toBe(actions.length);
        const entered: number[] = [];
        let zone = m.logical.start;
        let prevEnd: [number, number] | null = cellOf(g.spawn);
        legs.forEach((leg, k) => {
          const cells = cellsOf(leg.points);
          expect(cells[0]).toEqual(prevEnd); // each leg starts where the last one ended
          for (const [x, y] of cells) {
            expect(isWalkable(g.cells[y * g.width + x]!), `${m.seedCode} leg ${k}`).toBe(true);
            const r = g.roomOf[y * g.width + x]!;
            if (r >= 0 && r !== zone) { entered.push(r); zone = r; }
          }
          prevEnd = cells[cells.length - 1]!;
          const a = actions[k]!;
          const [ex, ey] = prevEnd;
          const end = { x: ex * CELL + CELL / 2, y: ey * CELL + CELL / 2 };
          if (a.kind === 'rescue') {
            // Walks up to an astronaut of the same room (interchangeable), within rescue range.
            const who = leg.astronaut!;
            expect(m.logical.astronauts[who]!.room).toBe(m.logical.astronauts[a.astronaut]!.room);
            expect(Math.hypot(g.astronauts[who]!.x - end.x, g.astronauts[who]!.y - end.y)).toBeLessThanOrEqual(RESCUE_RANGE);
          }
          if (a.kind === 'activatePod') {
            expect(Math.hypot(g.podConsole.x - end.x, g.podConsole.y - end.y)).toBeLessThanOrEqual(CONSOLE_RANGE);
            expect(zone).toBe(m.logical.pod);
          }
        });
        // Each astronaut is walked to at most once.
        const who = legs.filter((l) => l.astronaut !== undefined).map((l) => l.astronaut);
        expect(new Set(who).size).toBe(who.length);
        expect(entered).toEqual(actions.filter((a) => a.kind === 'enter').map((a) => (a as { to: number }).to));
      }
    }
  });

  it('is a real playthrough: walking it in a game session gives exactly the solver result (60 maps)', () => {
    for (const m of maps.slice(0, 60)) {
      const s = new GameSession(m);
      const legs = routeLegs(m.geometry, m.logical, m.solution.actions);
      legs.forEach((leg, k) => {
        const a = m.solution.actions[k]!;
        followPath(s, cellsOf(leg.points));
        if (a.kind !== 'enter') { idle(s, 30); interact(s); } // wait out the 0.35 s rescue lock, as a player would
      });
      expect(s.status).toBe('escaped');
      expect(s.run.rescues).toBe(m.solution.rescued);
      expect(s.run.battery).toBe(m.solution.remaining);
      // The session recorded the walk: monotonic steps, spaced samples, ending on the last action.
      const t = s.trail;
      for (let i = 1; i < t.length; i++) {
        expect(t[i]!.step).toBeGreaterThanOrEqual(t[i - 1]!.step);
        if (t[i]!.step === t[i - 1]!.step) expect(Math.hypot(t[i]!.x - t[i - 1]!.x, t[i]!.y - t[i - 1]!.y)).toBeGreaterThanOrEqual(TRAIL_SPACING);
      }
      expect(t[t.length - 1]!.step).toBe(s.actions.length);
      expect(t.length).toBeGreaterThan(10);
    }
  });
});

describe('polyline helpers', () => {
  it('simplify drops collinear points and duplicates', () => {
    expect(simplify([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 5 }, { x: 0, y: 9 }, { x: 4, y: 9 }])).toEqual([{ x: 0, y: 0 }, { x: 0, y: 9 }, { x: 4, y: 9 }]);
  });
  it('pointAlong walks the length, clamped at both ends', () => {
    const p = [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }];
    expect(polylineLength(p)).toBe(20);
    expect(pointAlong(p, 15)).toEqual({ x: 5, y: 10 });
    expect(pointAlong(p, -3)).toEqual({ x: 0, y: 0 });
    expect(pointAlong(p, 99)).toEqual({ x: 10, y: 10 });
    expect(CELL).toBe(16);
  });
});
