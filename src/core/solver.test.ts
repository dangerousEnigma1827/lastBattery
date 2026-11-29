import { describe, expect, it } from 'vitest';
import { replay, type Action } from './rules';
import { Rng } from './rng';
import {
  bestWithin, canonicalMask, explore, INF, minBatteryForAll, podDistance, reconstruct, rescueCurve, solve,
} from './solver';
import { bruteForceBest, fixture, randomMap, sequenceSearchBest } from './testing/helpers';

describe('solver fixtures', () => {
  it('battery exactly equal to the pod distance rescues nobody', () => {
    const m = fixture({ rooms: 4, edges: [[0, 1], [1, 2], [2, 3]], pod: 3, astronauts: [1, 2], battery: 3 });
    const s = solve(m);
    expect(s).toMatchObject({ rescued: 0, spent: 3, remaining: 0, transitions: 3 });
    expect(s.roomsVisited).toEqual([0, 1, 2, 3]);
  });

  it('battery 1 next to the pod: enter and launch with 0 left', () => {
    const m = fixture({ rooms: 2, edges: [[0, 1]], pod: 1, astronauts: [0], battery: 1 });
    expect(solve(m)).toMatchObject({ rescued: 0, spent: 1, remaining: 0 });
  });

  it('three astronauts in one room with battery for only two of them', () => {
    // 0 - 1(three astronauts) - 2(pod): path costs 2, battery 4 => 2 rescues.
    const m = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 2, astronauts: [1, 1, 1], battery: 4 });
    const s = solve(m);
    expect(s).toMatchObject({ rescued: 2, spent: 4, remaining: 0 });
    expect(s.rescuedIds).toEqual([0, 1]); // canonical: lowest ids in the room
  });

  it('uses a revisit: dead end with astronauts, then back through the start', () => {
    // pod 2 and dead end 1 both hang off start 0. 0->1, rescue 2, 1->0, 0->2 = 5.
    const m = fixture({ rooms: 3, edges: [[0, 1], [0, 2]], pod: 2, astronauts: [1, 1], battery: 5 });
    const s = solve(m);
    expect(s).toMatchObject({ rescued: 2, spent: 5, remaining: 0, transitions: 3 });
    expect(s.roomsVisited).toEqual([0, 1, 0, 2]);
  });

  it('prefers a loop that is cheaper than backtracking', () => {
    // 0-1-2-3(pod) plus 1-4-3 loop; astronaut in 4. Via loop: 0-1-4-3 = 3 moves + 1 = 4.
    const m = fixture({ rooms: 5, edges: [[0, 1], [1, 2], [2, 3], [1, 4], [4, 3]], pod: 3, astronauts: [4], battery: 4 });
    expect(solve(m)).toMatchObject({ rescued: 1, spent: 4, roomsVisited: [0, 1, 4, 3] });
  });

  it('branching corridor: three mutually adjacent rooms cost 1 to move between', () => {
    const m = fixture({ rooms: 4, edges: [[0, 1], [0, 2], [1, 2], [2, 3]], pod: 3, astronauts: [1, 2], battery: 5 });
    // 0->1 (1), rescue (1), 1->2 (1), rescue (1), 2->3 (1) = 5
    expect(solve(m)).toMatchObject({ rescued: 2, spent: 5, remaining: 0 });
  });

  it('rescues an astronaut in the start room', () => {
    const m = fixture({ rooms: 2, edges: [[0, 1]], pod: 1, astronauts: [0], battery: 2 });
    expect(solve(m)).toMatchObject({ rescued: 1, spent: 2, actions: [
      { kind: 'rescue', astronaut: 0 }, { kind: 'enter', to: 1 }, { kind: 'activatePod' },
    ] });
  });

  it('may pass through the pod room mid-route', () => {
    // 0 - 1(pod) - 2(astronauts): 0->1->2, rescue 2, 2->1 = 5
    const m = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 1, astronauts: [2, 2], battery: 5 });
    expect(solve(m)).toMatchObject({ rescued: 2, roomsVisited: [0, 1, 2, 1] });
  });

  it('tie-break: same count, keeps the most remaining battery', () => {
    // one astronaut either in room 1 (on the way) or room 3 (detour); battery allows either.
    const m = fixture({ rooms: 4, edges: [[0, 1], [1, 2], [0, 3]], pod: 2, astronauts: [1, 3], battery: 4 });
    const s = solve(m);
    expect(s).toMatchObject({ rescued: 1, spent: 3, remaining: 1, rescuedIds: [0] });
  });

  it('no astronauts at all', () => {
    const m = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 2, battery: 7 });
    expect(solve(m)).toMatchObject({ rescued: 0, spent: 2, remaining: 5 });
  });

  it('throws when the pod is unreachable within the battery', () => {
    const m = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 2, battery: 1 });
    expect(() => solve(m)).toThrow(/unreachable/);
  });

  it('rejects maps beyond the 14-astronaut cap', () => {
    const m = { ...fixture({ rooms: 2, edges: [[0, 1]], pod: 1, battery: 1 }),
      astronauts: Array.from({ length: 15 }, (_, id) => ({ id, room: 0 })) };
    expect(() => explore(m)).toThrow(/at most 14/);
  });
});

describe('Mode U (unrestricted) queries', () => {
  const m = fixture({ rooms: 4, edges: [[0, 1], [1, 2], [2, 3]], pod: 3, astronauts: [1, 1, 3, 0], battery: 4 });
  const exp = explore(m);

  it('computes pod distance and min battery to rescue everyone', () => {
    expect(podDistance(exp)).toBe(3);
    expect(minBatteryForAll(exp)).toBe(3 + 4);
  });

  it('computes the rescue curve R(b)', () => {
    expect(rescueCurve(exp, 3, 7)).toEqual([0, 1, 2, 3, 4]);
    expect(rescueCurve(exp, 0, 2)).toEqual([-1, -1, -1]); // pod not reachable
  });

  it('refuses unrestricted-only queries on a bounded table', () => {
    const bounded = explore(m, 4);
    expect(() => minBatteryForAll(bounded)).toThrow(/unrestricted/);
    expect(() => bestWithin(bounded, 5)).toThrow(/limited to 4/);
  });
});

describe('cross-check against brute force', () => {
  it('matches an exhaustive state search on 400 random small maps', () => {
    const rng = new Rng(1n);
    let checked = 0;
    for (let t = 0; t < 400; t++) {
      const m = randomMap(rng, { maxRooms: 6, maxAstronauts: 5, maxExtra: 7, slackBelow: 1 });
      const brute = bruteForceBest(m);
      const dp = bestWithin(explore(m), m.battery);
      if (!brute) { expect(dp).toBeNull(); continue; }
      expect(dp).not.toBeNull();
      expect({ rescued: dp!.rescued, remaining: dp!.remaining }).toEqual(brute);
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('matches a memo-free action-sequence search on 150 tiny maps', () => {
    const rng = new Rng(2n);
    for (let t = 0; t < 150; t++) {
      const m = randomMap(rng, { maxRooms: 4, maxAstronauts: 3, maxExtra: 3 });
      const seq = sequenceSearchBest(m);
      const dp = bestWithin(explore(m), m.battery);
      expect(dp && { rescued: dp.rescued, remaining: dp.remaining }).toEqual(seq);
    }
  });
});

describe('Mode B (bounded) equals Mode U queries', () => {
  it('for every battery between the pod distance and the rescue-everyone cost, on 500 maps', () => {
    const rng = new Rng(3n);
    for (let t = 0; t < 500; t++) {
      const m = randomMap(rng, { maxRooms: 10, maxAstronauts: 8, maxExtra: 6 });
      const full = explore(m);
      const lo = podDistance(full);
      const hi = minBatteryForAll(full);
      for (let b = lo; b <= hi; b++) {
        const bounded = explore(m, b);
        expect(bestWithin(bounded, b)).toEqual(bestWithin(full, b));
        // Every state within the limit has the exact same distance in both tables.
        let mismatches = 0;
        for (let i = 0; i < full.dist.length; i++) {
          const d = full.dist[i]!;
          if (bounded.dist[i] !== (d <= b ? d : INF)) mismatches++;
        }
        expect(mismatches).toBe(0);
      }
    }
  }, 60_000);
});

describe('route reconstruction', () => {
  it('every reconstructed optimal route replays legally to exactly the predicted battery (600 maps)', () => {
    const rng = new Rng(4n);
    for (let t = 0; t < 600; t++) {
      const m = randomMap(rng, { maxRooms: 12, maxAstronauts: 10, maxExtra: 10 });
      const exp = explore(m);
      const best = bestWithin(exp, m.battery)!;
      const actions = reconstruct(exp, best.mask, m.pod);
      const { state } = replay(m, actions);
      expect(state.escaped).toBe(true);
      expect(state.rescued).toBe(best.mask);
      expect(m.battery - state.battery).toBe(best.spent);
      expect(state.transitions + state.rescues).toBe(best.spent);
      expect(actions.at(-1)).toEqual({ kind: 'activatePod' } satisfies Action);
    }
  });

  it('is deterministic: the same map always yields the same route', () => {
    const rng = new Rng(5n);
    for (let t = 0; t < 50; t++) {
      const m = randomMap(rng, { maxRooms: 10, maxAstronauts: 8, maxExtra: 6 });
      expect(solve(m).actions).toEqual(solve(m).actions);
    }
  });

  it('does not mutate the map (works on frozen maps and leaves them unchanged)', () => {
    const m = fixture({ rooms: 4, edges: [[0, 1], [1, 2], [2, 3]], pod: 3, astronauts: [1, 2, 2], battery: 6 });
    const before = JSON.stringify(m);
    solve(m);
    expect(JSON.stringify(m)).toBe(before);
    expect(Object.isFrozen(m)).toBe(true);
  });

  it('rejects an exploration from another map', () => {
    const a = fixture({ rooms: 2, edges: [[0, 1]], pod: 1, battery: 1 });
    const b = fixture({ rooms: 2, edges: [[0, 1]], pod: 1, battery: 1 });
    expect(() => solve(a, explore(b))).toThrow(/different map/);
  });
});

describe('symmetry rule', () => {
  it('canonicalMask keeps per-room counts and uses the lowest ids', () => {
    const m = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 2, astronauts: [1, 1, 1, 0], battery: 9 });
    expect(canonicalMask(m, 0b0100)).toBe(0b0001); // astronaut 2 -> astronaut 0 (same room)
    expect(canonicalMask(m, 0b1110)).toBe(0b1011);
    expect(canonicalMask(m, 0b1111)).toBe(0b1111);
  });

  it('only canonical masks are ever reached', () => {
    const rng = new Rng(6n);
    for (let t = 0; t < 100; t++) {
      const m = randomMap(rng, { maxRooms: 6, maxAstronauts: 7, maxExtra: 10 });
      const exp = explore(m);
      for (let mask = 0; mask < 1 << exp.K; mask++) {
        const reached = exp.dist.subarray(mask * exp.V, (mask + 1) * exp.V).some((d) => d !== INF);
        if (reached) expect(canonicalMask(m, mask)).toBe(mask);
      }
    }
  });

  it('handles the full 14-astronaut cap quickly', () => {
    const astronauts = Array.from({ length: 14 }, (_, i) => i % 7);
    const edges: [number, number][] = [];
    for (let r = 1; r < 16; r++) edges.push([r - 1, r]);
    edges.push([0, 8], [3, 12]);
    const m = fixture({ rooms: 16, edges, pod: 15, astronauts, battery: 30 });
    const t0 = Date.now();
    const s = solve(m);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(s.rescued).toBeGreaterThan(0);
  });
});
