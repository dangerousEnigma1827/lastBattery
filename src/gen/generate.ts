// generate -> validate -> regenerate. One master seed + difficulty always yields the same map.

import { computeMetrics, branchGroups, type MapMetrics } from '../core/metrics';
import { freezeMap, validateLogicalMap } from '../core/map';
import { deriveSeed, formatSeed, Rng } from '../core/rng';
import { bestWithin, explore, minBatteryForAll, podDistance, solve, type OptimalSolution } from '../core/solver';
import type { LogicalMap, Room, RoomId } from '../core/types';
import { adjacency, bfsDistances } from '../core/graph';
import { distributeAstronauts } from './astronauts';
import { DIFFICULTIES, POD_DISTANCE, MIN_SLACK, PRESETS, type Difficulty } from './difficulty';
import { cellOf, deriveEdges, type Point, type Prop, type WorldGeometry } from './geometry';
import { paintProps, placeRoomProps } from './interiors';
import { generateLayout } from './layout';
import { placeAstronauts, podConsolePoint, roomCapacity, spawnPoint } from './placement';
import { hardConstraintProblems, qualityScore, type ScoreBreakdown } from './quality';
import { geometryProblems } from './validate';
import { digest } from './util';

export const GENERATOR_VERSION = 3; // 3: room furnishing recipes
export const MAX_ATTEMPTS = 40;
/** Extra attempts allowed only to find any map passing the hard constraints. */
export const MAX_FALLBACK_ATTEMPTS = 200;

export const START_TYPE = 'cryoBay';
export const POD_TYPE = 'escapePod';
/** Room type bag: [type, max uses]. */
const TYPE_BAG: readonly (readonly [string, number])[] = [
  ['medbay', 2], ['engine', 2], ['storage', 2], ['crewQuarters', 2], ['comms', 1], ['lab', 2],
  ['cargo', 2], ['reactor', 1], ['control', 1],
];

export interface GeneratedMap {
  readonly seed: bigint;
  readonly seedCode: string;
  readonly difficulty: Difficulty;
  /** Attempt index that produced this map (deterministic for the seed). */
  readonly attempt: number;
  /** True when no attempt reached the score threshold and the best valid one was kept. */
  readonly fallback: boolean;
  readonly logical: LogicalMap;
  readonly geometry: WorldGeometry;
  readonly metrics: MapMetrics;
  readonly score: ScoreBreakdown;
  readonly solution: OptimalSolution;
  /** Layout variety counters, for sweeps and debugging. */
  readonly layoutStats: { readonly bends: number; readonly branches: number; readonly loops: number };
}

export type AttemptResult =
  | { readonly ok: true; readonly map: Omit<GeneratedMap, 'attempt' | 'fallback'> }
  | { readonly ok: false; readonly stage: string; readonly problems: readonly string[] };

/** One deterministic attempt from an attempt seed. */
export function generateAttempt(masterSeed: bigint, difficulty: Difficulty, attempt: number): AttemptResult {
  const preset = PRESETS[difficulty];
  const seed = deriveSeed(masterSeed, difficulty, 'attempt', attempt);
  const layoutRng = new Rng(deriveSeed(seed, 'layout'));
  const astroRng = new Rng(deriveSeed(seed, 'astronauts'));
  const batteryRng = new Rng(deriveSeed(seed, 'battery'));
  const propRng = new Rng(deriveSeed(seed, 'props'));

  const targetRooms = layoutRng.int(preset.rooms[0], preset.rooms[1]);
  const layout = generateLayout(layoutRng, {
    rooms: targetRooms,
    minRooms: preset.rooms[0],
    maxRoomsPerCorridor: preset.maxRoomsPerCorridor,
    branchChance: preset.branchChance,
    loops: layoutRng.int(preset.loops[0], preset.loops[1]),
  });
  if (!layout) return { ok: false, stage: 'layout', problems: ['too few rooms fit'] };

  const V = layout.rooms.length;
  const edges = deriveEdges(layout);
  const bare: LogicalMap = {
    seed: formatSeed(masterSeed), version: GENERATOR_VERSION,
    rooms: layout.rooms.map((_, id) => ({ id, type: 'unassigned' })),
    edges, start: 0, pod: 1, astronauts: [], battery: 0,
  };

  // Pod: 3..7 transitions from the start, weighted toward far rooms and dead ends.
  const adj = adjacency(bare);
  const dist = bfsDistances(adj, 0);
  const podCandidates: RoomId[] = [];
  const podWeights: number[] = [];
  for (let r = 1; r < V; r++) {
    const d = dist[r]!;
    if (d < POD_DISTANCE[0] || d > POD_DISTANCE[1]) continue;
    podCandidates.push(r);
    podWeights.push(d * d * d + (adj[r]!.length === 1 ? 2 * d * d : 0)); // strongly prefer far rooms, then dead ends
  }
  if (!podCandidates.length) return { ok: false, stage: 'pod', problems: ['no room 3..7 transitions from the start'] };
  const pod = podCandidates[layoutRng.weightedIndex(podWeights)]!;

  // Room types from a capped bag.
  const used = new Map<string, number>();
  const rooms: Room[] = layout.rooms.map((_, id) => {
    if (id === 0) return { id, type: START_TYPE };
    if (id === pod) return { id, type: POD_TYPE };
    const options = TYPE_BAG.filter(([t, max]) => (used.get(t) ?? 0) < max);
    const [type] = options[layoutRng.below(options.length)]!;
    used.set(type, (used.get(type) ?? 0) + 1);
    return { id, type };
  });

  // Astronauts.
  const groupMap: LogicalMap = { ...bare, pod };
  const groups = branchGroups(groupMap);
  const eligible = rooms.filter((r) => r.id !== pod).map((r) => r.id);
  const spawn = spawnPoint(layout.rooms[0]!);
  const podConsole = podConsolePoint(layout.rooms[pod]!);
  const avoidFor = (room: RoomId): [number, number][] => (room === 0 ? [cellOf(spawn)] : []);
  const K = astroRng.int(preset.astronauts[0], preset.astronauts[1]);
  const dist2 = distributeAstronauts(astroRng, {
    eligible, typeOf: (r) => rooms[r]!.type, groupOf: (r) => groups[r]!, K, kMin: preset.astronauts[0],
    capacityOf: (r) => roomCapacity(layout.rooms[r]!, r, layout.doors, avoidFor(r)),
  });
  if (!dist2) return { ok: false, stage: 'astronauts', problems: ['no feasible astronaut split'] };
  const astronautRooms: RoomId[] = [];
  const positions: Point[] = [];
  for (const room of [...dist2.counts.keys()].sort((a, b) => a - b)) {
    const pts = placeAstronauts(astroRng, layout.rooms[room]!, room, layout.doors, dist2.counts.get(room)!, avoidFor(room));
    if (!pts) return { ok: false, stage: 'placement', problems: [`room ${room} has no space for ${dist2.counts.get(room)} astronauts`] };
    for (const p of pts) {
      astronautRooms.push(room);
      positions.push(p);
    }
  }
  const astronauts = astronautRooms.map((room, id) => ({ id, room }));

  // Battery from the rescue curve: smallest battery whose optimum saves the target share.
  const draft: LogicalMap = { ...bare, rooms, pod, astronauts, battery: 0 };
  const errors = validateLogicalMap(draft);
  if (errors.length) return { ok: false, stage: 'logical', problems: errors };
  const full = explore(draft);
  const d = podDistance(full);
  const cAll = minBatteryForAll(full);
  const pct = batteryRng.int(preset.targetRescuePercent[0], preset.targetRescuePercent[1]);
  const target = Math.min(dist2.K, Math.max(1, Math.ceil((pct * dist2.K) / 100)));
  let battery = d;
  while (battery < cAll && (bestWithin(full, battery)?.rescued ?? -1) < target) battery++;
  battery = Math.max(battery, d + MIN_SLACK);

  const logical = freezeMap({ ...draft, battery });
  // Furniture/machinery, kept clear of doors, astronauts, the spawn and the pod console.
  const props: Prop[] = [];
  layout.rooms.forEach((rect, room) => {
    const keepClear = positions.filter((_, i) => astronautRooms[i] === room);
    if (room === 0) keepClear.push(spawn);
    if (room === pod) keepClear.push(podConsole);
    props.push(...placeRoomProps(propRng, { room, type: rooms[room]!.type, rect, doors: layout.doors, keepClear }, props.length));
  });
  paintProps(layout.cells, layout.width, props);

  const geometry: WorldGeometry = {
    width: layout.width, height: layout.height, cells: layout.cells, roomOf: layout.roomOf,
    rooms: layout.rooms, doors: layout.doors, corridors: layout.corridors, props,
    astronauts: positions, spawn, podConsole,
  };
  const geo = geometryProblems(logical, geometry, layout.componentRooms, preset.maxRoomsPerCorridor);
  if (geo.length) return { ok: false, stage: 'geometry', problems: geo };

  const exp = explore(logical);
  const metrics = computeMetrics(exp);
  const hard = hardConstraintProblems(metrics, preset);
  if (hard.length) return { ok: false, stage: 'hard', problems: hard };
  return {
    ok: true,
    map: {
      seed: masterSeed, seedCode: logical.seed, difficulty, logical, geometry, metrics,
      score: qualityScore(metrics, preset), solution: solve(logical, exp),
      layoutStats: { bends: layout.bends, branches: layout.branches, loops: layout.loopsAdded },
    },
  };
}

export interface GenerationStats {
  readonly attemptsTried: number;
  readonly failuresByStage: Readonly<Record<string, number>>;
}

/**
 * Deterministic best-of-N: the first attempt scoring at or above the difficulty threshold wins;
 * otherwise the best-scoring valid attempt among the first MAX_ATTEMPTS (ties -> lowest index);
 * if none is valid, keep trying up to MAX_FALLBACK_ATTEMPTS for any valid map.
 */
export function generateMap(masterSeed: bigint, difficulty: Difficulty, stats?: { record?: GenerationStats }): GeneratedMap {
  if (!DIFFICULTIES.includes(difficulty)) throw new Error(`unknown difficulty ${difficulty}`);
  const threshold = PRESETS[difficulty].scoreThreshold;
  const failures: Record<string, number> = {};
  let best: { map: Omit<GeneratedMap, 'attempt' | 'fallback'>; attempt: number } | null = null;
  let attempt = 0;
  for (; attempt < MAX_FALLBACK_ATTEMPTS; attempt++) {
    if (best && attempt >= MAX_ATTEMPTS) break;
    const r = generateAttempt(masterSeed, difficulty, attempt);
    if (!r.ok) {
      failures[r.stage] = (failures[r.stage] ?? 0) + 1;
      continue;
    }
    if (r.map.score.total >= threshold) {
      best = { map: r.map, attempt };
      if (stats) stats.record = { attemptsTried: attempt + 1, failuresByStage: failures };
      return { ...r.map, attempt, fallback: false };
    }
    if (!best || r.map.score.total > best.map.score.total) best = { map: r.map, attempt };
  }
  if (stats) stats.record = { attemptsTried: attempt, failuresByStage: failures };
  if (!best) throw new Error(`no valid map for seed ${formatSeed(masterSeed)} (${difficulty}) in ${MAX_FALLBACK_ATTEMPTS} attempts`);
  return { ...best.map, attempt: best.attempt, fallback: true };
}

/** Stable digest of everything a player could see or the solver uses. */
export function mapDigest(m: Pick<GeneratedMap, 'logical' | 'geometry'>): string {
  const g = m.geometry;
  return digest([JSON.stringify(m.logical), g.cells, g.roomOf, JSON.stringify([g.astronauts, g.spawn, g.podConsole, g.doors, g.props])]);
}

/** Fresh random seed for New Game (the only non-deterministic step). */
export function newSeed(): bigint {
  const a = new Uint32Array(2);
  globalThis.crypto.getRandomValues(a);
  return (BigInt(a[0]!) << 32n) | BigInt(a[1]!);
}
