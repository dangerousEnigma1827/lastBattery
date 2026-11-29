// The ONLY place battery changes. Gameplay calls step(); the DP solver imports these costs.
//
// Confirmed rule: total battery spent = room-to-room transitions + astronauts rescued.
// Walking inside rooms and corridors is free and never reaches this module.

import { adjacency, bfsDistances } from './graph';
import type { AstronautId, LogicalMap, RoomId } from './types';

/** Entering a different (adjacent) room. */
export const MOVE_COST = 1;
/** Rescuing one astronaut. */
export const RESCUE_COST = 1;
/** Pressing E at the pod console after entering the pod room. */
export const POD_ACTIVATION_COST = 0;

export interface RunState {
  readonly room: RoomId;
  readonly battery: number;
  /** Bit i set = astronaut i rescued. */
  readonly rescued: number;
  readonly transitions: number;
  readonly rescues: number;
  readonly escaped: boolean;
}

export type Action =
  | { readonly kind: 'enter'; readonly to: RoomId }
  | { readonly kind: 'rescue'; readonly astronaut: AstronautId }
  | { readonly kind: 'activatePod' };

export type GameEvent =
  | { readonly kind: 'entered'; readonly from: RoomId; readonly to: RoomId; readonly cost: number; readonly battery: number }
  | { readonly kind: 'rescued'; readonly astronaut: AstronautId; readonly room: RoomId; readonly cost: number; readonly battery: number }
  | { readonly kind: 'escaped'; readonly room: RoomId; readonly battery: number };

export type RejectReason =
  | 'already-escaped'
  | 'same-room'
  | 'not-a-room'
  | 'not-adjacent'
  | 'no-battery'
  | 'unknown-astronaut'
  | 'astronaut-elsewhere'
  | 'already-rescued'
  | 'not-in-pod-room';

export type StepResult =
  | { readonly ok: true; readonly state: RunState; readonly event: GameEvent }
  | { readonly ok: false; readonly reason: RejectReason };

export function initialState(map: LogicalMap): RunState {
  return { room: map.start, battery: map.battery, rescued: 0, transitions: 0, rescues: 0, escaped: false };
}

export function canEnter(map: LogicalMap, state: RunState, to: RoomId): RejectReason | null {
  if (state.escaped) return 'already-escaped';
  if (!Number.isInteger(to) || to < 0 || to >= map.rooms.length) return 'not-a-room';
  if (to === state.room) return 'same-room';
  if (!adjacency(map)[state.room]!.includes(to)) return 'not-adjacent';
  if (state.battery < MOVE_COST) return 'no-battery';
  return null;
}

export function canRescue(map: LogicalMap, state: RunState, astronaut: AstronautId): RejectReason | null {
  if (state.escaped) return 'already-escaped';
  const a = Number.isInteger(astronaut) ? map.astronauts[astronaut] : undefined;
  if (!a) return 'unknown-astronaut';
  if (a.room !== state.room) return 'astronaut-elsewhere';
  if (state.rescued & (1 << astronaut)) return 'already-rescued';
  if (state.battery < RESCUE_COST) return 'no-battery';
  return null;
}

export function canActivatePod(map: LogicalMap, state: RunState): RejectReason | null {
  if (state.escaped) return 'already-escaped';
  if (state.room !== map.pod) return 'not-in-pod-room';
  if (state.battery < POD_ACTIVATION_COST) return 'no-battery';
  return null;
}

/** Pure state transition. Never mutates its inputs. */
export function step(map: LogicalMap, state: RunState, action: Action): StepResult {
  switch (action.kind) {
    case 'enter': {
      const reason = canEnter(map, state, action.to);
      if (reason) return { ok: false, reason };
      const battery = state.battery - MOVE_COST;
      return {
        ok: true,
        state: { ...state, room: action.to, battery, transitions: state.transitions + 1 },
        event: { kind: 'entered', from: state.room, to: action.to, cost: MOVE_COST, battery },
      };
    }
    case 'rescue': {
      const reason = canRescue(map, state, action.astronaut);
      if (reason) return { ok: false, reason };
      const battery = state.battery - RESCUE_COST;
      return {
        ok: true,
        state: { ...state, battery, rescued: state.rescued | (1 << action.astronaut), rescues: state.rescues + 1 },
        event: { kind: 'rescued', astronaut: action.astronaut, room: state.room, cost: RESCUE_COST, battery },
      };
    }
    case 'activatePod': {
      const reason = canActivatePod(map, state);
      if (reason) return { ok: false, reason };
      const battery = state.battery - POD_ACTIVATION_COST;
      return {
        ok: true,
        state: { ...state, battery, escaped: true },
        event: { kind: 'escaped', room: state.room, battery },
      };
    }
  }
}

export class ReplayError extends Error {
  constructor(readonly index: number, readonly action: Action, readonly reason: RejectReason) {
    super(`action #${index} ${JSON.stringify(action)} rejected: ${reason}`);
  }
}

/** Applies actions in order from the initial state; throws ReplayError on the first illegal one. */
export function replay(map: LogicalMap, actions: readonly Action[]): { state: RunState; events: GameEvent[] } {
  let state = initialState(map);
  const events: GameEvent[] = [];
  actions.forEach((action, i) => {
    const r = step(map, state, action);
    if (!r.ok) throw new ReplayError(i, action, r.reason);
    state = r.state;
    events.push(r.event);
  });
  return { state, events };
}

/** The confirmed formula, used to cross-check every state. */
export function batterySpent(state: RunState): number {
  return state.transitions * MOVE_COST + state.rescues * RESCUE_COST;
}

/**
 * The run is over (game over): the pod is out of reach and no battery is left for anything else.
 * Being out of reach alone does not end the run: the player may still rescue crew and explore.
 */
export function isDepleted(map: LogicalMap, state: RunState): boolean {
  return isStranded(map, state) && state.battery < Math.min(MOVE_COST, RESCUE_COST);
}

/** True when the pod can no longer be reached and activated: no action can recover. */
export function isStranded(map: LogicalMap, state: RunState): boolean {
  if (state.escaped) return false;
  const toPod = bfsDistances(adjacency(map), state.room)[map.pod]!;
  return toPod < 0 || state.battery < toPod * MOVE_COST + POD_ACTIVATION_COST;
}
