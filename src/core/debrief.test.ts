import { describe, expect, it } from 'vitest';
import { runBot, BOT_STRATEGIES } from './bots';
import { analyseRun, debrief, insights, outlookFrom } from './debrief';
import { Rng } from './rng';
import { initialState, step, type Action, type RunState } from './rules';
import { solve } from './solver';
import { bruteForceBest, fixture, randomMap } from './testing/helpers';
import type { LogicalMap } from './types';
import { generateMap } from '../gen/generate';
import { DIFFICULTIES } from '../gen/difficulty';

/** A random legal run: random actions until escaped, stuck, or `max` actions. */
function randomRun(m: LogicalMap, rng: Rng, max = 30): Action[] {
  const actions: Action[] = [];
  let s: RunState = initialState(m);
  for (let i = 0; i < max && !s.escaped; i++) {
    const options: Action[] = [
      ...m.rooms.map((r) => ({ kind: 'enter', to: r.id }) as Action),
      ...m.astronauts.map((a) => ({ kind: 'rescue', astronaut: a.id }) as Action),
    ];
    if (rng.below(6) === 0) options.push({ kind: 'activatePod' });
    const legal = options.filter((a) => step(m, s, a).ok);
    if (!legal.length) break;
    const a = legal[rng.below(legal.length)]!;
    const r = step(m, s, a);
    if (!r.ok) break;
    s = r.state;
    actions.push(a);
  }
  return actions;
}

describe('outlookFrom: the DP from any mid-run state', () => {
  it('equals an exhaustive rules-only search at every step of 300 random runs on small maps', () => {
    const rng = new Rng(77n);
    let compared = 0;
    for (let t = 0; t < 300; t++) {
      const m = randomMap(rng, { maxRooms: 6, maxAstronauts: 5, maxExtra: 7, slackBelow: 1 });
      if (!bruteForceBest(m)) continue;
      for (const st of analyseRun(m, randomRun(m, rng, 14))) {
        expect(st.outlook, `run ${t} step ${st.index}`).toEqual(bruteForceBest(m, st.state));
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(1500);
  });

  it('at the start equals the solver on 150 generated maps', () => {
    for (let i = 0; i < 150; i++) {
      const m = generateMap(BigInt(9000 + i), DIFFICULTIES[i % 3]!);
      expect(outlookFrom(m.logical, initialState(m.logical))).toEqual({ rescued: m.solution.rescued, remaining: m.solution.remaining });
    }
  });
});

describe('debrief', () => {
  const maps = Array.from({ length: 90 }, (_, i) => generateMap(BigInt(12_000 + i), DIFFICULTIES[i % 3]!));

  it('the optimal route is recognised: 3 stars, no costly step, outlook never drops', () => {
    for (const m of maps) {
      const d = debrief(m.logical, m.solution, m.solution.actions);
      expect(d.optimal).toBe(true);
      expect(d.stars).toBe(3);
      expect(d.costly).toEqual([]);
      expect(d.podLostAt).toBeNull();
      for (const s of d.best.steps) expect(s.outlook).toEqual({ rescued: m.solution.rescued, remaining: m.solution.remaining });
    }
  });

  it('bot and random runs: outlook never rises, costly steps are exactly its drops, totals match the rules', () => {
    const rng = new Rng(3n);
    for (const m of maps) {
      const runs = [...BOT_STRATEGIES.map((b) => runBot(m.logical, b).actions), randomRun(m.logical, rng, 40)];
      for (const actions of runs) {
        const d = debrief(m.logical, m.solution, actions);
        const steps = d.you.steps;
        let drops = 0;
        for (let i = 1; i < steps.length; i++) {
          const a = steps[i - 1]!.outlook?.rescued ?? null, b = steps[i]!.outlook?.rescued ?? null;
          if (a !== null && b !== null) expect(b).toBeLessThanOrEqual(a);
          if (a === null) expect(b).toBeNull(); // once out of reach, always out of reach
          if (a !== null && (b === null || b < a)) drops++;
        }
        expect(d.costly.length).toBe(drops);
        const last = steps[steps.length - 1]!.state;
        expect(d.you.rescued).toBe(last.rescues);
        expect(d.you.spent).toBe(last.transitions + last.rescues); // the confirmed battery formula
        expect(d.you.remaining).toBe(m.logical.battery - d.you.spent);
        if (d.you.escaped) {
          expect(steps[steps.length - 1]!.outlook!.rescued).toBe(d.you.rescued);
          expect(d.stars).toBe(d.optimal ? 3 : d.you.rescued >= m.solution.rescued - 1 ? 2 : 1);
          // Every rescue you didn't get is accounted for by exactly the drops.
          const lost = d.costly.reduce((n, c) => n + (c.before - (c.after ?? c.before)), 0);
          expect(m.solution.rescued - d.you.rescued).toBe(lost);
        } else expect(d.stars).toBe(0);
        expect(d.rooms.reduce((n, r) => n + r.you, 0)).toBe(d.you.rescued);
        expect(d.rooms.reduce((n, r) => n + r.best, 0)).toBe(m.solution.rescued);
      }
    }
  });

  it('rejects a run the rules would not allow', () => {
    const m = maps[0]!;
    expect(() => debrief(m.logical, m.solution, [{ kind: 'activatePod' }])).toThrow(/not allowed/);
  });
});

describe('insights: every sentence comes from the numbers', () => {
  // A line of rooms: 0 - 1 - 2 (pod). Two astronauts in room 1, one in room 0. Battery 5.
  const m = fixture({ rooms: 3, edges: [[0, 1], [1, 2]], pod: 2, astronauts: [1, 1, 0], battery: 5 });
  const sol = solve(m);
  const name = (r: number) => ['Cryo Bay', 'Medbay', 'Escape Pod'][r]!;

  it('the optimum: 3 rescued, 0 left (2 entries + 3 rescues)', () => {
    expect([sol.rescued, sol.remaining]).toEqual([3, 0]);
    const t = insights(debrief(m, sol, sol.actions), name).map((i) => i.text);
    expect(t[0]).toBe('You matched the optimal result: 3 astronauts rescued with 0 battery left.');
    expect(t[t.length - 1]).toMatch(/compared \d+ possible situations/);
  });

  it('names the decision that cost rescues, and where the best route rescued more', () => {
    const run: Action[] = [{ kind: 'enter', to: 1 }, { kind: 'rescue', astronaut: 0 }, { kind: 'rescue', astronaut: 1 }, { kind: 'enter', to: 2 }, { kind: 'activatePod' }];
    const d = debrief(m, sol, run);
    expect(d.stars).toBe(2);
    expect(d.costly.map((c) => [c.index, c.before, c.after])).toEqual([[1, 3, 2]]);
    const t = insights(d, name).map((i) => i.text);
    expect(insights(d, name)[1]!.step).toBe(1); // the costly insight links to its step
    expect(t[0]).toBe('You escaped with 2 astronauts; the maximum achievable on this map is 3 astronauts with 0 battery left.');
    expect(t[1]).toBe('Entering Medbay (step 1) lowered the maximum achievable from 3 to 2 rescues.');
    expect(t[2]).toBe('The optimal route (DP) rescued 1 in Cryo Bay, where you rescued nobody.');
  });

  it('finds where the routes split; swapping interchangeable crew in one room is not a split', () => {
    expect(debrief(m, sol, sol.actions).divergedAt).toBeNull();
    // The optimum rescues in Cryo Bay first; entering Medbay first splits at step 1.
    expect(sol.actions[0]).toEqual({ kind: 'rescue', astronaut: 2 });
    expect(debrief(m, sol, [{ kind: 'enter', to: 1 }]).divergedAt).toBe(1);
    // Same moves with the two Medbay crew rescued in the other order: no split.
    const swapped = sol.actions.map((a) => (a.kind === 'rescue' && a.astronaut !== 2 ? { kind: 'rescue' as const, astronaut: 1 - a.astronaut } : a));
    expect(swapped).not.toEqual(sol.actions);
    expect(debrief(m, sol, swapped).divergedAt).toBeNull();
    // Stopping early is a split at the first step you didn't take.
    expect(debrief(m, sol, sol.actions.slice(0, 2)).divergedAt).toBe(3);
  });

  it('launching early and losing the pod are reported as such', () => {
    const early: Action[] = [{ kind: 'enter', to: 1 }, { kind: 'enter', to: 2 }, { kind: 'activatePod' }];
    const te = insights(debrief(m, sol, early), name).map((i) => i.text);
    expect(te).toContain('Entering Medbay (step 1) lowered the maximum achievable from 3 to 2 rescues.');
    // Entering the pod room first leaves battery for only one more round trip: two separate drops.
    expect(te).toContain('Entering Escape Pod (step 2) lowered the maximum achievable from 2 to 1 rescue.');
    expect(te).toContain('You launched while 1 more astronaut could still have been saved.');
    // Rescue in Cryo (4 left), then pace Medbay <-> Cryo: back in Cryo with 0 battery, the pod (2 away) is lost.
    const lost: Action[] = [{ kind: 'rescue', astronaut: 2 }, { kind: 'enter', to: 1 }, { kind: 'enter', to: 0 }, { kind: 'enter', to: 1 }, { kind: 'enter', to: 0 }];
    const dl = debrief(m, sol, lost);
    expect(dl.podLostAt).toBe(5);
    const tl = insights(dl, name).map((i) => i.text);
    expect(tl).toContain('Entering Cryo Bay (step 5) put the escape pod out of reach.');
    expect(tl[0]).toBe("You rescued 1 astronaut but didn't reach the escape pod; the maximum achievable on this map is 3 astronauts.");
  });
});
