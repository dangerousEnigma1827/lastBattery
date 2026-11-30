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
    // The formulation opens first; the steps and problem size are tabs of the same page (no <details>).
    const plain = html.replace(/<[^>]+>/g, '');
    for (const t of ['dp[room][R]', 'dp[Cryo Bay][∅] = 0', 'max |R| with dp[Escape Pod][R] ≤ B', 'BFS', 'V × ∏(cᵣ + 1)']) expect(plain).toContain(t);
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>.*?The formulation/);
    expect(html).not.toContain('<details');
    expect(html).not.toContain('For CS students');
    // The simulation (the live DP table) is part of the screen itself.
    expect(html).toContain('class="dpsim');
    expect(html).toContain(`of ${f.exp.statesReached} states settled`);
  });
});

describe('mission briefing: the DP for the map you are about to play', () => {
  it('shows the simple formulation with this map’s real names, answer and problem size, and no DP table', async () => {
    const { Briefing } = await import('./Briefing');
    const { GameSession } = await import('../game/session');
    const { generateMap } = await import('../gen/generate');
    const { mapTrace } = await import('../core/dpTrace');
    const { popcount } = await import('../core/solver');
    const { roomLabel } = await import('../game/hud');
    for (const seed of [11n, 12n, 13n]) {
      const g = generateMap(seed, 'normal');
      const L = g.logical, t = mapTrace(L);
      const html = renderToStaticMarkup(<Briefing session={new GameSession(g)} onStart={() => {}} onMainMenu={() => {}} />).replace(/<!-- -->/g, '');
      const plain = html.replace(/<[^>]+>/g, '');
      // The formulation, in plain words, with this ship's start, pod and battery.
      for (const k of ['State', 'Value', 'Start', 'Move', 'Rescue', 'Search', 'Answer']) expect(html).toContain(`<dt class="f-k">${k}</dt>`);
      expect(plain).toContain(`dp[${roomLabel(L.rooms[L.start]!.type)}][∅] = 0`);
      expect(plain).toContain(`max |R| with dp[${roomLabel(L.rooms[L.pod]!.type)}][R] ≤ B`);
      expect(plain).toContain(`For this ship, B = ${L.battery}: ${g.solution.rescued} rescued with ${g.solution.remaining} battery remaining.`);
      expect(popcount(t.answer!.mask)).toBe(g.solution.rescued);
      // Problem size: computed from this map, never hardcoded.
      const V = L.rooms.length, K = L.astronauts.length;
      const counted = V * L.rooms.reduce((p, r) => p * (L.astronauts.filter((a) => a.room === r.id).length + 1), 1);
      expect(html).toContain(`data-testid="states-named">${(V * 2 ** K).toLocaleString('en-US')}<`);
      expect(html).toContain(`data-testid="states-counted">${counted.toLocaleString('en-US')}<`);
      // The animated table and its state list belong to The DP Approach page, not the briefing.
      expect(html).not.toContain('class="dpsim');
      expect(html).not.toContain('states settled');
    }
  });
});
