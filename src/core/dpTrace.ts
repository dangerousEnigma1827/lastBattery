// A readable view of the solver's DP: the table dp[room][R], the order BFS filled it, the answer
// cell and the optimal path traced back through parents. Also the DP's answers for any mid-run
// state: the best next move, and how many crew in each room can still be saved. Everything here is
// read straight from explore(); nothing is recomputed differently for display.

import { astronautsByRoom } from './map';
import { outlookFrom } from './debrief';
import { isStranded, step, type Action, type RunState } from './rules';
import { bestWithin, canonicalMask, dpAt, explore, INF, popcount, reconstruct, type Exploration } from './solver';
import type { LogicalMap, RoomId } from './types';

export interface DPState {
  readonly room: RoomId;
  /** The rescued set R as a bitmask over crew ids (canonical: lowest ids of each room first). */
  readonly mask: number;
  /** dp[room][mask]: least battery spent to reach this state. */
  readonly value: number;
}

export interface DPPathStep extends DPState {
  /** The transition that led here (null for the first state). */
  readonly action: Action | null;
}

export interface DPTrace {
  readonly exp: Exploration;
  /** Battery budget B for the answer. */
  readonly budget: number;
  /** Table rows: every rescued set reached in some room, ordered by |R| then mask. */
  readonly rows: readonly number[];
  /** Every state, in the exact order breadth-first search settled it. */
  readonly order: readonly DPState[];
  /** Largest dp value reached (the number of BFS "waves"). */
  readonly waves: number;
  /** The answer: max |R| with dp[pod][R] <= B (most battery left on ties); null if the pod is unreachable. */
  readonly answer: DPState | null;
  /** The optimal path from the first state to the answer, read back through parent pointers. */
  readonly path: readonly DPPathStep[];
}

/** Builds the trace of an exploration (from the map start, or from a mid-run state). */
export function dpTrace(exp: Exploration, budget: number): DPTrace {
  const { V } = exp;
  const order: DPState[] = [];
  const masks = new Set<number>();
  let waves = 0;
  for (const idx of exp.order) {
    const mask = Math.floor(idx / V), room = idx - mask * V, value = exp.dp[idx]!;
    order.push({ room, mask, value });
    masks.add(mask);
    waves = Math.max(waves, value);
  }
  const rows = [...masks].sort((a, b) => popcount(a) - popcount(b) || a - b);
  const best = bestWithin(exp, budget);
  const pod = exp.map.pod;
  const answer = best && { room: pod, mask: best.mask, value: dpAt(exp, pod, best.mask) };
  const path: DPPathStep[] = [];
  if (answer) {
    const chain: number[] = [];
    for (let idx = answer.mask * V + pod; idx !== -1; idx = exp.parent[idx]!) chain.push(idx);
    chain.reverse();
    chain.forEach((idx, i) => {
      const mask = Math.floor(idx / V), room = idx - mask * V;
      let action: Action | null = null;
      if (i > 0) {
        const prev = chain[i - 1]!, pm = Math.floor(prev / V);
        action = pm === mask ? { kind: 'enter', to: room } : { kind: 'rescue', astronaut: 31 - Math.clz32(mask ^ pm) };
      }
      path.push({ room, mask, value: exp.dp[idx]!, action });
    });
  }
  return { exp, budget, rows, order, waves, answer, path };
}

/** The DP from the start of a map with its own battery. */
export const mapTrace = (map: LogicalMap) => dpTrace(explore(map), map.battery);

/** The same search initialised from a mid-run state, with the battery that is left. */
export function traceFrom(map: LogicalMap, state: RunState): DPTrace {
  const exp = explore(map, state.battery, { room: state.room, mask: canonicalMask(map, state.rescued) });
  return dpTrace(exp, state.battery);
}

/** The DP's best next move from a state (null once the pod is out of reach, or after escaping). */
export function bestMove(map: LogicalMap, state: RunState): Action | null {
  if (state.escaped || isStranded(map, state)) return null;
  const exp = explore(map, state.battery, { room: state.room, mask: canonicalMask(map, state.rescued) });
  const best = bestWithin(exp, state.battery);
  if (!best) return null;
  const mv = reconstruct(exp, best.mask, map.pod)[0] ?? null;
  if (mv?.kind !== 'rescue') return mv;
  // The DP works on canonical masks (crew in a room are interchangeable); name a crew member who is
  // actually still aboard in that room.
  const room = map.astronauts[mv.astronaut]!.room;
  const who = astronautsByRoom(map)[room]!.find((a) => !(state.rescued & (1 << a)));
  return who === undefined ? null : { kind: 'rescue', astronaut: who };
}

/**
 * How many crew in each room can still be saved from this state (on some route that still reaches
 * the pod): for each room, the most crew rescued there over every reachable escape. Crew in a room
 * are interchangeable, so this is the exact per-room answer.
 */
export function saveablePerRoom(map: LogicalMap, state: RunState): number[] {
  const byRoom = astronautsByRoom(map);
  const out = map.rooms.map(() => 0);
  if (state.escaped || isStranded(map, state)) {
    map.rooms.forEach((_, r) => { out[r] = byRoom[r]!.filter((a) => state.rescued & (1 << a)).length; });
    return out;
  }
  const exp = explore(map, state.battery, { room: state.room, mask: canonicalMask(map, state.rescued) });
  for (let mask = 0; mask < 1 << exp.K; mask++) {
    const d = exp.dp[mask * exp.V + map.pod]!;
    if (d === INF || d > state.battery) continue;
    map.rooms.forEach((_, r) => {
      let n = 0;
      for (const a of byRoom[r]!) if (mask & (1 << a)) n++;
      out[r] = Math.max(out[r]!, n);
    });
  }
  return out;
}

/** Rescued set in words: crew counted per room ("2 in Medbay + 1 in Lab"), for any mask. */
export function maskInWords(map: LogicalMap, mask: number, name: (room: RoomId) => string): string {
  if (!mask) return 'nobody';
  const byRoom = astronautsByRoom(map);
  const parts: string[] = [];
  map.rooms.forEach((_, r) => {
    const n = byRoom[r]!.filter((a) => mask & (1 << a)).length;
    if (n) parts.push(`${n} in ${name(r)}`);
  });
  return parts.join(' + ');
}

/** The mask as bits, crew K-1 .. 0 (the computer's own notation). */
export const maskBits = (mask: number, K: number) => (K ? mask.toString(2).padStart(K, '0') : '-');

export interface DecisionExplained {
  /** Step index (1-based) of your action. */
  readonly index: number;
  readonly yours: Action;
  /** State you were in when you decided. */
  readonly before: RunState;
  /** Battery your action cost (from the rules: before - after). */
  readonly spent: number;
  /** Most rescues still achievable before / after your action (null after = the pod went out of reach). */
  readonly achievableBefore: number;
  readonly achievableAfter: number | null;
  /** The DP's best move from the same state, and what stays achievable after it (always achievableBefore). */
  readonly best: Action | null;
  readonly bestAfter: number | null;
  /** The search the computer ran from your state (its table, answer and best path). */
  readonly trace: DPTrace;
}

/** Explains one decision: what it cost, and what the DP would have done from the same state. */
export function explainDecision(map: LogicalMap, steps: readonly { readonly action: Action | null; readonly state: RunState; readonly outlook: { readonly rescued: number } | null }[], index: number): DecisionExplained {
  const prev = steps[index - 1]!, cur = steps[index]!;
  if (!prev.outlook || !cur.action) throw new Error(`step ${index} is not a decision with something to lose`);
  const best = bestMove(map, prev.state);
  let bestAfter: number | null = null;
  if (best) {
    const r = step(map, prev.state, best);
    if (r.ok) bestAfter = outlookFrom(map, r.state)?.rescued ?? null;
  }
  return {
    index, yours: cur.action, before: prev.state, spent: prev.state.battery - cur.state.battery,
    achievableBefore: prev.outlook.rescued, achievableAfter: cur.outlook?.rescued ?? null,
    best, bestAfter, trace: traceFrom(map, prev.state),
  };
}
