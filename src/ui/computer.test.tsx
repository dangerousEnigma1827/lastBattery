import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { bruteForceBest } from '../core/testing/helpers';
import { EXAMPLE_MAP, exampleFacts } from '../core/example';
import { initialState, step } from '../core/rules';
import { ShipsComputer } from './Computer';

describe("The DP Approach explainer: every number comes from the solver", () => {
  const f = exampleFacts();

  it('the example teaches what it claims: going to the nearest crew first lowers the best result', () => {
    expect(f.best.rescued).toBe(3);
    expect(f.atStart.rescued).toBe(f.best.rescued);
    expect(f.afterMedbay!.rescued).toBeLessThan(f.atStart.rescued);
    expect(f.afterBestFirst!.rescued).toBe(f.atStart.rescued);
    // Independent check with the rules-only exhaustive search.
    const s0 = initialState(EXAMPLE_MAP);
    const med = step(EXAMPLE_MAP, s0, { kind: 'enter', to: 1 });
    expect(med.ok && bruteForceBest(EXAMPLE_MAP, med.state)!.rescued).toBe(f.afterMedbay!.rescued);
    expect(bruteForceBest(EXAMPLE_MAP)!.rescued).toBe(f.best.rescued);
    // "No longer enough battery to collect the Laboratory pair and still reach the pod."
    if (med.ok) {
      let s = med.state;
      for (const a of [{ kind: 'enter', to: 0 }, { kind: 'enter', to: 2 }, { kind: 'rescue', astronaut: 1 }, { kind: 'rescue', astronaut: 2 }] as const) {
        const r = step(EXAMPLE_MAP, s, a); expect(r.ok).toBe(true); if (r.ok) s = r.state;
      }
      expect(s.battery).toBeLessThan(3); // Lab -> Cryo -> Medbay -> Pod needs 3 entries
    }
  });

  it('renders the computed numbers and the formulation, visible without any extra click', () => {
    const html = renderToStaticMarkup(<ShipsComputer onBack={() => {}} />).replace(/<!-- -->/g, '');
    expect(html).toContain(`<b>${f.exp.statesReached}</b>`);
    expect(html).toContain(`<b>${f.best.rescued} rescued</b>`);
    expect(html).toContain(`drops to <b>${f.afterMedbay!.rescued}</b>`);
    expect(html).toContain('optimal substructure');
    // The formulation is always on screen (no <details>, no button).
    for (const t of ['dp[room][R]', 'dp[Cryo Bay][∅] = 0', 'max |R| with dp[Escape Pod][R] ≤ B', 'BFS', 'V × ∏(cᵣ + 1)']) expect(html).toContain(t);
    expect(html).not.toContain('<details');
    expect(html).not.toContain('For CS students');
    // The simulation (the live DP table) is part of the screen itself.
    expect(html).toContain('class="dpsim');
    expect(html).toContain(`of ${f.exp.statesReached} states settled`);
  });
});

describe('mission briefing: the DP for the map you are about to play', () => {
  it('shows this map’s real table size, answer and formulation, before every run', async () => {
    const { Briefing } = await import('./Briefing');
    const { GameSession } = await import('../game/session');
    const { generateMap } = await import('../gen/generate');
    const { mapTrace } = await import('../core/dpTrace');
    const { popcount } = await import('../core/solver');
    for (const seed of [11n, 12n, 13n]) {
      const g = generateMap(seed, 'normal');
      const t = mapTrace(g.logical);
      const html = renderToStaticMarkup(<Briefing session={new GameSession(g)} onStart={() => {}} onMainMenu={() => {}} />).replace(/<!-- -->/g, '');
      expect(html).toContain(`of ${t.order.length.toLocaleString('en-US')} states settled`);
      expect(html).toContain(`<b>${popcount(t.answer!.mask)} of ${g.logical.astronauts.length}</b>`);
      expect(html).toContain(`<b>${g.solution.remaining}</b> battery left`);
      expect(html).toContain('dp[room][R]');
      expect(popcount(t.answer!.mask)).toBe(g.solution.rescued);
    }
  });
});
