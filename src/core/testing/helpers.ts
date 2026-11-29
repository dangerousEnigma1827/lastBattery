// Test-only helpers: hand-written fixture builder, random tiny maps and an independent brute-force solver.

import { freezeMap } from '../map';
import { adjacency, bfsDistances } from '../graph';
import { Rng } from '../rng';
import { initialState, step, type Action, type RunState } from '../rules';
import type { LogicalMap, RoomId } from '../types';

export interface FixtureSpec {
  rooms: number;
  edges: [RoomId, RoomId][];
  start?: RoomId;
  pod: RoomId;
  /** Room of each astronaut, in id order. */
  astronauts?: RoomId[];
  battery: number;
}

export function fixture(spec: FixtureSpec): LogicalMap {
  return freezeMap({
    seed: 'fixture',
    version: 0,
    rooms: Array.from({ length: spec.rooms }, (_, id) => ({ id, type: 'test' })),
    edges: spec.edges.map(([a, b]) => [a, b] as const),
    start: spec.start ?? 0,
    pod: spec.pod,
    astronauts: (spec.astronauts ?? []).map((room, id) => ({ id, room })),
    battery: spec.battery,
  });
}

export interface RandomMapOptions {
  maxRooms: number;
  maxAstronauts: number;
  /** Extra battery above the bare pod distance is drawn from [-slackBelow, maxExtra]. */
  maxExtra: number;
  slackBelow?: number;
}

/** Random connected map: spanning tree + extra edges, clustered astronauts, start 0. */
export function randomMap(rng: Rng, o: RandomMapOptions): LogicalMap {
  const V = rng.int(2, o.maxRooms);
  const edges: [RoomId, RoomId][] = [];
  const has = new Set<string>();
  const add = (a: number, b: number) => {
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (a === b || has.has(key)) return;
    has.add(key);
    edges.push([a, b]);
  };
  for (let r = 1; r < V; r++) add(r, rng.below(r));
  const extra = rng.below(V);
  for (let i = 0; i < extra; i++) add(rng.below(V), rng.below(V));
  const pod = rng.int(1, V - 1);
  const K = rng.int(0, o.maxAstronauts);
  const astronauts = Array.from({ length: K }, () => rng.below(V));
  const tmp = fixture({ rooms: V, edges, pod, astronauts, battery: 0 });
  const d = bfsDistances(adjacency(tmp), 0)[pod]!;
  const battery = Math.max(0, d + rng.int(-(o.slackBelow ?? 0), o.maxExtra));
  return fixture({ rooms: V, edges, pod, astronauts, battery });
}

export interface BruteBest {
  rescued: number;
  remaining: number;
}

/**
 * Exhaustive search over every legal action (any rescue order, any revisit), using only rules.step().
 * Memoised on the full (room, rescued mask, battery) state, so it enumerates every reachable state.
 * Independent of the DP: no BFS ordering, no symmetry rule, no distance table.
 */
export function bruteForceBest(map: LogicalMap, from: RunState = initialState(map)): BruteBest | null {
  const seen = new Set<string>();
  let best: BruteBest | null = null;
  const actionsFor = (s: RunState): Action[] => {
    const list: Action[] = map.rooms.map((r) => ({ kind: 'enter', to: r.id }) as Action);
    for (const a of map.astronauts) list.push({ kind: 'rescue', astronaut: a.id });
    list.push({ kind: 'activatePod' });
    return list;
  };
  const visit = (s: RunState) => {
    const key = `${s.room}|${s.rescued}|${s.battery}`;
    if (seen.has(key)) return;
    seen.add(key);
    for (const action of actionsFor(s)) {
      const r = step(map, s, action);
      if (!r.ok) continue; // step() alone decides legality
      if (r.state.escaped) {
        const cand = { rescued: r.state.rescues, remaining: r.state.battery };
        if (!best || cand.rescued > best.rescued || (cand.rescued === best.rescued && cand.remaining > best.remaining)) best = cand;
      } else visit(r.state);
    }
  };
  if (from.escaped) return { rescued: from.rescues, remaining: from.battery };
  visit(from);
  return best;
}

/** Plain DFS over action sequences with no memo at all (only for very small maps). */
export function sequenceSearchBest(map: LogicalMap): BruteBest | null {
  let best: BruteBest | null = null;
  const visit = (s: RunState) => {
    const candidates: Action[] = [
      ...map.rooms.map((r) => ({ kind: 'enter', to: r.id }) as Action),
      ...map.astronauts.map((a) => ({ kind: 'rescue', astronaut: a.id }) as Action),
      { kind: 'activatePod' },
    ];
    for (const action of candidates) {
      const r = step(map, s, action);
      if (!r.ok) continue;
      if (r.state.escaped) {
        const cand = { rescued: r.state.rescues, remaining: r.state.battery };
        if (!best || cand.rescued > best.rescued || (cand.rescued === best.rescued && cand.remaining > best.remaining)) best = cand;
      } else visit(r.state);
    }
  };
  visit(initialState(map));
  return best;
}
