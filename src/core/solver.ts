// DP over the augmented state graph (room, rescue mask): dist[mask][room] = minimum battery spent
// to stand in `room` having rescued exactly `mask`. Every action costs 1, so BFS settles each state
// at its true minimum the first time it is reached.
//
// Mode U (unrestricted, generation): explore(map) with no limit -> exact table for every mask.
// Mode B (bounded, gameplay): bestWithin(table, B) is a query on that exact table.

import { adjacency } from './graph';
import { assertValidMap, astronautsByRoom } from './map';
import { MOVE_COST, POD_ACTIVATION_COST, RESCUE_COST, replay, type Action, type RunState } from './rules';
import type { AstronautId, LogicalMap, RoomId } from './types';

// BFS is only exact for uniform unit costs. If costs ever change, switch to 0-1 BFS / Dijkstra here.
if (MOVE_COST !== 1 || RESCUE_COST !== 1 || POD_ACTIVATION_COST !== 0) {
  throw new Error('solver.ts assumes MOVE_COST = RESCUE_COST = 1 and POD_ACTIVATION_COST = 0');
}

export const INF = 0xffff;

export interface Exploration {
  readonly map: LogicalMap;
  readonly V: number;
  readonly K: number;
  /** dist[mask * V + room]; INF = not reached (or beyond the limit). */
  readonly dist: Uint16Array;
  /** State index this state was first reached from; -1 for the start state or unreached. */
  readonly parent: Int32Array;
  /** Battery limit used for pruning (Infinity = unrestricted). */
  readonly limit: number;
  /** Number of (room, mask) states reached. */
  readonly statesReached: number;
}

/**
 * BFS over (room, mask). Rescues use a symmetry rule: astronauts in one room are interchangeable,
 * so only the lowest-id unrescued astronaut of the current room may be rescued next.
 * `limit` prunes states costing more than it; safe only because every action cost is positive.
 */
export function explore(map: LogicalMap, limit = Infinity, from?: { readonly room: RoomId; readonly mask: number }): Exploration {
  assertValidMap(map);
  const V = map.rooms.length;
  const K = map.astronauts.length;
  const adj = adjacency(map);
  const byRoom = astronautsByRoom(map);
  const size = (1 << K) * V;
  const dist = new Uint16Array(size).fill(INF);
  const parent = new Int32Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;

  // Default start: the map's start room, nobody rescued. `from` starts mid-run instead (its mask
  // must be canonical, see canonicalMask, so the symmetry rule below stays exact).
  const start = from ? from.mask * V + from.room : map.start;
  if (from && canonicalMask(map, from.mask) !== from.mask) throw new Error('explore: `from.mask` must be canonical');
  dist[start] = 0;
  queue[tail++] = start;

  while (head < tail) {
    const idx = queue[head++]!;
    const mask = Math.floor(idx / V);
    const room = idx - mask * V;
    const next = dist[idx]! + 1;
    if (next > limit) continue;
    const base = mask * V;

    for (const v of adj[room]!) {
      const j = base + v;
      if (dist[j] === INF) {
        dist[j] = next;
        parent[j] = idx;
        queue[tail++] = j;
      }
    }

    for (const a of byRoom[room]!) {
      if (mask & (1 << a)) continue;
      const j = (mask | (1 << a)) * V + room;
      if (dist[j] === INF) {
        dist[j] = next;
        parent[j] = idx;
        queue[tail++] = j;
      }
      break; // only the lowest-id unrescued astronaut in this room
    }
  }

  return { map, V, K, dist, parent, limit, statesReached: tail };
}

export function popcount(x: number): number {
  let c = 0;
  for (; x; x &= x - 1) c++;
  return c;
}

export function distAt(exp: Exploration, mask: number, room: RoomId): number {
  return exp.dist[mask * exp.V + room]!;
}

/** Minimum battery to rescue everyone and reach the pod (Mode U). */
export function minBatteryForAll(exp: Exploration): number {
  if (exp.limit !== Infinity) throw new Error('minBatteryForAll needs an unrestricted exploration');
  return distAt(exp, (1 << exp.K) - 1, exp.map.pod);
}

/** Minimum battery to reach the pod rescuing nobody. */
export function podDistance(exp: Exploration): number {
  return distAt(exp, 0, exp.map.pod);
}

export interface BestOutcome {
  readonly mask: number;
  readonly rescued: number;
  /** Battery spent to reach the pod with this mask. */
  readonly spent: number;
  readonly remaining: number;
}

/**
 * Mode B: best result with starting battery B. Tie-breaks: most rescued, then least spent
 * (= most remaining = fewest transitions at that rescue count), then lowest mask (determinism).
 * Returns null when the pod is unreachable within B.
 */
export function bestWithin(exp: Exploration, B: number): BestOutcome | null {
  if (B > exp.limit) throw new Error(`exploration limited to ${exp.limit} cannot answer for battery ${B}`);
  const { V, K, dist } = exp;
  const pod = exp.map.pod;
  let best: BestOutcome | null = null;
  for (let mask = 0; mask < 1 << K; mask++) {
    const d = dist[mask * V + pod]!;
    if (d === INF || d > B) continue;
    const c = popcount(mask);
    if (!best || c > best.rescued || (c === best.rescued && d < best.spent)) {
      best = { mask, rescued: c, spent: d, remaining: B - d };
    }
  }
  return best;
}

/** R(b) = most astronauts rescuable while still reaching the pod with battery b, for b in [from, to]. */
export function rescueCurve(exp: Exploration, from: number, to: number): number[] {
  const curve: number[] = [];
  for (let b = from; b <= to; b++) curve.push(bestWithin(exp, b)?.rescued ?? -1);
  return curve;
}

/** Actions (enter/rescue) from the start to (mask, room), plus activatePod if room is the pod. */
export function reconstruct(exp: Exploration, mask: number, room: RoomId): Action[] {
  const { V } = exp;
  let idx = mask * V + room;
  if (exp.dist[idx] === INF) throw new Error(`state (mask ${mask}, room ${room}) was never reached`);
  const reversed: Action[] = [];
  while (exp.parent[idx]! !== -1) {
    const prev = exp.parent[idx]!;
    const m = Math.floor(idx / V);
    const pm = Math.floor(prev / V);
    if (m === pm) reversed.push({ kind: 'enter', to: idx - m * V });
    else reversed.push({ kind: 'rescue', astronaut: 31 - Math.clz32(m ^ pm) });
    idx = prev;
  }
  const actions = reversed.reverse();
  if (room === exp.map.pod) actions.push({ kind: 'activatePod' });
  return actions;
}

export interface OptimalSolution {
  readonly battery: number;
  readonly rescued: number;
  readonly rescuedIds: AstronautId[];
  readonly spent: number;
  readonly remaining: number;
  readonly transitions: number;
  /** Rooms in visiting order, starting with the start room (revisits included). */
  readonly roomsVisited: RoomId[];
  readonly actions: Action[];
  readonly finalState: RunState;
  readonly statesReached: number;
}

/** Optimal route for the map's own starting battery, verified by replaying it through the rules. */
export function solve(map: LogicalMap, exp: Exploration = explore(map)): OptimalSolution {
  if (exp.map !== map) throw new Error('exploration belongs to a different map');
  const best = bestWithin(exp, map.battery);
  if (!best) throw new Error(`pod is unreachable with battery ${map.battery}`);
  const actions = reconstruct(exp, best.mask, map.pod);
  const { state } = replay(map, actions); // throws if the route breaks any rule
  const spent = map.battery - state.battery;
  if (spent !== best.spent || state.rescued !== best.mask || !state.escaped) {
    throw new Error(`route replay disagrees with DP: spent ${spent} vs ${best.spent}`);
  }
  const roomsVisited = [map.start];
  for (const a of actions) if (a.kind === 'enter') roomsVisited.push(a.to);
  const rescuedIds: AstronautId[] = [];
  for (let i = 0; i < exp.K; i++) if (best.mask & (1 << i)) rescuedIds.push(i);
  return {
    battery: map.battery,
    rescued: best.rescued,
    rescuedIds,
    spent,
    remaining: state.battery,
    transitions: state.transitions,
    roomsVisited,
    actions,
    finalState: state,
    statesReached: exp.statesReached,
  };
}

/**
 * Maps any rescue mask to the canonical one the DP uses (same count per room, lowest ids),
 * so a player's mask can be compared with DP states.
 */
export function canonicalMask(map: LogicalMap, mask: number): number {
  let out = 0;
  for (const ids of astronautsByRoom(map)) {
    let n = 0;
    for (const id of ids) if (mask & (1 << id)) n++;
    for (let i = 0; i < n; i++) out |= 1 << ids[i]!;
  }
  return out;
}
