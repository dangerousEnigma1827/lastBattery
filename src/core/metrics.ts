// Map-quality and difficulty metrics (plan §7.1), computed from the room graph and the
// unrestricted DP table. Generation uses them to accept or reject maps.

import { BOT_STRATEGIES, runBot, type BotStrategy } from './bots';
import { adjacency } from './graph';
import { astronautCounts } from './map';
import { bestWithin, INF, minBatteryForAll, podDistance, popcount, type Exploration } from './solver';
import type { LogicalMap, RoomId } from './types';

export interface MapMetrics {
  /** M1 transitions from start to pod. */
  readonly podDistance: number;
  readonly battery: number;
  readonly minBatteryForAll: number;
  /** M2 battery beyond the bare escape, absolute and as a share of (minBatteryForAll - podDistance). */
  readonly slack: number;
  readonly slackRatio: number;
  /** M3 */
  readonly astronauts: number;
  readonly optimalRescued: number;
  readonly rescueRatio: number;
  /** M4 battery missing per astronaut left behind by the optimum (0 when all can be saved). */
  readonly marginalCost: number;
  /** M5 one more battery would save one more astronaut. */
  readonly nearMiss: boolean;
  /** M6 occupied rooms that appear in some plan that still reaches the pod. */
  readonly opportunityRooms: number;
  /** M7 distinct occupied-room sets achieving the optimum, and achieving at least optimum - 1. */
  readonly optimalRoomSets: number;
  readonly nearOptimalRoomSets: number;
  /** M8 two rooms each in some optimal plan but never together in one. */
  readonly choiceTension: boolean;
  /** M9 */
  readonly cycleRank: number;
  readonly disjointPathsToPod: number;
  readonly deadEnds: number;
  /** M10 eligible = every room except the pod. */
  readonly occupiedRooms: number;
  readonly emptyEligibleRooms: number;
  readonly maxRoomCount: number;
  readonly maxRoomShare: number;
  readonly multiAstronautRooms: number;
  readonly branchGroupsCovered: number;
  /** M11 diagnostic only. */
  readonly botRescued: Readonly<Record<BotStrategy, number>>;
  readonly botGapMean: number;
}

export function computeMetrics(exp: Exploration): MapMetrics {
  const map = exp.map;
  const B = map.battery;
  const K = exp.K;
  const V = exp.V;
  const d = podDistance(exp);
  const cAll = minBatteryForAll(exp);
  if (d === INF || d > B) throw new Error('metrics need a map whose pod is reachable within its battery');
  const best = bestWithin(exp, B)!;
  const k = best.rescued;

  // Room set (bitmask over rooms) for every astronaut mask.
  const roomBit = map.astronauts.map((a) => 1 << a.room);
  const roomSetOf = (mask: number) => {
    let s = 0;
    for (let i = 0; i < K; i++) if (mask & (1 << i)) s |= roomBit[i]!;
    return s;
  };

  const optimal = new Set<number>();
  const nearOptimal = new Set<number>();
  let opportunity = 0;
  for (let mask = 0; mask < 1 << K; mask++) {
    const dm = exp.dist[mask * V + map.pod]!;
    if (dm === INF || dm > B) continue;
    const rs = roomSetOf(mask);
    opportunity |= rs;
    const c = popcount(mask);
    if (c === k) optimal.add(rs);
    if (c >= k - 1) nearOptimal.add(rs);
  }

  return {
    podDistance: d,
    battery: B,
    minBatteryForAll: cAll,
    slack: B - d,
    slackRatio: cAll === d ? 1 : (B - d) / (cAll - d),
    astronauts: K,
    optimalRescued: k,
    rescueRatio: K === 0 ? 1 : k / K,
    marginalCost: K > k ? (cAll - B) / (K - k) : 0,
    nearMiss: B < cAll && (bestWithin(exp, B + 1)?.rescued ?? k) > k,
    opportunityRooms: popcount(opportunity),
    optimalRoomSets: optimal.size,
    nearOptimalRoomSets: nearOptimal.size,
    choiceTension: hasChoiceTension([...optimal]),
    ...graphMetrics(map),
    ...distributionMetrics(map),
    ...botMetrics(map, k),
  };
}

function hasChoiceTension(sets: readonly number[]): boolean {
  let union = 0;
  for (const s of sets) union |= s;
  const rooms: number[] = [];
  for (let r = 0; r < 31; r++) if (union & (1 << r)) rooms.push(r);
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const pair = (1 << rooms[i]!) | (1 << rooms[j]!);
      if (!sets.some((s) => (s & pair) === pair)) return true;
    }
  }
  return false;
}

function graphMetrics(map: LogicalMap) {
  const adj = adjacency(map);
  const edgeCount = adj.reduce((n, l) => n + l.length, 0) / 2;
  return {
    cycleRank: edgeCount - map.rooms.length + 1,
    disjointPathsToPod: edgeDisjointPaths(adj, map.start, map.pod),
    deadEnds: adj.filter((l) => l.length === 1).length,
  };
}

/** Max number of edge-disjoint paths (unit-capacity max-flow on an undirected graph). */
export function edgeDisjointPaths(adj: readonly (readonly RoomId[])[], s: RoomId, t: RoomId): number {
  const n = adj.length;
  const cap = Array.from({ length: n }, () => new Int8Array(n));
  for (let u = 0; u < n; u++) for (const v of adj[u]!) cap[u]![v] = 1;
  let flow = 0;
  for (;;) {
    const prev = new Int32Array(n).fill(-1);
    prev[s] = s;
    const queue = [s];
    for (let h = 0; h < queue.length && prev[t] === -1; h++) {
      const u = queue[h]!;
      for (let v = 0; v < n; v++) {
        if (prev[v] === -1 && cap[u]![v]! > 0) {
          prev[v] = u;
          queue.push(v);
        }
      }
    }
    if (prev[t] === -1) return flow;
    for (let v = t; v !== s; v = prev[v]!) {
      const u = prev[v]!;
      cap[u]![v]!--;
      cap[v]![u]!++;
    }
    flow++;
  }
}

/** Branch group of each room: the start's neighbour on its BFS-tree path (lowest ids first). -1 for start. */
export function branchGroups(map: LogicalMap): Int32Array {
  const adj = adjacency(map);
  const group = new Int32Array(map.rooms.length).fill(-2);
  group[map.start] = -1;
  const queue = [map.start];
  for (let h = 0; h < queue.length; h++) {
    const u = queue[h]!;
    for (const v of adj[u]!) {
      if (group[v] !== -2) continue;
      group[v] = u === map.start ? v : group[u]!;
      queue.push(v);
    }
  }
  return group;
}

function distributionMetrics(map: LogicalMap) {
  const counts = astronautCounts(map);
  const K = map.astronauts.length;
  const groups = branchGroups(map);
  const covered = new Set<number>();
  let occupied = 0;
  let empty = 0;
  let multi = 0;
  let max = 0;
  counts.forEach((c, r) => {
    if (r === map.pod) return;
    if (c === 0) empty++;
    else {
      occupied++;
      if (c >= 2) multi++;
      if (r !== map.start) covered.add(groups[r]!);
    }
    max = Math.max(max, c);
  });
  return {
    occupiedRooms: occupied,
    emptyEligibleRooms: empty,
    maxRoomCount: max,
    maxRoomShare: K === 0 ? 0 : max / K,
    multiAstronautRooms: multi,
    branchGroupsCovered: covered.size,
  };
}

function botMetrics(map: LogicalMap, optimal: number) {
  const botRescued = {} as Record<BotStrategy, number>;
  let gap = 0;
  for (const s of BOT_STRATEGIES) {
    botRescued[s] = runBot(map, s).rescued;
    gap += optimal - botRescued[s];
  }
  return { botRescued, botGapMean: gap / BOT_STRATEGIES.length };
}
