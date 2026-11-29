import { describe, expect, it } from 'vitest';
import {
  batterySpent, initialState, isDepleted, isStranded, MOVE_COST, POD_ACTIVATION_COST, replay, ReplayError,
  RESCUE_COST, step, type Action, type RunState,
} from './rules';
import { Rng } from './rng';
import { fixture, randomMap } from './testing/helpers';

// Line: 0(start) - 1 - 2(pod); astronauts 0,1 in room 1, astronaut 2 in room 0.
const line = (battery: number) =>
  fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 2, astronauts: [1, 1, 0], battery });

const ok = (map: ReturnType<typeof line>, s: RunState, a: Action) => {
  const r = step(map, s, a);
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r;
};

describe('costs', () => {
  it('match the confirmed rule', () => {
    expect(MOVE_COST).toBe(1);
    expect(RESCUE_COST).toBe(1);
    expect(POD_ACTIVATION_COST).toBe(0);
  });
});

describe('entering rooms', () => {
  it('charges exactly 1 per entry into an adjacent room', () => {
    const m = line(5);
    const r = ok(m, initialState(m), { kind: 'enter', to: 1 });
    expect(r.state).toMatchObject({ room: 1, battery: 4, transitions: 1 });
    expect(r.event).toEqual({ kind: 'entered', from: 0, to: 1, cost: 1, battery: 4 });
  });

  it('allows revisits and charges every re-entry', () => {
    const m = line(5);
    const { state } = replay(m, [
      { kind: 'enter', to: 1 }, { kind: 'enter', to: 0 }, { kind: 'enter', to: 1 }, { kind: 'enter', to: 0 },
    ]);
    expect(state).toMatchObject({ room: 0, battery: 1, transitions: 4 });
  });

  it('with exactly 1 battery allows one entry, ending at 0', () => {
    const m = line(1);
    const r = ok(m, initialState(m), { kind: 'enter', to: 1 });
    expect(r.state.battery).toBe(0);
    expect(step(m, r.state, { kind: 'enter', to: 2 })).toEqual({ ok: false, reason: 'no-battery' });
  });

  it('with 0 battery cannot enter any room', () => {
    const m = line(0);
    expect(step(m, initialState(m), { kind: 'enter', to: 1 })).toEqual({ ok: false, reason: 'no-battery' });
  });

  it.each<[string, number, string]>([
    ['the same room', 0, 'same-room'],
    ['a non-adjacent room', 2, 'not-adjacent'],
    ['a missing room', 9, 'not-a-room'],
    ['a negative room', -1, 'not-a-room'],
    ['a fractional room', 0.5, 'not-a-room'],
  ])('rejects entering %s without charging', (_n, to, reason) => {
    const m = line(5);
    const s = initialState(m);
    expect(step(m, s, { kind: 'enter', to })).toEqual({ ok: false, reason });
    expect(s.battery).toBe(5);
  });
});

describe('rescuing astronauts', () => {
  it('charges exactly 1 per astronaut, independently, and records the bit', () => {
    const m = line(5);
    let s = ok(m, initialState(m), { kind: 'enter', to: 1 }).state;
    const r1 = ok(m, s, { kind: 'rescue', astronaut: 1 });
    expect(r1.event).toEqual({ kind: 'rescued', astronaut: 1, room: 1, cost: 1, battery: 3 });
    s = ok(m, r1.state, { kind: 'rescue', astronaut: 0 }).state;
    expect(s).toMatchObject({ battery: 2, rescued: 0b011, rescues: 2 });
  });

  it('lets the player rescue only some astronauts in a room', () => {
    const m = line(3);
    const { state } = replay(m, [
      { kind: 'enter', to: 1 }, { kind: 'rescue', astronaut: 0 }, { kind: 'enter', to: 2 }, { kind: 'activatePod' },
    ]);
    expect(state).toMatchObject({ escaped: true, rescued: 0b001, battery: 0 });
  });

  it('cannot rescue the same astronaut twice', () => {
    const m = line(5);
    const s = replay(m, [{ kind: 'rescue', astronaut: 2 }]).state;
    expect(step(m, s, { kind: 'rescue', astronaut: 2 })).toEqual({ ok: false, reason: 'already-rescued' });
  });

  it.each<[string, number, string]>([
    ['an astronaut in another room', 0, 'astronaut-elsewhere'],
    ['an unknown astronaut', 7, 'unknown-astronaut'],
    ['a negative id', -1, 'unknown-astronaut'],
  ])('rejects rescuing %s', (_n, astronaut, reason) => {
    const m = line(5);
    expect(step(m, initialState(m), { kind: 'rescue', astronaut })).toEqual({ ok: false, reason });
  });

  it('needs at least 1 battery', () => {
    const m = line(0);
    expect(step(m, initialState(m), { kind: 'rescue', astronaut: 2 })).toEqual({ ok: false, reason: 'no-battery' });
  });
});

describe('escape pod', () => {
  it('activation costs 0 and only works in the pod room', () => {
    const m = line(2);
    const s0 = initialState(m);
    expect(step(m, s0, { kind: 'activatePod' })).toEqual({ ok: false, reason: 'not-in-pod-room' });
    const s = replay(m, [{ kind: 'enter', to: 1 }, { kind: 'enter', to: 2 }]).state;
    expect(s.battery).toBe(0);
    const r = ok(m, s, { kind: 'activatePod' });
    expect(r.state).toMatchObject({ escaped: true, battery: 0 });
    expect(r.event).toEqual({ kind: 'escaped', room: 2, battery: 0 });
  });

  it('passing through the pod room does not end the run', () => {
    const m = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 1, battery: 5 });
    const s = replay(m, [{ kind: 'enter', to: 1 }, { kind: 'enter', to: 2 }, { kind: 'enter', to: 1 }]).state;
    expect(s).toMatchObject({ escaped: false, room: 1, battery: 2 });
  });

  it('accepts no actions after escaping', () => {
    const m = line(5);
    const s = replay(m, [{ kind: 'enter', to: 1 }, { kind: 'enter', to: 2 }, { kind: 'activatePod' }]).state;
    for (const a of [{ kind: 'enter', to: 1 }, { kind: 'rescue', astronaut: 0 }, { kind: 'activatePod' }] as Action[]) {
      expect(step(m, s, a)).toEqual({ ok: false, reason: 'already-escaped' });
    }
  });
});

describe('replay', () => {
  it('reports the first illegal action', () => {
    const m = line(5);
    try {
      replay(m, [{ kind: 'enter', to: 1 }, { kind: 'enter', to: 1 }]);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ReplayError);
      expect((e as ReplayError).index).toBe(1);
      expect((e as ReplayError).reason).toBe('same-room');
    }
  });

  it('never mutates the input state', () => {
    const m = line(5);
    const s = initialState(m);
    const copy = { ...s };
    step(m, s, { kind: 'enter', to: 1 });
    expect(s).toEqual(copy);
  });
});

describe('stranded detection', () => {
  it('is stranded only when the pod is out of reach', () => {
    const m = line(5);
    const at = (room: number, battery: number): RunState => ({ ...initialState(m), room, battery });
    expect(isStranded(m, at(0, 2))).toBe(false); // exactly enough
    expect(isStranded(m, at(0, 1))).toBe(true);
    expect(isStranded(m, at(2, 0))).toBe(false); // in the pod room: launch is free
    expect(isStranded(m, { ...at(0, 0), escaped: true })).toBe(false);
    // Game over needs both: out of reach AND nothing left to spend.
    expect(isDepleted(m, at(0, 1))).toBe(false);
    expect(isDepleted(m, at(0, 0))).toBe(true);
    expect(isDepleted(m, at(2, 0))).toBe(false);
  });
});

describe('battery invariant on random play', () => {
  it('battery spent always equals transitions + rescues, and battery never goes negative', () => {
    const rng = new Rng(2024n);
    for (let t = 0; t < 300; t++) {
      const m = randomMap(rng, { maxRooms: 7, maxAstronauts: 6, maxExtra: 8 });
      let s = initialState(m);
      for (let i = 0; i < 40; i++) {
        const options: Action[] = [
          ...m.rooms.map((r) => ({ kind: 'enter', to: r.id }) as Action),
          ...m.astronauts.map((a) => ({ kind: 'rescue', astronaut: a.id }) as Action),
          { kind: 'activatePod' },
        ];
        const r = step(m, s, options[rng.below(options.length)]!);
        if (r.ok) s = r.state;
        expect(s.battery).toBeGreaterThanOrEqual(0);
        expect(m.battery - s.battery).toBe(batterySpent(s));
      }
    }
  });
});
