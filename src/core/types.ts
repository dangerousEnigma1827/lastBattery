// Logical (geometry-free) game model. The DP solver sees only these types:
// no pixels, tiles, corridors or sprite positions.

export type RoomId = number;
export type AstronautId = number;

/** Bitmask practical cap: 2^14 masks x rooms keeps the DP table at a few MB. */
export const MAX_ASTRONAUTS = 14;
/** Rooms are also packed into 31-bit room-set masks by the metrics. */
export const MAX_ROOMS = 30;

export interface Room {
  readonly id: RoomId;
  readonly type: string;
}

export interface Astronaut {
  /** Bit index in the rescue mask. Ids are exactly 0..K-1. */
  readonly id: AstronautId;
  readonly room: RoomId;
}

/**
 * Rooms are the only graph nodes. An edge (a, b) means "one entry into a different room":
 * you can walk from a door of a to a door of b through corridor space without entering another room.
 * Corridors themselves are free space and never appear here.
 */
export interface LogicalMap {
  readonly seed: string;
  readonly version: number;
  readonly rooms: readonly Room[];
  readonly edges: readonly (readonly [RoomId, RoomId])[];
  readonly start: RoomId;
  readonly pod: RoomId;
  readonly astronauts: readonly Astronaut[];
  /** Starting battery. */
  readonly battery: number;
}
