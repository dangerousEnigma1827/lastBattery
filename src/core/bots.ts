// Simple heuristic players, used only as a diagnostic (how much skill a map rewards).
// Every bot plays through rules.step(), so its result is always legal.

import { adjacency, allPairsDistances, shortestPath } from './graph';
import { astronautsByRoom } from './map';
import { initialState, MOVE_COST, RESCUE_COST, step, type Action, type RunState } from './rules';
import type { LogicalMap, RoomId } from './types';

export type BotStrategy = 'nearest' | 'biggestCluster' | 'bestRatio';
export const BOT_STRATEGIES: readonly BotStrategy[] = ['nearest', 'biggestCluster', 'bestRatio'];

export interface BotResult {
  readonly strategy: BotStrategy;
  readonly rescued: number;
  readonly actions: Action[];
  readonly finalState: RunState;
}

/**
 * Repeatedly walks to a room with unrescued astronauts that it can afford (walk there, rescue one,
 * still reach the pod), rescues as many as it can there while keeping enough to get home,
 * then finally walks to the pod and launches.
 */
export function runBot(map: LogicalMap, strategy: BotStrategy): BotResult {
  const adj = adjacency(map);
  const dist = allPairsDistances(adj);
  const byRoom = astronautsByRoom(map);
  const toPod = (r: RoomId) => dist[r]![map.pod]!;
  let state = initialState(map);
  const actions: Action[] = [];

  const apply = (a: Action) => {
    const r = step(map, state, a);
    if (!r.ok) throw new Error(`bot ${strategy} attempted illegal ${JSON.stringify(a)}: ${r.reason}`);
    state = r.state;
    actions.push(a);
  };
  const walkTo = (target: RoomId) => {
    const path = shortestPath(adj, state.room, target)!;
    for (const r of path.slice(1)) apply({ kind: 'enter', to: r });
  };
  const remainingIn = (r: RoomId) => byRoom[r]!.filter((id) => !(state.rescued & (1 << id)));

  for (;;) {
    let choice: RoomId = -1;
    let bestKey: number[] = [];
    for (let r = 0; r < map.rooms.length; r++) {
      const left = remainingIn(r).length;
      if (!left) continue;
      const d = dist[state.room]![r]!;
      const spare = state.battery - d * MOVE_COST - toPod(r) * MOVE_COST;
      if (spare < RESCUE_COST) continue;
      const take = Math.min(left, Math.floor(spare / RESCUE_COST));
      // Larger key wins; compared lexicographically. Room id last for determinism.
      const key =
        strategy === 'nearest' ? [-d, -r]
        : strategy === 'biggestCluster' ? [left, -d, -r]
        : [take / (d + take), take, -d, -r];
      if (choice === -1 || compareKeys(key, bestKey) > 0) {
        choice = r;
        bestKey = key;
      }
    }
    if (choice === -1) break;
    walkTo(choice);
    for (const id of remainingIn(choice)) {
      if (state.battery - RESCUE_COST < toPod(choice) * MOVE_COST) break;
      apply({ kind: 'rescue', astronaut: id });
    }
  }

  if (state.battery >= toPod(state.room) * MOVE_COST) {
    walkTo(map.pod);
    apply({ kind: 'activatePod' });
  } // else: the map gives too little battery to escape at all; the bot stays put.
  return { strategy, rescued: state.rescues, actions, finalState: state };
}

function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}
