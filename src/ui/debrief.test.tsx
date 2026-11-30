import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { runBot } from '../core/bots';
import { debrief } from '../core/debrief';
import { explainDecision } from '../core/dpTrace';
import { GameSession } from '../game/session';
import { followPath, idle, interact } from '../game/testing/autopilot';
import { DIFFICULTIES } from '../gen/difficulty';
import { generateMap, type GeneratedMap } from '../gen/generate';
import { cellOf } from '../gen/geometry';
import { routeLegs } from '../gen/paths';
import { DPAnalysis, type Section } from './DPAnalysis';
import { positionAt, trailLegs, walkedBy } from './replay';

/** Plays an action list in a real session (walking its route), as a player would. */
function play(m: GeneratedMap, actions = runBot(m.logical, 'nearest').actions): GameSession {
  const s = new GameSession(m);
  routeLegs(m.geometry, m.logical, actions).forEach((leg, k) => {
    const cells: [number, number][] = [];
    leg.points.forEach((p, i) => {
      const [x, y] = cellOf(p);
      if (i === 0) { cells.push([x, y]); return; }
      const [px, py] = cellOf(leg.points[i - 1]!);
      const n = Math.max(Math.abs(x - px), Math.abs(y - py));
      for (let q = 1; q <= n; q++) cells.push([px + Math.sign(x - px) * q, py + Math.sign(y - py) * q]);
    });
    followPath(s, cells);
    if (actions[k]!.kind !== 'enter') { idle(s, 30); interact(s); }
  });
  return s;
}

const maps = Array.from({ length: 12 }, (_, i) => generateMap(BigInt(70_100 + i), DIFFICULTIES[i % 3]!));

describe('replay model', () => {
  it('splits the recorded walk into one continuous leg per action', () => {
    for (const m of maps.slice(0, 6)) {
      const s = play(m);
      const legs = trailLegs(s.trail, s.actions.length);
      expect(legs.length).toBe(s.actions.length);
      for (let i = 1; i < legs.length; i++) expect(legs[i]![0]).toEqual(legs[i - 1]![legs[i - 1]!.length - 1]); // continuous
      // Each leg ends where its action happened (the first sample after it).
      legs.forEach((leg, i) => {
        const at = s.trail.find((p) => p.step === i + 1);
        if (at) expect(leg[leg.length - 1]).toEqual({ x: at.x, y: at.y });
      });
    }
  });

  it('positions are clamped to the route and follow it in order', () => {
    const legs = [[{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 10, y: 0 }, { x: 10, y: 20 }]];
    expect(positionAt(legs, -1, { x: 9, y: 9 })).toEqual({ x: 0, y: 0 });
    expect(positionAt(legs, 0.5, { x: 9, y: 9 })).toEqual({ x: 5, y: 0 });
    expect(positionAt(legs, 1.25, { x: 9, y: 9 })).toEqual({ x: 10, y: 5 });
    expect(positionAt(legs, 7, { x: 9, y: 9 })).toEqual({ x: 10, y: 20 });
    expect(walkedBy(legs, 1.5)).toEqual([[{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 10, y: 0 }, { x: 10, y: 10 }]]);
  });
});

const SECTIONS: Section[] = ['outcome', 'routes', 'decisions', 'dp', 'progress'];
/** Every section of the analysis, rendered as it opens (sections mount on first visit). */
const renderAll = (s: GameSession) => SECTIONS.map((sec) =>
  renderToStaticMarkup(<DPAnalysis session={s} onBack={noop} onRestart={noop} onNewGame={noop} onMainMenu={noop} initialSection={sec} />)).join('');
const noop = () => {};

describe('Dynamic Programming Analysis shows exactly the analysis', () => {
  it('outcome, decisions and the DP come from debrief() for real played runs', () => {
    for (const m of maps.slice(0, 6)) {
      const s = play(m);
      const d = debrief(m.logical, m.solution, s.actions);
      const html = renderAll(s);
      expect(html).toContain('Dynamic Programming Analysis');
      expect(html).toContain(`data-testid="db-you-rescued">${d.you.rescued}<`);
      expect(html).toContain(`data-testid="db-best-rescued">${m.solution.rescued}<`);
      expect(html).toContain(`aria-label="${d.stars} of 3 stars"`);
      // Every costly decision is listed with its real before/after numbers; the first is explained in detail.
      for (const c of d.costly) {
        const row = new RegExp(`data-testid="dec-${c.index}".*?</button>`).exec(html)![0];
        expect(row).toContain(`Step ${c.index}`);
        expect(row).toContain(`<b>${c.before}</b>`);
        expect(row).toContain(c.after === null ? 'pod lost' : `<b class="bad">${c.after}</b>`);
      }
      if (d.costly.length) {
        const e = explainDecision(m.logical, d.you.steps, d.costly[0]!.index);
        expect(html).toContain(`Show step ${e.index} on the route`);
        expect(html).toContain(`<dt>Maximum achievable before</dt><dd>${e.achievableBefore}</dd>`);
        expect(html).toContain(e.achievableAfter === null ? '>pod lost</dd>' : `<dd class="bad">${e.achievableAfter}</dd>`);
        if (e.best) expect(html).toContain(`keeps <b>${e.bestAfter}</b> achievable`);
      }
      if (!d.costly.length) expect(html).toContain('No decision lowered what you could achieve');
      // Routes: the split is named with its real step; the optimal route is labelled as the DP's, and not the only one.
      if (d.divergedAt !== null) expect(html).toContain(`Where the routes split: step ${d.divergedAt}`);
      expect(html).toContain('Optimal Route (DP)');
      expect(html).toContain('More than one optimal route can exist');
      expect(html).not.toMatch(/Best route/);
      // The DP section: the live table, the state in words (not a bit dump), and why the route is optimal.
      expect(html).toContain('class="dpsim compact');
      expect(html).toContain('Why the Optimal Route (DP) is optimal');
      expect(html).toContain('Several routes can tie');
      expect(html).not.toContain('<table');
    }
  });

  it('opens on the outcome with five sections as tabs; only the open one is shown', () => {
    const html = renderToStaticMarkup(<DPAnalysis session={play(maps[1]!)} onBack={noop} onRestart={noop} onNewGame={noop} onMainMenu={noop} />);
    expect((html.match(/role="tab"/g) ?? []).length).toBe(5);
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>.*?Outcome/);
    expect((html.match(/role="tabpanel"/g) ?? []).length).toBe(1);
    // A real circular-arrow restart, with a label people can read.
    expect(html).toContain('Retry this map');
  });

  it('the optimal route itself earns three stars and no costly decisions', () => {
    const m = maps[0]!;
    const s = play(m, m.solution.actions);
    const html = renderAll(s);
    expect(html).toContain('aria-label="3 of 3 stars"');
    expect(html).toContain('You matched the optimal result');
    expect(html).not.toContain('Show step');
    expect(html).toContain('No decision lowered what you could achieve');
    expect(html).toContain('Your route matched the Optimal Route (DP) move for move.');
  });
});
