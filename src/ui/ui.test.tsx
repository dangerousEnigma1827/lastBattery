import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildHud, type HudSnapshot } from '../game/hud';
import { GameSession } from '../game/session';
import { generateMap } from '../gen/generate';
import { Hud } from './Hud';
import { ConfirmDialog, EndScreen, Instructions, MainMenu, PauseMenu } from './screens';

const noop = () => {};
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const testid = (html: string, id: string) => {
  const m = new RegExp(`data-testid="${id}"[^>]*>(.*?)</`).exec(html);
  return m ? text(m[1]!).trim() : null;
};

const m = generateMap(21n, 'normal');
const base = buildHud(new GameSession(m), 'normal', null);

describe('Hud', () => {
  it('shows one crew helmet per astronaut, lit once rescued, and the pod-lost alarm', () => {
    const crew = base.crew.map((_, i) => i < 2);
    const html = renderToStaticMarkup(<Hud h={{ ...base, crew, rescued: 2, podLost: true, objective: 'The escape pod is out of reach. Save who you can.' }} />);
    expect((html.match(/class="helmet saved/g) ?? []).length).toBe(2);
    expect((html.match(/class="helmet aboard/g) ?? []).length).toBe(base.total - 2);
    expect(html).toContain('hud-sign alarm');
  });

  it('shows exactly the snapshot numbers', () => {
    const h: HudSnapshot = { ...base, battery: 7, rescued: 3, remaining: base.total - 3 };
    const html = renderToStaticMarkup(<Hud h={h} />);
    expect(testid(html, 'battery')).toBe('7');
    expect(testid(html, 'rescued')).toBe('3');
    expect(testid(html, 'remaining')).toBe(String(base.total - 3));
    expect(html).toContain(`aria-valuenow="7"`);
    expect(html).toContain(`aria-valuemax="${base.maxBattery}"`);
    expect((html.match(/class="seg on( reserved)?"/g) ?? []).length).toBe(7);
    expect((html.match(/class="seg( reserved)?"/g) ?? []).length).toBe(base.maxBattery - 7);
    expect(testid(html, 'objective')).toBe(base.objective);
  });

  it('flags low battery with text and an icon, not colour alone', () => {
    const html = renderToStaticMarkup(<Hud h={{ ...base, battery: 1, lowBattery: true }} />);
    expect(text(html)).toContain('Low battery');
    expect(html).toMatch(/bp-low[^>]*><svg class="icon/); // an icon with the words, not colour alone
    expect(renderToStaticMarkup(<Hud h={base} />)).not.toContain('Low battery');
  });

  it('distinguishes a room-entry deduction from a rescue deduction', () => {
    expect(text(renderToStaticMarkup(<Hud h={{ ...base, lastDeduction: { id: 1, kind: 'move' } }} />))).toContain('−1 room entry');
    expect(text(renderToStaticMarkup(<Hud h={{ ...base, lastDeduction: { id: 2, kind: 'rescue' } }} />))).toContain('−1 rescue');
  });

  it('shows the prompt, and an unaffordable one without the E key', () => {
    const ok = renderToStaticMarkup(<Hud h={{ ...base, prompt: { kind: 'rescue', text: 'Rescue this astronaut', enabled: true, cost: 1 } }} />);
    expect(testid(ok, 'prompt')).toBe('Enter');
    expect(text(ok)).toContain('Rescue this astronaut');
    expect(text(ok)).toContain('−1');
    const no = renderToStaticMarkup(<Hud h={{ ...base, prompt: { kind: 'rescue', text: 'Battery empty: no power to beam them out', enabled: false, cost: 1 } }} />);
    expect(no).toContain('prompt rescue disabled');
    expect(no).not.toContain('keycap orange');
  });
});

describe('screens', () => {
  it('main menu offers New Game, instructions and all three difficulties with the current one selected', () => {
    const html = renderToStaticMarkup(<MainMenu difficulty="hard" onDifficulty={noop} onNewGame={noop} onInstructions={noop} />);
    for (const t of ['New game', 'How to play', 'Easy', 'Normal', 'Hard']) expect(text(html)).toContain(t);
    expect((html.match(/type="radio"/g) ?? []).length).toBe(3);
    const radios = html.match(/<input type="radio"[^>]*>/g)!;
    expect(radios.filter((r) => r.includes('checked=""'))).toEqual([expect.stringContaining('value="hard"')]);
  });

  it('instructions state the exact battery rules', () => {
    const t = text(renderToStaticMarkup(<Instructions onBack={noop} />));
    expect(t).toContain('Entering a different room costs 1');
    expect(t).toContain('Rescuing an astronaut costs 1');
    expect(t).toContain('corridors is free');
  });

  it('pause menu has resume, restart, instructions and main menu', () => {
    const t = text(renderToStaticMarkup(<PauseMenu seedCode="LB-1" onResume={noop} onRestart={noop} onMainMenu={noop} onInstructions={noop} />));
    for (const b of ['Resume', 'Restart map', 'How to play', 'Main menu']) expect(t).toContain(b);
  });

  it('confirm dialogs explain the consequence', () => {
    expect(text(renderToStaticMarkup(<ConfirmDialog action="restart" onConfirm={noop} onCancel={noop} />))).toContain('Restart this map?');
    expect(text(renderToStaticMarkup(<ConfirmDialog action="mainMenu" onConfirm={noop} onCancel={noop} />))).toContain('This run will be lost.');
  });

  it('end screens report the real numbers and compare with the best possible', () => {
    const h: HudSnapshot = { ...base, status: 'escaped', battery: 2, rescued: 4, remaining: base.total - 4, transitions: base.maxBattery - 6 };
    const won = renderToStaticMarkup(<EndScreen outcome="victory" stats={{ hud: h, bestRescued: 6, bestRemaining: 0 }} onRestart={noop} onNewGame={noop} onMainMenu={noop} />);
    expect(text(won)).toContain('You escaped!');
    expect(testid(won, 'end-rescued')).toBe(`4 / ${base.total}`);
    expect(testid(won, 'end-used')).toBe(String(base.maxBattery - 2));
    expect(testid(won, 'end-left')).toBe('2');
    expect(testid(won, 'end-best')).toBe('Best possible on this map: 6 rescued with 0 battery left.');

    const best = renderToStaticMarkup(<EndScreen outcome="victory" stats={{ hud: h, bestRescued: 4, bestRemaining: 2 }} onRestart={noop} onNewGame={noop} onMainMenu={noop} />);
    expect(text(best)).toContain('Optimal!');

    const lost = renderToStaticMarkup(<EndScreen outcome="gameover" stats={{ hud: { ...h, status: 'stranded' }, bestRescued: 6, bestRemaining: 0 }} onRestart={noop} onNewGame={noop} onMainMenu={noop} />);
    expect(text(lost)).toContain('Battery depleted');
    expect(text(lost)).toContain('The 4 you beamed out are safe.');
    expect(testid(lost, 'end-rescued')).toBe(`4 / ${base.total}`);
    expect(text(lost)).not.toContain('Optimal!');
    for (const b of ['Retry this map', 'New map', 'Main menu']) expect(text(lost)).toContain(b);
  });
});

describe('DP terminology and the player-facing menu', () => {
  const menu = text(renderToStaticMarkup(<MainMenu difficulty="normal" onDifficulty={noop} onNewGame={noop} onInstructions={noop} onComputer={noop} />));
  const howto = text(renderToStaticMarkup(<Instructions onBack={noop} onComputer={noop} />));

  it('introduces the algorithm as The DP Approach, never as a ship computer', () => {
    expect(menu).toContain('The DP Approach');
    expect(menu).toContain('Dynamic Programming');
    expect(howto).toContain('The DP Approach');
    for (const t of [menu, howto]) expect(t.toLowerCase()).not.toContain('computer');
  });

  it('has no developer prototype room', () => {
    expect(menu.toLowerCase()).not.toContain('prototype');
  });
});
