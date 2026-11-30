import { describe, expect, it } from 'vitest';
import { astronautsByRoom } from './map';
import { analyseRun, outlookFrom } from './debrief';
import { adjacency } from './graph';
import { bestMove, dpTrace, mapTrace, maskBits, maskInWords, saveablePerRoom, traceFrom } from './dpTrace';
import { Rng } from './rng';
import { initialState, replay, step, type Action, type RunState } from './rules';
import { canonicalMask, explore, INF, popcount, solve } from './solver';
import { randomMap } from './testing/helpers';
import type { LogicalMap } from './types';
import { generateMap } from '../gen/generate';
import { DIFFICULTIES } from '../gen/difficulty';

/** Independent reference: least battery to reach every (room, named mask), by rules.step alone. */
function bruteCosts(m: LogicalMap): Map<string, number> {
  const cost = new Map<string, number>();
  const start = initialState(m);
  const key = (s: RunState) => `${s.room}|${s.rescued}`;
  cost.set(key(start), 0);
  let frontier: RunState[] = [start];
  for (let d = 1; frontier.length; d++) {
    const next: RunState[] = [];
    for (const s of frontier) {
      const acts: Action[] = [...m.rooms.map((r) => ({ kind: 'enter', to: r.id }) as Action), ...m.astronauts.map((a) => ({ kind: 'rescue', astronaut: a.id }) as Action)];
      for (const a of acts) {
        const r = step(m, s, a);
        if (!r.ok || cost.has(key(r.state))) continue;
        cost.set(key(r.state), d);
        next.push(r.state);
      }
    }
    frontier = next;
  }
  return cost;
}

const small = (() => { const rng = new Rng(4242n); return Array.from({ length: 250 }, () => randomMap(rng, { maxRooms: 6, maxAstronauts: 5, maxExtra: 7, slackBelow: 1 })); })();

describe('dp[room][R]: the table', () => {
  it('every dp value equals the least battery found by an exhaustive rules-only search (250 small maps)', () => {
    let compared = 0;
    for (const m of small) {
      const exp = explore(m);
      const brute = bruteCosts(m);
      for (let mask = 0; mask < 1 << exp.K; mask++) {
        if (canonicalMask(m, mask) !== mask) continue;
        for (let room = 0; room < exp.V; room++) {
          const dp = exp.dp[mask * exp.V + room]!;
          const b = brute.get(`${room}|${mask}`);
          if (b === undefined) { if (dp !== INF) expect(dp).toBeGreaterThan(m.battery); continue; } // beyond the battery
          expect(dp, `room ${room} mask ${mask}`).toBe(b);
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(3000);
  });

  it('BFS settles states in non-decreasing dp order, each one step from its parent by a legal transition', () => {
    for (const m of small.slice(0, 120)) {
      const exp = explore(m), t = dpTrace(exp, m.battery);
      const adj = adjacency(m), byRoom = astronautsByRoom(m);
      expect(t.order[0]).toEqual({ room: m.start, mask: 0, value: 0 }); // dp[start][empty] = 0
      for (let i = 1; i < t.order.length; i++) {
        const s = t.order[i]!;
        expect(s.value).toBeGreaterThanOrEqual(t.order[i - 1]!.value);
        const p = exp.parent[s.mask * exp.V + s.room]!;
        const pm = Math.floor(p / exp.V), pr = p - pm * exp.V;
        expect(exp.dp[p]! + 1).toBe(s.value); // every transition costs exactly 1
        if (pm === s.mask) expect(adj[pr]).toContain(s.room); // movement: (u, R) -> (v, R)
        else { // rescue: (u, R) -> (u, R + {a}), a in u
          expect(pr).toBe(s.room);
          const diff = s.mask ^ pm;
          expect(popcount(diff)).toBe(1);
          expect(s.mask & diff).toBe(diff);
          expect(byRoom[s.room]).toContain(31 - Math.clz32(diff));
        }
      }
      expect(t.order.length).toBe(exp.statesReached);
    }
  });

  it('the answer is max |R| with dp[pod][R] <= B, and the path read through parents is the solver route', () => {
    for (let i = 0; i < 60; i++) {
      const g = generateMap(BigInt(81_000 + i), DIFFICULTIES[i % 3]!);
      const m = g.logical, t = mapTrace(m), sol = solve(m);
      expect(popcount(t.answer!.mask)).toBe(sol.rescued);
      expect(t.answer!.value).toBe(sol.spent);
      expect(t.answer!.value).toBeLessThanOrEqual(m.battery);
      // No rescued set larger than the answer fits the budget at the pod.
      for (const row of t.rows) if (popcount(row) > sol.rescued) {
        const d = t.exp.dp[row * t.exp.V + m.pod]!;
        expect(d === INF || d > m.battery).toBe(true);
      }
      const actions = t.path.slice(1).map((s) => s.action!);
      expect(actions).toEqual(sol.actions.slice(0, -1)); // the same route, launch aside
      const { state } = replay(m, [...actions, { kind: 'activatePod' }]); // and it is playable
      expect(state.rescues).toBe(sol.rescued);
      t.path.forEach((s, k) => expect(s.value).toBe(k)); // one battery per step
    }
  });

  it('rows are the rescued sets reached, smallest first; notation helpers', () => {
    const m = generateMap(81_500n, 'normal').logical, t = mapTrace(m);
    for (let i = 1; i < t.rows.length; i++) expect(popcount(t.rows[i]!)).toBeGreaterThanOrEqual(popcount(t.rows[i - 1]!));
    expect(t.rows[0]).toBe(0);
    expect(maskBits(5, 4)).toBe('0101');
    expect(maskInWords(m, 0, String)).toBe('nobody');
  });
});

describe('the DP from mid-run states', () => {
  const runs = (() => {
    const rng = new Rng(99n);
    return small.slice(0, 150).map((m) => {
      const actions: Action[] = [];
      let s = initialState(m);
      for (let i = 0; i < 10; i++) {
        const opts: Action[] = [...m.rooms.map((r) => ({ kind: 'enter', to: r.id }) as Action), ...m.astronauts.map((a) => ({ kind: 'rescue', astronaut: a.id }) as Action)].filter((a) => step(m, s, a).ok);
        if (!opts.length) break;
        const a = opts[rng.below(opts.length)]!;
        const r = step(m, s, a); if (!r.ok) break;
        s = r.state; actions.push(a);
      }
      return { m, actions };
    });
  })();

  it('the best move keeps the best result reachable (optimal substructure), at every state of 150 random runs', () => {
    let checked = 0;
    for (const { m, actions } of runs) {
      for (const st of analyseRun(m, actions)) {
        const mv = bestMove(m, st.state);
        if (st.outlook === null || st.state.escaped) { expect(mv).toBeNull(); continue; }
        expect(mv).not.toBeNull();
        const r = step(m, st.state, mv!);
        expect(r.ok).toBe(true);
        if (r.ok) expect(outlookFrom(m, r.state)).toEqual(st.outlook); // nothing lost
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(400);
  });

  it('traceFrom starts at the player’s state with dp = 0, and its answer is the "still possible" outlook', () => {
    for (const { m, actions } of runs.slice(0, 80)) {
      for (const st of analyseRun(m, actions)) {
        if (st.state.escaped) continue;
        const t = traceFrom(m, st.state);
        expect(t.order[0]).toEqual({ room: st.state.room, mask: canonicalMask(m, st.state.rescued), value: 0 });
        if (st.outlook) expect(popcount(t.answer!.mask)).toBe(st.outlook.rescued);
        else expect(t.answer).toBeNull();
      }
    }
  });

  it('crew still saveable per room match an exhaustive search over every escape', () => {
    for (const { m, actions } of runs.slice(0, 100)) {
      const st = analyseRun(m, actions).at(-1)!.state;
      const got = saveablePerRoom(m, st);
      // Reference: every escape reachable from st by rules.step (any order, any revisit).
      const best = m.rooms.map(() => 0);
      const byRoom = astronautsByRoom(m);
      const seen = new Set<string>();
      const visit = (s: RunState) => {
        const k = `${s.room}|${s.rescued}|${s.battery}`; if (seen.has(k)) return; seen.add(k);
        if (s.room === m.pod) m.rooms.forEach((_, r) => { best[r] = Math.max(best[r]!, byRoom[r]!.filter((a) => s.rescued & (1 << a)).length); });
        for (const a of [...m.rooms.map((r) => ({ kind: 'enter', to: r.id }) as Action), ...m.astronauts.map((x) => ({ kind: 'rescue', astronaut: x.id }) as Action)]) {
          const r = step(m, s, a); if (r.ok) visit(r.state);
        }
      };
      visit(st);
      if (st.battery >= 0 && seen.size && best.some((v, r) => v > 0 || r === 0)) {
        const reachable = [...seen].some((k) => k.startsWith(`${m.pod}|`));
        if (reachable) expect(got).toEqual(best);
      }
    }
  });
});

describe('decisions explained', () => {
  it('for every costly decision of bot runs: real cost, the drop, and a best move that keeps everything (90 maps)', async () => {
    const { runBot, BOT_STRATEGIES } = await import('./bots');
    const { debrief } = await import('./debrief');
    const { explainDecision } = await import('./dpTrace');
    let n = 0;
    for (let i = 0; i < 90; i++) {
      const g = generateMap(BigInt(83_000 + i), DIFFICULTIES[i % 3]!);
      for (const s of BOT_STRATEGIES) {
        const d = debrief(g.logical, g.solution, runBot(g.logical, s).actions);
        for (const c of d.costly) {
          const e = explainDecision(g.logical, d.you.steps, c.index);
          expect(e.achievableBefore).toBe(c.before);
          expect(e.achievableAfter).toBe(c.after);
          expect(e.spent).toBe(e.yours.kind === 'activatePod' ? 0 : 1);
          expect(e.best).not.toBeNull();
          expect(e.bestAfter).toBe(e.achievableBefore); // optimal substructure: the best move loses nothing
          expect(popcount(e.trace.answer!.mask)).toBe(e.achievableBefore); // the search from that state agrees
          expect(e.trace.order[0]!.value).toBe(0);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(50);
  });
});
