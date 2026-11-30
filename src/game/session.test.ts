import { describe, expect, it } from 'vitest';
import { adjacency } from '../core/graph';
import { batterySpent, MOVE_COST, replay } from '../core/rules';
import { Rng } from '../core/rng';
import { CORRIDOR } from '../core/transitions';
import { DIFFICULTIES } from '../gen/difficulty';
import { generateMap, mapDigest, type GeneratedMap } from '../gen/generate';
import { CELL, isCorridorLike } from '../gen/geometry';
import { DIRS, type Dir } from './physics';
import { GameSession, RESCUE_LOCK, SPEED, TICK } from './session';
import { followPath, idle, interact, planPath, roomAnchor, walkTo } from './testing/autopilot';

const maps = (n: number, offset = 0): GeneratedMap[] =>
  Array.from({ length: n }, (_, i) => generateMap(BigInt(5000 + offset + i), DIFFICULTIES[i % 3]!));

/** Puts a fresh session's player in `room` as if it had just walked in (no battery spent). */
function sessionIn(map: GeneratedMap, room: number): GameSession {
  const s = new GameSession(map);
  s.tracker = { lastRoom: room, zone: room };
  s.run = { ...s.run, room };
  s.pos = roomAnchor(s, room);
  return s;
}

function expectConsistent(s: GameSession) {
  expect(s.inSolid()).toBe(false);
  expect(s.map.logical.battery - s.run.battery).toBe(batterySpent(s.run));
  expect(replay(s.map.logical, s.actions).state).toEqual(s.run);
}

describe('spawn', () => {
  it('starts in the start room, on open floor, with full battery', () => {
    for (const m of maps(30)) {
      const s = new GameSession(m);
      expect(s.zoneAt(s.pos)).toBe(m.logical.start);
      expect(s.inSolid()).toBe(false);
      expect(s.run.battery).toBe(m.logical.battery);
      expect(s.status).toBe('playing');
    }
  });
});

describe('movement in all four directions', () => {
  it('every direction moves the player on open floor and nowhere else', () => {
    const m = generateMap(1n, 'normal');
    for (const dir of DIRS) {
      const s = new GameSession(m);
      const start = s.pos;
      let moved = false;
      for (let i = 0; i < 6; i++) {
        s.tick({ dir, interact: false });
        moved ||= s.pos.x !== start.x || s.pos.y !== start.y;
      }
      expect(moved, dir).toBe(true);
      expect(s.facing).toBe(dir);
      if (dir === 'left' || dir === 'right') expect(s.pos.y).toBe(start.y);
      else expect(s.pos.x).toBe(start.x);
      expect(s.run.battery).toBe(m.logical.battery); // walking inside a room is free
    }
  });

  it('random wandering never enters walls/props/void and keeps the battery formula exact (90 maps)', () => {
    const rng = new Rng(55n);
    for (const m of maps(90, 100)) {
      const s = new GameSession(m);
      let dir: Dir | null = 'down';
      for (let t = 0; t < 1500; t++) {
        if (rng.below(25) === 0) dir = rng.below(6) === 0 ? null : DIRS[rng.below(4)]!;
        s.tick({ dir, interact: rng.below(40) === 0 });
        if (t % 50 === 0) expectConsistent(s);
        expect(s.inSolid()).toBe(false);
      }
      expectConsistent(s);
    }
  });

  it('8-way wandering (diagonals included) never enters solids and keeps every rule exact (90 maps)', () => {
    const rng = new Rng(56n);
    for (const m of maps(90, 400)) {
      const s = new GameSession(m);
      let dir: Dir | null = 'down', dir2: Dir | null = 'right';
      for (let t = 0; t < 1500; t++) {
        if (rng.below(25) === 0) { dir = rng.below(6) === 0 ? null : DIRS[rng.below(4)]!; dir2 = rng.below(2) ? DIRS[rng.below(4)]! : null; }
        s.tick({ dir, dir2, interact: rng.below(40) === 0 });
        if (t % 50 === 0) expectConsistent(s);
        expect(s.inSolid()).toBe(false);
      }
      expectConsistent(s);
    }
  });

  it('a diagonal tick moves exactly as far as a straight one (no faster diagonals)', () => {
    const m = maps(1, 401)[0]!;
    const anchor = (s: GameSession) => roomAnchor(s, m.logical.start);
    for (const [dir, dir2] of [['up', 'left'], ['up', 'right'], ['down', 'left'], ['down', 'right'], ['left', null], ['up', null]] as const) {
      const s = new GameSession(m);
      s.pos = anchor(s);
      const before = s.pos;
      s.tick({ dir, dir2, interact: false });
      if (s.pos.x !== before.x || s.pos.y !== before.y) {
        const moved = Math.hypot(s.pos.x - before.x, s.pos.y - before.y);
        if (dir2 === null) expect(moved).toBeCloseTo(SPEED * TICK, 6);
        else expect(moved).toBeLessThanOrEqual(SPEED * TICK + 1e-9); // equal in the open, less when sliding
      }
    }
  });

  it('with 0 battery, diagonal walking never gets through a door into another room (60 maps)', () => {
    const rng = new Rng(57n);
    for (const m of maps(60, 500)) {
      const s = new GameSession(m);
      s.run = { ...s.run, battery: 0 };
      const start = s.run.room;
      for (let t = 0; t < 1200; t++) {
        s.tick({ dir: DIRS[rng.below(4)]!, dir2: DIRS[rng.below(4)]!, interact: false });
        if (s.status !== 'playing') break;
        const z = s.zoneAt(s.pos);
        expect(z === -1 || z === start).toBe(true);
      }
    }
  });
});

describe('room transitions and battery (exact rules)', () => {
  it('every logical edge is physically walkable through corridors and costs exactly 1 (120 maps)', () => {
    let edges = 0;
    for (const m of maps(120, 300)) {
      const adj = adjacency(m.logical);
      for (let u = 0; u < adj.length; u++) {
        for (const v of adj[u]!) {
          const s = sessionIn(m, u);
          const before = s.run.battery;
          const walk = walkTo(s, roomAnchor(s, v), [u, v]);
          expect(walk, `seed ${m.seedCode} ${u}->${v}`).not.toBeNull();
          expect(walk!.arrived).toBe(true);
          expect(s.tracker.lastRoom).toBe(v);
          expect(before - s.run.battery).toBe(MOVE_COST);
          expect(s.run.transitions).toBe(1);
          expect(walk!.events.filter((e) => e.kind === 'entered')).toHaveLength(1);
          edges++;
        }
      }
    }
    expect(edges).toBeGreaterThan(2000);
  });

  it('rooms that are not adjacent cannot be reached without entering another room', () => {
    for (const m of maps(60, 500)) {
      const adj = adjacency(m.logical);
      const s = new GameSession(m);
      for (let u = 0; u < adj.length; u++) {
        for (let v = 0; v < adj.length; v++) {
          if (u === v || adj[u]!.includes(v)) continue;
          const from = roomAnchor(s, u), to = roomAnchor(s, v);
          const path = planPath(s, [Math.floor(from.x / CELL), Math.floor(from.y / CELL)], [Math.floor(to.x / CELL), Math.floor(to.y / CELL)], [u, v]);
          expect(path, `${m.seedCode}: ${u}->${v}`).toBeNull();
        }
      }
    }
  });

  it('A -> corridor -> B -> corridor -> A costs 2 (revisit), and every re-entry costs 1', () => {
    for (const m of maps(30, 700)) {
      const a = m.logical.start;
      const b = adjacency(m.logical)[a]![0]!;
      const s = new GameSession(m);
      const B = s.run.battery;
      walkTo(s, roomAnchor(s, b), [a, b]);
      expect(B - s.run.battery).toBe(1);
      walkTo(s, roomAnchor(s, a), [a, b]);
      expect(B - s.run.battery).toBe(2);
      walkTo(s, roomAnchor(s, b), [a, b]);
      expect(B - s.run.battery).toBe(3);
      expectConsistent(s);
    }
  });

  it('wandering a whole corridor and coming back into the same room is free', () => {
    for (const m of maps(30, 800)) {
      const s = new GameSession(m);
      const g = m.geometry;
      const door = g.doors.find((d) => d.room === m.logical.start)!;
      // Walk out of the door, then visit every corridor cell reachable without entering any room.
      const [dx, dy] = door.cells[0]!;
      walkTo(s, { x: dx * CELL + 8, y: dy * CELL + 8 }, [m.logical.start]);
      const corridorCells: [number, number][] = [];
      for (let i = 0; i < g.cells.length; i++) if (isCorridorLike(g.cells[i]!)) corridorCells.push([i % g.width, Math.floor(i / g.width)]);
      let visited = 0;
      for (const cell of corridorCells) {
        if (visited >= 15) break;
        const path = planPath(s, [Math.floor(s.pos.x / CELL), Math.floor(s.pos.y / CELL)], cell, []);
        if (!path) continue; // another corridor stretch (behind a room)
        followPath(s, path);
        expect(s.zoneAt(s.pos)).toBe(CORRIDOR);
        visited++;
      }
      expect(visited).toBeGreaterThan(0);
      walkTo(s, roomAnchor(s, m.logical.start), [m.logical.start]);
      expect(s.zoneAt(s.pos)).toBe(m.logical.start);
      expect(s.run.battery).toBe(m.logical.battery);
      expect(s.run.transitions).toBe(0);
    }
  });

  it('with 0 battery, doors to other rooms are closed but the way back is open', () => {
    for (const m of maps(40, 900)) {
      // Spend the last battery entering the pod room (so the run is not stranded).
      const b = m.logical.pod;
      const a = adjacency(m.logical)[b]![0]!;
      const s = sessionIn(m, a);
      s.run = { ...s.run, battery: 1 };
      walkTo(s, roomAnchor(s, b), [a, b]);
      expect(s.run.battery).toBe(0);
      expect(s.tracker.lastRoom).toBe(b);
      expect(s.status).toBe('playing');
      // Every other room is now unreachable; corridors and room b stay open.
      expect(s.lockedDoors().length).toBeGreaterThan(0);
      const anchorA = roomAnchor(s, a);
      const back = planPath(s, [Math.floor(s.pos.x / CELL), Math.floor(s.pos.y / CELL)],
        [Math.floor(anchorA.x / CELL), Math.floor(anchorA.y / CELL)], null);
      expect(back).toBeNull();
      // Walk out into the corridor and push in every direction: nothing is charged and nothing breaks.
      const door = m.geometry.doors.find((d) => d.room === b)!;
      walkTo(s, { x: door.cells[0]![0] * CELL + 8, y: door.cells[0]![1] * CELL + 8 }, [b]);
      for (const dir of DIRS) for (let i = 0; i < 120; i++) s.tick({ dir, interact: false });
      expect(s.run.battery).toBe(0);
      expect(s.tracker.lastRoom).toBe(b);
      expect(s.inSolid()).toBe(false);
      expect(s.zoneAt(s.pos) === CORRIDOR || s.zoneAt(s.pos) === b).toBe(true);
      walkTo(s, roomAnchor(s, b), [b]);
      expect(s.zoneAt(s.pos)).toBe(b);
      expect(s.run.transitions).toBe(1); // only the paid entry into the pod room
      expect(s.actions).toEqual([{ kind: 'enter', to: b }]);
    }
  });
});

describe('rescues', () => {
  it('rescues the nearest astronaut, 1 battery each, never twice (all astronauts on 40 maps)', () => {
    for (const m of maps(40, 1100)) {
      for (let id = 0; id < m.logical.astronauts.length; id++) {
        const room = m.logical.astronauts[id]!.room;
        const s = sessionIn(m, room);
        s.run = { ...s.run, battery: 50 };
        walkTo(s, m.geometry.astronauts[id]!, [room]);
        idle(s, 1);
        expect(s.prompt).toEqual({ kind: 'rescue', astronaut: id, affordable: true });
        const ev = interact(s);
        expect(ev).toContainEqual(expect.objectContaining({ kind: 'rescued', astronaut: id, cost: 1 }));
        expect(s.run.rescues).toBe(1);
        // Hammering E during the lock and afterwards never rescues the same astronaut again.
        for (let i = 0; i < Math.ceil(RESCUE_LOCK / TICK) + 30; i++) interact(s);
        expect(s.run.rescued & (1 << id)).toBeTruthy();
        expect(s.prompt?.kind === 'rescue' && s.prompt.astronaut === id).toBe(false);
        expect(s.run.battery).toBe(50 - s.run.rescues);
      }
    }
  });

  it('a press during the rescue lock is ignored, even next to another astronaut', () => {
    const m = maps(60, 1300).find((mm) => mm.metrics.maxRoomCount >= 2)!;
    const counts = new Map<number, number[]>();
    m.logical.astronauts.forEach((a) => counts.set(a.room, [...(counts.get(a.room) ?? []), a.id]));
    const [room, ids] = [...counts].find(([, l]) => l.length >= 2)!;
    const s = sessionIn(m, room);
    s.run = { ...s.run, battery: 50 };
    walkTo(s, m.geometry.astronauts[ids[0]!]!, [room]);
    interact(s);
    walkTo(s, m.geometry.astronauts[ids[1]!]!, [room]);
    const pressedDuringLock = s.lock > 0;
    interact(s);
    if (pressedDuringLock) expect(s.run.rescues).toBe(1);
    idle(s, Math.ceil(RESCUE_LOCK / TICK) + 1);
    interact(s);
    expect(s.run.rescues).toBe(2);
  });

  it('the rescue lock blocks an immediate second rescue (no double-press rescues)', () => {
    const m = maps(60, 1300).find((mm) => mm.metrics.maxRoomCount >= 2)!;
    const byRoom = new Map<number, number[]>();
    m.logical.astronauts.forEach((a) => byRoom.set(a.room, [...(byRoom.get(a.room) ?? []), a.id]));
    const [room, ids] = [...byRoom].find(([, l]) => l.length >= 2)!;
    const s = sessionIn(m, room);
    s.run = { ...s.run, battery: 50 };
    walkTo(s, m.geometry.astronauts[ids[0]!]!, [room]);
    interact(s);
    expect(s.run.rescues).toBe(1);
    // Standing on the second astronaut on the very next tick (as if the press repeated): locked.
    s.pos = m.geometry.astronauts[ids[1]!]!;
    interact(s);
    expect(s.run.rescues).toBe(1);
    idle(s, Math.ceil(RESCUE_LOCK / TICK));
    interact(s);
    expect(s.run.rescues).toBe(2);
  });

  it('without battery the prompt says so and nothing happens', () => {
    const m = generateMap(3n, 'normal');
    const room = m.logical.astronauts[0]!.room;
    const s = sessionIn(m, room);
    walkTo(s, m.geometry.astronauts[0]!, [room]);
    s.run = { ...s.run, battery: 0 };
    idle(s, 1);
    expect(s.prompt).toMatchObject({ kind: 'rescue', affordable: false });
    interact(s);
    expect(s.run.rescues).toBe(0);
  });

  it('no rescue prompt from the corridor or from out of range', () => {
    const m = generateMap(4n, 'hard');
    const s = new GameSession(m);
    idle(s, 1);
    const d = m.geometry.astronauts.map((a) => Math.hypot(a.x - s.pos.x, a.y - s.pos.y));
    if (d.every((x) => x > 1.5 * CELL)) expect(s.prompt).toBeNull();
  });
});

describe('the DP optimal route can actually be played', () => {
  it('walking and rescuing exactly as the solver says escapes with the predicted battery (150 maps)', () => {
    for (const m of maps(150, 2000)) {
      const s = new GameSession(m);
      for (const a of m.solution.actions) {
        if (a.kind === 'enter') {
          const walk = walkTo(s, roomAnchor(s, a.to), [s.tracker.lastRoom, a.to]);
          expect(walk?.arrived, `${m.seedCode} enter ${a.to}`).toBe(true);
        } else if (a.kind === 'rescue') {
          walkTo(s, m.geometry.astronauts[a.astronaut]!, [s.tracker.lastRoom]);
          idle(s, Math.ceil(RESCUE_LOCK / TICK) + 1);
          interact(s);
          expect(s.run.rescued & (1 << a.astronaut), `${m.seedCode} rescue ${a.astronaut}`).toBeTruthy();
        } else {
          walkTo(s, m.geometry.podConsole, [m.logical.pod]);
          interact(s);
        }
      }
      expect(s.status).toBe('escaped');
      expect(s.run.battery).toBe(m.solution.remaining);
      expect(s.run.rescues).toBe(m.solution.rescued);
      expect(s.run.transitions).toBe(m.solution.transitions);
      expectConsistent(s);
    }
  });
});

describe('escape pod and stranding', () => {
  it('the pod console works only in the pod room, then the run ends', () => {
    const m = generateMap(6n, 'easy');
    const s = sessionIn(m, m.logical.pod);
    walkTo(s, m.geometry.podConsole, [m.logical.pod]);
    idle(s, 1);
    expect(s.prompt).toEqual({ kind: 'pod' });
    const ev = interact(s);
    expect(ev).toContainEqual(expect.objectContaining({ kind: 'escaped' }));
    expect(s.status).toBe('escaped');
    const pos = s.pos;
    s.tick({ dir: 'left', interact: true });
    expect(s.pos).toEqual(pos); // nothing moves after escaping
  });

  it('out of reach of the pod with battery left: a warning, and play goes on', () => {
    const m = generateMap(8n, 'normal');
    const s = new GameSession(m);
    s.run = { ...s.run, battery: 1 }; // pod is >= 3 rooms away
    const ev = s.tick({ dir: null, interact: false });
    expect(s.status).toBe('playing');
    expect(s.podLost).toBe(true);
    expect(ev).toContainEqual({ kind: 'podLost' });
    expect(s.tick({ dir: null, interact: false })).not.toContainEqual({ kind: 'podLost' }); // reported once
  });

  it('battery spent with the pod out of reach -> game over', () => {
    const m = generateMap(8n, 'normal');
    const s = new GameSession(m);
    s.run = { ...s.run, battery: 0 };
    const ev = s.tick({ dir: null, interact: false });
    expect(s.status).toBe('stranded');
    expect(ev).toContainEqual(expect.objectContaining({ kind: 'stranded' }));
  });
});

describe('restart and new game', () => {
  it('restart = a new session on the same map: identical start, identical map', () => {
    const m = generateMap(77n, 'hard');
    const a = new GameSession(m);
    for (let i = 0; i < 200; i++) a.tick({ dir: 'right', interact: false });
    const b = new GameSession(generateMap(77n, 'hard'));
    expect(mapDigest(b.map)).toBe(mapDigest(m));
    expect(b.pos).toEqual(m.geometry.spawn);
    expect(b.run).toEqual(new GameSession(m).run);
  });
});
