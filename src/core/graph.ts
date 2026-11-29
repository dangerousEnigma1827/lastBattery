import type { LogicalMap, RoomId } from './types';

const adjacencyCache = new WeakMap<LogicalMap, RoomId[][]>();

/** Neighbour lists sorted by room id (sorted order keeps BFS and tie-breaks deterministic). */
export function adjacency(map: LogicalMap): RoomId[][] {
  let adj = adjacencyCache.get(map);
  if (!adj) {
    adj = map.rooms.map(() => [] as RoomId[]);
    for (const [a, b] of map.edges) {
      if (a === b || !adj[a] || !adj[b]) continue; // invalid edges are reported by validateLogicalMap
      if (!adj[a].includes(b)) adj[a].push(b);
      if (!adj[b].includes(a)) adj[b].push(a);
    }
    for (const list of adj) list.sort((x, y) => x - y);
    adjacencyCache.set(map, adj);
  }
  return adj;
}

/** Room-to-room transition counts from `from`; -1 = unreachable. */
export function bfsDistances(adj: readonly (readonly RoomId[])[], from: RoomId): Int32Array {
  const dist = new Int32Array(adj.length).fill(-1);
  if (from < 0 || from >= adj.length) return dist;
  const queue = [from];
  dist[from] = 0;
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head]!;
    for (const v of adj[u]!) {
      if (dist[v] === -1) {
        dist[v] = dist[u]! + 1;
        queue.push(v);
      }
    }
  }
  return dist;
}

/** All-pairs transition counts. */
export function allPairsDistances(adj: readonly (readonly RoomId[])[]): Int32Array[] {
  return adj.map((_, i) => bfsDistances(adj, i));
}

/** Shortest room path from -> to (inclusive), lowest-id neighbours first; null if unreachable. */
export function shortestPath(adj: readonly (readonly RoomId[])[], from: RoomId, to: RoomId): RoomId[] | null {
  const prev = new Int32Array(adj.length).fill(-2);
  prev[from] = -1;
  const queue = [from];
  for (let head = 0; head < queue.length && prev[to] === -2; head++) {
    const u = queue[head]!;
    for (const v of adj[u]!) {
      if (prev[v] === -2) {
        prev[v] = u;
        queue.push(v);
      }
    }
  }
  if (prev[to] === -2) return null;
  const path: RoomId[] = [];
  for (let r = to; r !== -1; r = prev[r]!) path.push(r);
  return path.reverse();
}
