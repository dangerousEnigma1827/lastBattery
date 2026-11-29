import { MAX_ASTRONAUTS, MAX_ROOMS, type AstronautId, type LogicalMap, type RoomId } from './types';
import { adjacency, bfsDistances } from './graph';

/** Every structural problem with a logical map. Empty array = valid. */
export function validateLogicalMap(map: LogicalMap): string[] {
  const errors: string[] = [];
  const V = map.rooms.length;
  if (V < 2) errors.push(`need at least 2 rooms, got ${V}`);
  if (V > MAX_ROOMS) errors.push(`at most ${MAX_ROOMS} rooms supported, got ${V}`);
  map.rooms.forEach((r, i) => {
    if (r.id !== i) errors.push(`room at index ${i} has id ${r.id}; ids must be 0..${V - 1}`);
  });
  const isRoom = (r: number) => Number.isInteger(r) && r >= 0 && r < V;
  if (!isRoom(map.start)) errors.push(`start ${map.start} is not a room`);
  if (!isRoom(map.pod)) errors.push(`pod ${map.pod} is not a room`);
  if (map.start === map.pod) errors.push('start and pod must be different rooms');

  const seen = new Set<string>();
  for (const [a, b] of map.edges) {
    if (!isRoom(a) || !isRoom(b)) { errors.push(`edge (${a}, ${b}) references a missing room`); continue; }
    if (a === b) { errors.push(`edge (${a}, ${b}) is a self-loop`); continue; }
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (seen.has(key)) errors.push(`duplicate edge (${a}, ${b})`);
    seen.add(key);
  }

  const K = map.astronauts.length;
  if (K > MAX_ASTRONAUTS) errors.push(`at most ${MAX_ASTRONAUTS} astronauts supported, got ${K}`);
  map.astronauts.forEach((a, i) => {
    if (a.id !== i) errors.push(`astronaut at index ${i} has id ${a.id}; ids must be 0..${K - 1}`);
    if (!isRoom(a.room)) errors.push(`astronaut ${a.id} is in missing room ${a.room}`);
  });

  if (!Number.isInteger(map.battery) || map.battery < 0) errors.push(`battery must be a non-negative integer, got ${map.battery}`);

  if (errors.length === 0) {
    const dist = bfsDistances(adjacency(map), map.start);
    const unreachable = map.rooms.filter((r) => dist[r.id] < 0).map((r) => r.id);
    if (unreachable.length) errors.push(`rooms not reachable from start: ${unreachable.join(', ')}`);
  }
  return errors;
}

export function assertValidMap(map: LogicalMap): void {
  const errors = validateLogicalMap(map);
  if (errors.length) throw new Error(`invalid logical map: ${errors.join('; ')}`);
}

/** Deep-freezes a map so neither the game nor the solver can mutate it. */
export function freezeMap(map: LogicalMap): LogicalMap {
  for (const r of map.rooms) Object.freeze(r);
  for (const e of map.edges) Object.freeze(e);
  for (const a of map.astronauts) Object.freeze(a);
  Object.freeze(map.rooms);
  Object.freeze(map.edges);
  Object.freeze(map.astronauts);
  return Object.freeze(map);
}

const astronautsByRoomCache = new WeakMap<LogicalMap, AstronautId[][]>();

/** Astronaut ids per room, ascending. */
export function astronautsByRoom(map: LogicalMap): AstronautId[][] {
  let cached = astronautsByRoomCache.get(map);
  if (!cached) {
    cached = map.rooms.map(() => [] as AstronautId[]);
    for (const a of map.astronauts) cached[a.room]!.push(a.id);
    for (const list of cached) list.sort((x, y) => x - y);
    astronautsByRoomCache.set(map, cached);
  }
  return cached;
}

/** Number of astronauts per room. */
export function astronautCounts(map: LogicalMap): number[] {
  return astronautsByRoom(map).map((l) => l.length);
}

export function roomOfAstronaut(map: LogicalMap, id: AstronautId): RoomId | undefined {
  return map.astronauts[id]?.room;
}
