import { describe, expect, it } from 'vitest';
import { validateLogicalMap } from '../../core/map';
import { GameSession } from '../../game/session';
import { idle, interact, roomAnchor, walkTo } from '../../game/testing/autopilot';
import { DIFFICULTIES } from '../../gen/difficulty';
import { generateMap } from '../../gen/generate';
import { CORRIDOR, DOOR, FLOOR, OBSTACLE, WALL, type WorldGeometry } from '../../gen/geometry';
import { PROP_KINDS, RECIPES } from '../../gen/interiors';
import { makePrototypeMap, prototypeComponents } from '../../gen/prototype';
import { geometryProblems } from '../../gen/validate';
import { drawAstronaut } from './astronaut';
import { LOW_WALL_H, PLAYER_SUIT, CREW_SUITS, ROOM_THEMES, WALL_H } from './palette';
import { drawPropAnimated, drawPropStatic, frameOf, propHeight } from './props';
import { doorGeom, drawDoor, fixturePlan, paintRun, wallHeights, wallRuns } from './walls';
import { ASTRONAUT_HALF_W, ASTRONAUT_HEIGHT } from './astronaut';
import { CHAR_H } from './palette';

/** Recording stand-in for CanvasRenderingContext2D (gradients included). */
function fakeCtx() {
  let calls = 0;
  const state: Record<string, unknown> = {};
  const gradient = { addColorStop() {} };
  const ctx = new Proxy(state, {
    get(t, prop: string) {
      if (prop in t) return t[prop];
      if (prop.startsWith('create')) return () => gradient;
      if (prop === 'measureText') return (s: string) => ({ width: s.length * 6 });
      return () => { calls++; };
    },
    set(t, prop: string, v) { t[prop] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls: () => calls };
}

const open = (k: number) => k === FLOOR || k === OBSTACLE || k === CORRIDOR || k === DOOR;
const maps = () => [makePrototypeMap(), ...Array.from({ length: 80 }, (_, i) => generateMap(BigInt(70_000 + i), DIFFICULTIES[i % 3]!))];

describe('visual prototype map', () => {
  it('is a valid, consistent map like any generated one', () => {
    const m = makePrototypeMap();
    expect(validateLogicalMap(m.logical)).toEqual([]);
    expect(geometryProblems(m.logical, m.geometry, prototypeComponents(m.geometry), 3)).toEqual([]);
    expect(m.logical.edges).toEqual([[0, 1]]);
    expect(m.solution.rescued).toBe(1);
  });

  it('can be played start to finish: rescue the crew member, enter the pod, launch', () => {
    const m = makePrototypeMap();
    const s = new GameSession(m);
    walkTo(s, m.geometry.astronauts[0]!, [0]);
    idle(s, 1);
    interact(s);
    expect(s.run.rescues).toBe(1);
    walkTo(s, roomAnchor(s, 1), [0, 1]);
    walkTo(s, m.geometry.podConsole, [1]);
    idle(s, 1);
    interact(s);
    expect(s.status).toBe('escaped');
    expect(s.run.battery).toBe(m.solution.remaining);
  });
});

describe('3/4 wall model', () => {
  it('every wall cell belongs to exactly one run, and heights follow the rules (81 maps)', () => {
    for (const m of maps()) {
      const g: WorldGeometry = m.geometry;
      const hs = wallHeights(g);
      const covered = new Uint8Array(g.width * g.height);
      for (const r of wallRuns(g, m.logical)) {
        expect(r.x1).toBeGreaterThan(r.x0);
        expect(r.northEdge).toHaveLength(r.x1 - r.x0);
        for (let x = r.x0; x < r.x1; x++) {
          const i = r.row * g.width + x;
          expect(g.cells[i]).toBe(WALL);
          expect(covered[i]).toBe(0);
          covered[i] = 1;
          expect(hs[i]).toBe(r.h);
        }
      }
      for (let i = 0; i < g.cells.length; i++) if (g.cells[i] === WALL) expect(covered[i], `${m.seedCode} cell ${i}`).toBe(1);
      for (let y = 1; y < g.height - 1; y++) for (let x = 0; x < g.width; x++) {
        const i = y * g.width + x;
        if (g.cells[i] !== WALL) continue;
        const south = g.cells[i + g.width]!, north = g.cells[i - g.width]!;
        // Back walls (open floor in front) are always tall; walls with open floor behind them are cut away.
        if (open(south)) expect(hs[i]).toBe(WALL_H);
        else if (open(north)) expect(hs[i]).toBe(LOW_WALL_H);
      }
    }
  });

  it('faces close every visible gap: a tall wall in front of a lower one shows a return face (81 maps)', () => {
    for (const m of maps()) {
      const g = m.geometry;
      const hs = wallHeights(g);
      for (const r of wallRuns(g, m.logical)) {
        for (let x = r.x0; x < r.x1; x++) {
          const below = (r.row + 1) * g.width + x;
          const south = g.cells[below]!;
          if (south === WALL) expect(r.faceH).toBe(Math.max(0, r.h - hs[below]!));
          else expect(r.faceH).toBe(r.h);
        }
      }
    }
  });
});

describe('art painters', () => {
  it('every prop kind the generator can place has a height and draws without errors', () => {
    const kinds = new Set([...Object.values(PROP_KINDS).flat(), 'plant', 'ivStand', 'nightstand', 'sink']);
    for (const kind of kinds) {
      expect(propHeight(kind)).toBeGreaterThan(0);
      for (const theme of Object.values(ROOM_THEMES)) {
        for (const rect of [{ x: 2, y: 3, w: 1, h: 1 }, { x: 2, y: 3, w: 3, h: 1 }, { x: 2, y: 3, w: 1, h: 3 }, { x: 2, y: 3, w: 2, h: 2 }]) {
          const f = fakeCtx();
          const frame = frameOf({ id: 1, room: 0, rect, kind }, 48);
          drawPropStatic(f.ctx, kind, frame, theme, 7);
          drawPropAnimated(f.ctx, kind, frame, theme, 3.2, 7);
          expect(f.calls()).toBeGreaterThan(0);
        }
      }
    }
  });

  it('the astronaut draws in all four facings, walking and idle, player and crew', () => {
    for (const facing of ['up', 'down', 'left', 'right'] as const) {
      for (const suit of [PLAYER_SUIT, ...CREW_SUITS]) {
        for (const [walkBlend, waving] of [[0, false], [1, false], [0, true], [0.5, false]] as const) {
          const f = fakeCtx();
          drawAstronaut(f.ctx, 100, 100, 3, suit, { facing, walkPhase: 1.3, walkBlend, time: 2, waving, battery: suit === PLAYER_SUIT ? 0.2 : null, lift: 0 });
          expect(f.calls()).toBeGreaterThan(20);
        }
      }
    }
  });

  it('wall runs and doors paint on every map without errors', () => {
    for (const m of maps().slice(0, 20)) {
      for (const r of wallRuns(m.geometry, m.logical)) paintRun(fakeCtx().ctx, r, 40);
      for (const d of m.geometry.doors) for (const o of [0, 0.5, 1]) drawDoor(fakeCtx().ctx, doorGeom(d, m.geometry, 40), o, o === 0, 40, 1);
    }
  });
});

describe('world scale (docs/world-scale.md)', () => {
  it('astronaut is about 1.55 m tall and narrow enough for a 2 m doorway with room to spare', () => {
    expect(ASTRONAUT_HEIGHT).toBe(25);
    expect(CHAR_H).toBe(25);
    expect(ASTRONAUT_HEIGHT / 16).toBeCloseTo(1.55, 1);
    expect((ASTRONAUT_HALF_W * 2) / 16).toBeLessThan(0.85); // arms included
    expect(WALL_H / 16).toBeCloseTo(2.4, 1); // walls are taller than the crew
    expect(WALL_H).toBeGreaterThan(ASTRONAUT_HEIGHT);
  });

  it('every prop draws within its footprint (no stretched or overflowing furniture)', () => {
    // Every footprint each kind can actually get (recipes and the prototype), plus a 1x1 for extras.
    const shapes = new Map<string, Set<string>>();
    const add = (k: string, w: number, h: number) => { if (!shapes.has(k)) shapes.set(k, new Set()); shapes.get(k)!.add(`${w}x${h}`); };
    for (const list of Object.values(RECIPES)) for (const pl of list) for (const pc of [...pl.seq, ...(pl.alt ?? []).flat()]) add(pc.kind, pc.w, pc.h);
    for (const p of makePrototypeMap().geometry.props) add(p.kind, p.rect.w, p.rect.h);
    for (const [kind, set] of shapes) {
      for (const rect of [...set].map((k) => { const [w, h] = k.split('x').map(Number); return { x: 2, y: 3, w: w!, h: h! }; })) {
        const xs: number[] = [];
        const state: Record<string, unknown> = {};
        const rec = (...a: unknown[]) => { if (typeof a[0] === 'number') xs.push(a[0] as number); };
        const ctx = new Proxy(state, {
          get(t, prop: string) {
            if (prop in t) return t[prop];
            if (prop.startsWith('create')) return () => ({ addColorStop() {} });
            if (prop === 'fillRect' || prop === 'roundRect' || prop === 'strokeRect') return rec;
            return () => {};
          },
          set(t, prop: string, v) { t[prop] = v; return true; },
        }) as unknown as CanvasRenderingContext2D;
        const s = 48;
        drawPropStatic(ctx, kind, frameOf({ id: 0, room: 0, rect, kind }, s), ROOM_THEMES.medbay!, 1);
        for (const x of xs) {
          expect(x, `${kind} ${rect.w}x${rect.h}`).toBeGreaterThanOrEqual(rect.x * s - s * 0.35);
          expect(x, `${kind} ${rect.w}x${rect.h}`).toBeLessThanOrEqual((rect.x + rect.w) * s + s * 0.1);
        }
      }
    }
  });
});

describe('composition', () => {
  it('beds backed against a wall get a vitals unit above them; the pod room gets its hatch', () => {
    const m = makePrototypeMap();
    const plan = fixturePlan(m.geometry, m.logical);
    const W = m.geometry.width;
    for (const p of m.geometry.props.filter((pp) => pp.kind === 'medBed')) {
      expect(plan.get((p.rect.y - 1) * W + p.rect.x)?.kind).toBe('vitals');
    }
    expect([...plan.values()].some((f) => f.kind === 'hatch')).toBe(true);
    expect([...plan.values()].some((f) => f.kind === 'equipment')).toBe(true); // over the diagnostic pod
  });

  it('fixtures are only planned on real back-wall cells (81 maps)', () => {
    for (const m of maps()) {
      for (const [i, f] of fixturePlan(m.geometry, m.logical)) {
        expect(m.geometry.cells[i], `${m.seedCode} ${f.kind}`).toBe(WALL);
        expect(open(m.geometry.cells[i + m.geometry.width]!)).toBe(true); // open floor in front of it
      }
    }
  });
});
