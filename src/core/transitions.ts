// Turns "which zone are the feet in" into battery-charging room entries.
// Corridors are free traversal space: only stepping into a room other than the last one costs.

import { step, type RejectReason, type RunState, type GameEvent } from './rules';
import type { LogicalMap, RoomId } from './types';

/** Zone id for corridor floor (doors count as corridor). Room floor uses the room id. */
export const CORRIDOR = -1;
export type Zone = RoomId | typeof CORRIDOR;

export interface RoomTracker {
  /** The room the player was last inside. Corridors never change it. */
  readonly lastRoom: RoomId;
  readonly zone: Zone;
}

export function createTracker(map: LogicalMap): RoomTracker {
  return { lastRoom: map.start, zone: map.start };
}

export type ZoneResult =
  | { readonly kind: 'free'; readonly tracker: RoomTracker; readonly state: RunState }
  | { readonly kind: 'entered'; readonly tracker: RoomTracker; readonly state: RunState; readonly event: GameEvent }
  /** The entry is illegal (e.g. no battery). Tracker and state are unchanged; the game must block the door. */
  | { readonly kind: 'blocked'; readonly tracker: RoomTracker; readonly state: RunState; readonly reason: RejectReason };

/** Feed the zone under the player's feet each tick. */
export function enterZone(map: LogicalMap, state: RunState, tracker: RoomTracker, zone: Zone): ZoneResult {
  if (zone === CORRIDOR || zone === tracker.lastRoom) {
    return { kind: 'free', tracker: zone === tracker.zone ? tracker : { ...tracker, zone }, state };
  }
  const r = step(map, state, { kind: 'enter', to: zone });
  if (!r.ok) return { kind: 'blocked', tracker, state, reason: r.reason };
  return { kind: 'entered', tracker: { lastRoom: zone, zone }, state: r.state, event: r.event };
}
