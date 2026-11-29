// Test-only: independent re-verification of a generated map against the Phase 1 rules, graph and solver.

import { runBot, BOT_STRATEGIES } from '../../core/bots';
import { adjacency } from '../../core/graph';
import { astronautCounts, validateLogicalMap } from '../../core/map';
import { computeMetrics } from '../../core/metrics';
import { initialState, replay, step, type RunState } from '../../core/rules';
import { explore, solve } from '../../core/solver';
import { createTracker, CORRIDOR, enterZone, type RoomTracker } from '../../core/transitions';
import type { RoomId } from '../../core/types';
import { distributionLimits } from '../astronauts';
import { MIN_SLACK, POD_DISTANCE, PRESETS } from '../difficulty';
import type { GeneratedMap } from '../generate';
import { cellOf, corridorComponents, isWalkable, type WorldGeometry } from '../geometry';
import { geometryProblems } from '../validate';

/** BFS over walkable cells whose room label is in `rooms` or corridor (-1). Returns the cell path or null. */
export function cellPath(g: WorldGeometry, from: [number, number], to: RoomId, rooms: readonly RoomId[]): number[] | null {
  const { width, cells, roomOf } = g;
  const start = from[1] * width + from[0];
  const prev = new Int32Array(cells.length).fill(-2);
  prev[start] = -1;
  const queue = [start];
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h]!;
    if (roomOf[i] === to) {
      const path: number[] = [];
      for (let c = i; c !== -1; c = prev[c]!) path.push(c);
      return path.reverse();
    }
    const x = i % width;
    for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= cells.length || prev[j] !== -2 || !isWalkable(cells[j]!)) continue;
      const r = roomOf[j]!;
      if (r !== -1 && !rooms.includes(r)) continue; // would enter some other room
      prev[j] = i;
      queue.push(j);
    }
  }
  return null;
}

/** The walkable floor cell nearest a room's centre (the centre itself may hold a landmark). */
const center = (g: WorldGeometry, room: RoomId): [number, number] => {
  const r = g.rooms[room]!;
  const cx = r.x + (r.w >> 1), cy = r.y + (r.h >> 1);
  let best: [number, number] = [cx, cy], bestD = Infinity;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    if (!isWalkable(g.cells[y * g.width + x]!)) continue;
    const d = Math.abs(x - cx) + Math.abs(y - cy);
    if (d < bestD) { bestD = d; best = [x, y]; }
  }
  return best;
};

/** Every problem found; empty = the map is fully consistent and playable. */
export function verifyGeneratedMap(m: GeneratedMap): string[] {
  const p: string[] = [];
  const { logical, geometry: g, difficulty } = m;
  const preset = PRESETS[difficulty];

  p.push(...validateLogicalMap(logical).map((e) => `logical: ${e}`));
  if (!Object.isFrozen(logical) || !Object.isFrozen(logical.edges)) p.push('logical map is not frozen');
  const comps = corridorComponents(g).map((c) => c.rooms);
  p.push(...geometryProblems(logical, g, comps, preset.maxRoomsPerCorridor).map((e) => `geometry: ${e}`));
  if (p.length) return p; // later checks assume a structurally valid map

  // Size, counts and distribution invariants.
  const V = logical.rooms.length, K = logical.astronauts.length;
  if (V < preset.rooms[0] || V > preset.rooms[1]) p.push(`room count ${V} outside preset`);
  if (K < preset.astronauts[0] || K > preset.astronauts[1]) p.push(`astronaut count ${K} outside preset`);
  if (logical.start !== 0 || logical.rooms[0]!.type !== 'cryoBay' || logical.rooms[logical.pod]!.type !== 'escapePod') p.push('start/pod types wrong');
  const counts = astronautCounts(logical);
  if (counts[logical.pod] !== 0) p.push('astronauts in the pod room');
  const eligible = V - 1;
  const lim = distributionLimits(eligible, K);
  const occupied = counts.filter((c) => c > 0).length;
  if (occupied < 2 || occupied > K - 1) p.push(`occupied rooms ${occupied} outside [2, K-1]`);
  if (eligible - occupied < lim.emptyMin) p.push(`only ${eligible - occupied} empty rooms (need ${lim.emptyMin})`);
  if (Math.max(...counts) > lim.cap) p.push(`a room holds ${Math.max(...counts)} > cap ${lim.cap}`);
  if (!counts.some((c) => c >= 2)) p.push('no room with 2+ astronauts');

  // DP and rules agree, and the battery is fair.
  const exp = explore(logical);
  const sol = solve(logical, exp);
  if (JSON.stringify(sol.actions) !== JSON.stringify(m.solution.actions)) p.push('stored solution differs from a fresh solve');
  const metrics = computeMetrics(exp);
  if (JSON.stringify(metrics) !== JSON.stringify(m.metrics)) p.push('stored metrics differ from a fresh computation');
  if (logical.battery < metrics.podDistance + MIN_SLACK) p.push('battery leaves too little slack to reach the pod');
  if (metrics.podDistance < POD_DISTANCE[0] || metrics.podDistance > POD_DISTANCE[1]) p.push(`pod distance ${metrics.podDistance}`);
  if (sol.rescued < 1) p.push('optimum rescues nobody');
  if (!preset.allowRescueAll && sol.rescued >= K) p.push('optimum rescues everyone');
  for (const s of BOT_STRATEGIES) {
    const bot = runBot(logical, s);
    replay(logical, bot.actions);
    if (!bot.finalState.escaped) p.push(`bot ${s} could not escape`);
  }

  // Physical walk of the optimal route through the real corridors, fed to the transition tracker.
  let state: RunState = initialState(logical);
  let tracker: RoomTracker = createTracker(logical);
  let pos = cellOf(g.spawn);
  for (const a of sol.actions) {
    if (a.kind === 'rescue') {
      const r = step(logical, state, a);
      if (!r.ok) { p.push(`rescue ${a.astronaut} rejected during walk: ${r.reason}`); break; }
      state = r.state;
      continue;
    }
    if (a.kind === 'activatePod') {
      const r = step(logical, state, a);
      if (!r.ok) p.push(`pod launch rejected: ${r.reason}`);
      else state = r.state;
      continue;
    }
    const path = cellPath(g, pos, a.to, [state.room, a.to]);
    if (!path) { p.push(`no corridor path from room ${state.room} to ${a.to}`); break; }
    const before = state.battery;
    for (const i of path) {
      const zone = g.roomOf[i]! >= 0 ? g.roomOf[i]! : CORRIDOR;
      const r = enterZone(logical, state, tracker, zone);
      if (r.kind === 'blocked') { p.push(`walk blocked entering ${zone}: ${r.reason}`); break; }
      state = r.state;
      tracker = r.tracker;
    }
    if (before - state.battery !== 1) p.push(`walking ${a.to} cost ${before - state.battery}, expected exactly 1`);
    if (tracker.lastRoom !== a.to) p.push(`walk ended in ${tracker.lastRoom}, expected ${a.to}`);
    pos = center(g, a.to);
  }
  if (!state.escaped || state.room !== logical.pod || state.battery !== sol.remaining) p.push('physical walk disagrees with the DP route');

  // No physical shortcut between rooms the graph says are not adjacent.
  const adj = adjacency(logical);
  for (let u = 0; u < V; u++) {
    for (let v = u + 1; v < V; v++) {
      const reachable = cellPath(g, center(g, u), v, [u, v]) !== null;
      if (reachable !== adj[u]!.includes(v)) p.push(`rooms ${u} and ${v}: physical ${reachable} vs graph ${!reachable}`);
    }
  }
  return p;
}
