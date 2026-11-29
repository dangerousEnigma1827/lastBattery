import { describe, expect, it } from 'vitest';
import { BOT_STRATEGIES, runBot } from './bots';
import { adjacency } from './graph';
import { branchGroups, computeMetrics, edgeDisjointPaths } from './metrics';
import { replay } from './rules';
import { Rng } from './rng';
import { explore, solve } from './solver';
import { fixture, randomMap } from './testing/helpers';

describe('bots (diagnostic)', () => {
  it('always play legally, always escape when possible, and never beat the DP (500 maps)', () => {
    const rng = new Rng(11n);
    for (let t = 0; t < 500; t++) {
      const m = randomMap(rng, { maxRooms: 10, maxAstronauts: 9, maxExtra: 10 });
      const opt = solve(m).rescued;
      for (const s of BOT_STRATEGIES) {
        const bot = runBot(m, s);
        const { state } = replay(m, bot.actions); // throws if any action is illegal
        expect(state).toEqual(bot.finalState);
        expect(state.escaped).toBe(true);
        expect(bot.rescued).toBeLessThanOrEqual(opt);
      }
    }
  });

  it('nearest-first can be beaten by planning', () => {
    // Start 0. One astronaut next door in a dead end (1); a cluster of 3 in room 3 on the way to the pod 4.
    // Battery 7: optimal skips room 1 (0-2-3 +3 -4 = 3 + 3 + 1 = 7). Nearest takes room 1 first.
    const m = fixture({ rooms: 5, edges: [[0, 1], [0, 2], [2, 3], [3, 4]], pod: 4, astronauts: [1, 3, 3, 3], battery: 7 });
    expect(solve(m).rescued).toBe(3);
    expect(runBot(m, 'nearest').rescued).toBeLessThan(3);
    expect(runBot(m, 'biggestCluster').rescued).toBe(3);
  });

  it('stay put (no escape) when the map cannot be escaped at all', () => {
    const m = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 2, astronauts: [1], battery: 1 });
    expect(runBot(m, 'nearest').finalState.escaped).toBe(false);
  });
});

describe('graph metrics', () => {
  it('counts edge-disjoint paths', () => {
    const square = fixture({ rooms: 4, edges: [[0, 1], [1, 3], [0, 2], [2, 3]], pod: 3, battery: 0 });
    expect(edgeDisjointPaths(adjacency(square), 0, 3)).toBe(2);
    const line = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 2, battery: 0 });
    expect(edgeDisjointPaths(adjacency(line), 0, 2)).toBe(1);
  });

  it('assigns branch groups by the first room after the start', () => {
    const m = fixture({ rooms: 5, edges: [[0, 1], [1, 2], [0, 3], [3, 4]], pod: 4, battery: 0 });
    expect([...branchGroups(m)]).toEqual([-1, 1, 1, 3, 3]);
  });
});

describe('computeMetrics', () => {
  it('reports the expected values on a hand-checked map', () => {
    // 0(start) - 1(2 astro) - 2 - 3(pod), 2 - 4(1 astro, dead end), 0 - 5(1 astro, dead end)
    const m = fixture({
      rooms: 6, edges: [[0, 1], [1, 2], [2, 3], [2, 4], [0, 5]], pod: 3,
      astronauts: [1, 1, 4, 5], battery: 6,
    });
    const x = computeMetrics(explore(m));
    expect(x.podDistance).toBe(3);
    expect(x.minBatteryForAll).toBe(3 + 2 + 2 + 4); // detours to 4 and 5 cost 2 each, plus 4 rescues
    expect(x.optimalRescued).toBe(2); // 3 slack: both in room 1 cost 2; a detour + 1 rescue costs 3
    expect(x.slack).toBe(3);
    expect(x.rescueRatio).toBe(0.5);
    expect(x.cycleRank).toBe(0);
    expect(x.deadEnds).toBe(3); // rooms 3, 4 and 5
    expect(x.disjointPathsToPod).toBe(1);
    expect(x.occupiedRooms).toBe(3);
    expect(x.emptyEligibleRooms).toBe(2); // rooms 0 and 2 (pod excluded)
    expect(x.maxRoomCount).toBe(2);
    expect(x.multiAstronautRooms).toBe(1);
    expect(x.branchGroupsCovered).toBe(2); // via room 1 and via room 5
    expect(x.opportunityRooms).toBe(3); // each occupied room is affordable on its own
    expect(x.optimalRoomSets).toBe(1); // only {room 1} gives 2 rescues
    expect(x.nearOptimalRoomSets).toBeGreaterThanOrEqual(3);
    expect(x.nearMiss).toBe(false); // a 3rd rescue needs battery 8, not 7
    expect(x.choiceTension).toBe(false);
  });

  it('detects choice tension: two rooms each optimal, never together', () => {
    // Two dead ends off the start, 2 astronauts each; battery allows exactly one detour.
    const m = fixture({ rooms: 4, edges: [[0, 1], [0, 2], [0, 3]], pod: 3, astronauts: [1, 1, 2, 2], battery: 5 });
    const x = computeMetrics(explore(m));
    expect(x.optimalRescued).toBe(2);
    expect(x.optimalRoomSets).toBe(2);
    expect(x.choiceTension).toBe(true);
  });

  it('is well-defined on many random maps', () => {
    const rng = new Rng(12n);
    for (let t = 0; t < 200; t++) {
      const m = randomMap(rng, { maxRooms: 10, maxAstronauts: 8, maxExtra: 8 });
      const x = computeMetrics(explore(m));
      expect(x.optimalRescued).toBeLessThanOrEqual(x.astronauts);
      expect(x.slack).toBeGreaterThanOrEqual(0);
      expect(x.minBatteryForAll).toBeGreaterThanOrEqual(x.podDistance + x.astronauts);
      expect(x.opportunityRooms).toBeLessThanOrEqual(x.occupiedRooms + (m.astronauts.some((a) => a.room === m.pod) ? 1 : 0));
      expect(x.botGapMean).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(x.marginalCost)).toBe(true);
    }
  });
});
