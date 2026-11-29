import { describe, expect, it } from 'vitest';
import { adjacency, allPairsDistances, bfsDistances, shortestPath } from './graph';
import { astronautCounts, astronautsByRoom, freezeMap, validateLogicalMap } from './map';
import { fixture } from './testing/helpers';
import type { LogicalMap } from './types';

const base = (over: Partial<LogicalMap> = {}): LogicalMap => ({
  seed: 's', version: 0,
  rooms: [{ id: 0, type: 'a' }, { id: 1, type: 'b' }, { id: 2, type: 'c' }],
  edges: [[0, 1], [1, 2]],
  start: 0, pod: 2,
  astronauts: [{ id: 0, room: 1 }],
  battery: 5,
  ...over,
});

describe('validateLogicalMap', () => {
  it('accepts a valid map', () => {
    expect(validateLogicalMap(base())).toEqual([]);
  });

  it.each<[string, Partial<LogicalMap>, RegExp]>([
    ['one room', { rooms: [{ id: 0, type: 'a' }], edges: [], pod: 0 }, /at least 2 rooms/],
    ['bad room ids', { rooms: [{ id: 0, type: 'a' }, { id: 5, type: 'b' }, { id: 2, type: 'c' }] }, /ids must be/],
    ['start = pod', { pod: 0 }, /must be different/],
    ['missing pod', { pod: 9 }, /pod 9 is not a room/],
    ['self-loop', { edges: [[0, 1], [1, 2], [1, 1]] }, /self-loop/],
    ['duplicate edge', { edges: [[0, 1], [1, 0], [1, 2]] }, /duplicate edge/],
    ['edge to missing room', { edges: [[0, 1], [1, 7]] }, /missing room/],
    ['disconnected', { edges: [[0, 1]] }, /not reachable/],
    ['astronaut ids', { astronauts: [{ id: 3, room: 1 }] }, /ids must be/],
    ['astronaut room', { astronauts: [{ id: 0, room: 8 }] }, /missing room/],
    ['negative battery', { battery: -1 }, /non-negative integer/],
    ['fractional battery', { battery: 1.5 }, /non-negative integer/],
    ['too many astronauts', { astronauts: Array.from({ length: 15 }, (_, id) => ({ id, room: 1 })) }, /at most 14/],
  ])('rejects %s', (_name, over, pattern) => {
    expect(validateLogicalMap(base(over)).join('\n')).toMatch(pattern);
  });
});

describe('freezeMap', () => {
  it('deep-freezes the map so nothing can mutate it', () => {
    const m = freezeMap(base());
    expect(Object.isFrozen(m)).toBe(true);
    expect(Object.isFrozen(m.edges[0])).toBe(true);
    expect(Object.isFrozen(m.astronauts[0])).toBe(true);
    expect(() => { (m as { battery: number }).battery = 99; }).toThrow(TypeError);
  });
});

describe('graph helpers', () => {
  const m = fixture({ rooms: 5, edges: [[0, 1], [1, 2], [2, 3], [0, 3], [3, 4]], pod: 4, battery: 0 });

  it('builds sorted, symmetric adjacency', () => {
    expect(adjacency(m)).toEqual([[1, 3], [0, 2], [1, 3], [0, 2, 4], [3]]);
  });

  it('computes BFS transition counts', () => {
    expect([...bfsDistances(adjacency(m), 0)]).toEqual([0, 1, 2, 1, 2]);
    expect([...allPairsDistances(adjacency(m))[4]!]).toEqual([2, 3, 2, 1, 0]);
  });

  it('finds deterministic shortest paths', () => {
    expect(shortestPath(adjacency(m), 1, 3)).toEqual([1, 0, 3]); // 1-0-3 and 1-2-3 tie; lowest id first
    expect(shortestPath(adjacency(m), 2, 2)).toEqual([2]);
  });

  it('groups astronauts per room in id order', () => {
    const a = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 2, astronauts: [1, 0, 1, 1], battery: 0 });
    expect(astronautsByRoom(a)).toEqual([[1], [0, 2, 3], []]);
    expect(astronautCounts(a)).toEqual([1, 3, 0]);
  });
});
