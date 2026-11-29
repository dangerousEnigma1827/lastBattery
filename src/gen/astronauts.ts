// Astronaut count split across rooms (plan §5.3). Integer-only and seed-deterministic.
// Natural clustering comes from a heavy-tailed integer "burst" table plus a Polya-urn
// ("rich get richer") allocation; caps keep it consistent and leave some rooms empty.

import type { Rng } from '../core/rng';
import type { RoomId } from '../core/types';

const ceilDiv = (a: number, b: number) => Math.floor((a + b - 1) / b);

/** Discrete heavy-tailed multiplier (stands in for a log-normal): value -> weight out of 100. */
export const BURST_TABLE: readonly (readonly [number, number])[] = [[1, 50], [2, 30], [4, 15], [8, 5]];

export const TYPE_AFFINITY: Readonly<Record<string, number>> = {
  crewQuarters: 4, medbay: 4, storage: 3, lab: 3, cargo: 3, engine: 2, comms: 2, control: 2, reactor: 1, cryoBay: 1,
};

export interface DistributionLimits {
  readonly emptyMin: number;
  readonly cap: number;
  readonly mLo: number;
  readonly mHi: number;
}

/** Formulas from plan §5.3 for n eligible rooms and K astronauts. */
export function distributionLimits(n: number, K: number): DistributionLimits {
  const emptyMin = Math.max(2, ceilDiv(3 * n, 10));
  const cap = Math.min(4, Math.max(2, ceilDiv(4 * K, 10)));
  const mLo = Math.max(2, ceilDiv(K, cap));
  const mHi = Math.min(K - 1, n - emptyMin, ceilDiv(6 * K, 10));
  return { emptyMin, cap, mLo, mHi };
}

export interface DistributionInput {
  /** Rooms that may hold astronauts (all except the pod), ascending. */
  readonly eligible: readonly RoomId[];
  readonly typeOf: (room: RoomId) => string;
  /** Branch group per room (see core/metrics branchGroups); -1 for the start room. */
  readonly groupOf: (room: RoomId) => number;
  /** Most astronauts that physically fit in a room. */
  readonly capacityOf: (room: RoomId) => number;
  readonly K: number;
  readonly kMin: number;
}

export interface Distribution {
  /** Astronaut count per room id (0 for rooms not listed as eligible). */
  readonly counts: ReadonlyMap<RoomId, number>;
  readonly K: number;
  readonly limits: DistributionLimits;
}

/**
 * Splits K astronauts over the eligible rooms. If the limits are infeasible for K, K is lowered
 * deterministically down to kMin. Returns null when no K in range is feasible.
 */
export function distributeAstronauts(rng: Rng, input: DistributionInput): Distribution | null {
  const n = input.eligible.length;
  let K = input.K;
  let limits = distributionLimits(n, K);
  while (K > input.kMin && limits.mLo > limits.mHi) limits = distributionLimits(n, --K);
  if (limits.mLo > limits.mHi) return null;

  const M = rng.int(limits.mLo, limits.mHi);
  const rooms = input.eligible;
  const roomCap = rooms.map((r) => Math.min(limits.cap, input.capacityOf(r)));
  const weight = rooms.map((r, i) => {
    const burst = BURST_TABLE[rng.weightedIndex(BURST_TABLE.map(([, w]) => w))]![0];
    return roomCap[i]! > 0 ? (TYPE_AFFINITY[input.typeOf(r)] ?? 2) * burst : 0;
  });
  if (weight.filter((w) => w > 0).length < M) return null;

  // Weighted sampling without replacement.
  const chosen: number[] = []; // indexes into rooms
  const remaining = weight.slice();
  for (let i = 0; i < M; i++) {
    const idx = rng.weightedIndex(remaining);
    chosen.push(idx);
    remaining[idx] = 0;
  }

  // Spread repair: don't let every occupied room sit behind the same branch from the start.
  const groupsAvailable = new Set(rooms.map((r) => input.groupOf(r)).filter((g) => g >= 0));
  const chosenGroups = new Set(chosen.map((i) => input.groupOf(rooms[i]!)).filter((g) => g >= 0));
  if (groupsAvailable.size >= 2 && chosenGroups.size <= 1) {
    const only = [...chosenGroups][0];
    let out = -1, inn = -1;
    // Swap out a room from the crowded branch if it has two or more; otherwise the start room.
    const inOnly = chosen.filter((i) => input.groupOf(rooms[i]!) === only);
    const outCandidates = inOnly.length >= 2 ? inOnly : chosen.filter((i) => input.groupOf(rooms[i]!) < 0);
    for (const i of outCandidates) if (out === -1 || weight[i]! < weight[out]!) out = i;
    rooms.forEach((r, i) => {
      const g = input.groupOf(r);
      if (chosen.includes(i) || g < 0 || g === only || weight[i] === 0) return;
      if (inn === -1 || weight[i]! > weight[inn]!) inn = i;
    });
    if (out !== -1 && inn !== -1) chosen[chosen.indexOf(out)] = inn;
  }
  chosen.sort((a, b) => a - b);
  if (chosen.reduce((sum, i) => sum + roomCap[i]!, 0) < K) return null;

  // Each occupied room gets one, then the rest go out by a Polya urn under the per-room cap.
  const count = new Map<number, number>(chosen.map((i) => [i, 1]));
  for (let left = K - M; left > 0; left--) {
    const w = chosen.map((i) => (count.get(i)! < roomCap[i]! ? weight[i]! * (count.get(i)! + 1) : 0));
    const pick = chosen[rng.weightedIndex(w)]!;
    count.set(pick, count.get(pick)! + 1);
  }

  const counts = new Map<RoomId, number>();
  for (const [i, c] of count) counts.set(rooms[i]!, c);
  return { counts, K, limits };
}

/** The §5.3 invariants; returns the violated ones (empty = consistent). */
export function distributionProblems(d: Distribution, eligibleCount: number): string[] {
  const p: string[] = [];
  const values = [...d.counts.values()];
  const M = values.length;
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum !== d.K) p.push(`counts sum to ${sum}, expected ${d.K}`);
  if (M < 2 || M > d.K - 1) p.push(`occupied rooms ${M} outside [2, K-1=${d.K - 1}]`);
  if (M > eligibleCount - d.limits.emptyMin) p.push(`only ${eligibleCount - M} empty rooms, need ${d.limits.emptyMin}`);
  if (M * d.limits.cap < d.K) p.push('cap too small for K');
  if (values.some((c) => c < 1 || c > d.limits.cap)) p.push(`a room count is outside [1, ${d.limits.cap}]`);
  if (!values.some((c) => c >= 2)) p.push('no room holds 2 or more astronauts');
  return p;
}
