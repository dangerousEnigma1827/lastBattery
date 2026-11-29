// The confirmed corridor & battery rule, checked against your exact examples:
// total battery spent = room-to-room transitions + astronauts rescued; corridors are always free.

import { describe, expect, it } from 'vitest';
import { batterySpent, initialState, step, type RunState } from './rules';
import { fixture } from './testing/helpers';
import { createTracker, CORRIDOR, enterZone, type RoomTracker, type Zone } from './transitions';

// Rooms A=0, B=1, C=2, D=3. A branching corridor joins A, B and C (all pairwise adjacent); C-D direct.
const A = 0, B = 1, C = 2, D = 3;
const map = (battery: number) =>
  fixture({ rooms: 4, edges: [[A, B], [A, C], [B, C], [C, D]], pod: D, astronauts: [B, B], battery });

function walk(battery: number, zones: Zone[]) {
  const m = map(battery);
  let state: RunState = initialState(m);
  let tracker: RoomTracker = createTracker(m);
  const results = zones.map((z) => {
    const r = enterZone(m, state, tracker, z);
    state = r.state;
    tracker = r.tracker;
    return r.kind;
  });
  return { state, tracker, results, spent: m.battery - state.battery };
}

describe('corridor and battery rule (your examples)', () => {
  it('Room A -> corridor -> Room B = 1 battery', () => {
    expect(walk(10, [CORRIDOR, B]).spent).toBe(1);
  });

  it('Room A -> corridor -> Room B -> corridor -> Room C = 2 battery', () => {
    expect(walk(10, [CORRIDOR, B, CORRIDOR, C]).spent).toBe(2);
  });

  it('Room A -> corridor -> Room B -> corridor -> Room A = 2 battery (revisit costs 1)', () => {
    const r = walk(10, [CORRIDOR, B, CORRIDOR, A]);
    expect(r.spent).toBe(2);
    expect(r.state.room).toBe(A);
  });

  it('walking around inside a corridor or a longer corridor route = 0 extra battery', () => {
    const long = Array.from({ length: 500 }, () => CORRIDOR);
    expect(walk(10, long).spent).toBe(0);
    expect(walk(10, [...long, B]).spent).toBe(1); // a long route to B still costs exactly 1
  });

  it('Room A -> corridor -> Room A = 0 (going back into the last room is free)', () => {
    expect(walk(10, [CORRIDOR, A, CORRIDOR, A, CORRIDOR, A]).spent).toBe(0);
  });

  it('walking inside a room is free (feet stay in the same zone)', () => {
    expect(walk(10, [A, A, A, A]).spent).toBe(0);
  });

  it('a branching corridor reaching three rooms: each different room still costs exactly 1', () => {
    expect(walk(10, [CORRIDOR, B, CORRIDOR, C, CORRIDOR, A]).spent).toBe(3);
  });

  it('total spent = transitions + rescues', () => {
    const m = map(10);
    let state = initialState(m);
    let tracker = createTracker(m);
    for (const z of [CORRIDOR, B]) ({ state, tracker } = enterZone(m, state, tracker, z));
    for (const id of [0, 1]) {
      const r = step(m, state, { kind: 'rescue', astronaut: id });
      if (!r.ok) throw new Error(r.reason);
      state = r.state;
    }
    for (const z of [CORRIDOR, C, CORRIDOR, D]) ({ state, tracker } = enterZone(m, state, tracker, z));
    expect(state.transitions).toBe(3);
    expect(state.rescues).toBe(2);
    expect(m.battery - state.battery).toBe(5);
    expect(batterySpent(state)).toBe(5);
  });
});

describe('door threshold behaviour', () => {
  it('jittering across a doorway charges once per real entry, never per jitter', () => {
    // Feet flicker corridor <-> B ten times: only the first step into B is a new room.
    const zones: Zone[] = [];
    for (let i = 0; i < 10; i++) zones.push(CORRIDOR, B);
    expect(walk(10, zones).spent).toBe(1);
  });

  it('corridors never change the last room', () => {
    const r = walk(10, [CORRIDOR, B, CORRIDOR]);
    expect(r.tracker.lastRoom).toBe(B);
    expect(r.tracker.zone).toBe(CORRIDOR);
  });

  it('with 0 battery, entering a different room is blocked but returning to the last room is free', () => {
    const r = walk(1, [CORRIDOR, B, CORRIDOR, C, CORRIDOR, B]);
    expect(r.results).toEqual(['free', 'entered', 'free', 'blocked', 'free', 'free']);
    expect(r.state.battery).toBe(0);
    expect(r.tracker.lastRoom).toBe(B);
  });

  it('a non-adjacent room is blocked and costs nothing', () => {
    const r = walk(10, [CORRIDOR, D]);
    expect(r.results).toEqual(['free', 'blocked']);
    expect(r.spent).toBe(0);
  });
});
