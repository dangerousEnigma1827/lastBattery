import { describe, expect, it } from 'vitest';
import { appReducer, initialAppState, simulationRuns, type AppAction, type AppState } from './screenMachine';

const go = (s: AppState, ...actions: AppAction[]) => actions.reduce(appReducer, s);
const NEW: AppAction = { type: 'NEW_GAME', seed: 42n, difficulty: 'hard' };
const START: AppAction = { type: 'START_MISSION' };

const ALL_ACTIONS: AppAction[] = [
  NEW, START, { type: 'OPEN_INSTRUCTIONS' }, { type: 'OPEN_MAP' }, { type: 'OPEN_DEBRIEF' }, { type: 'OPEN_COMPUTER' }, { type: 'OPEN_SOUND' }, START, { type: 'BACK' }, { type: 'PAUSE' }, { type: 'RESUME' },
  { type: 'REQUEST', action: 'restart' }, { type: 'REQUEST', action: 'mainMenu' }, { type: 'CONFIRM' }, { type: 'CANCEL' },
  { type: 'RESTART' }, { type: 'MAIN_MENU' }, { type: 'RUN_ENDED', outcome: 'escaped' }, { type: 'RUN_ENDED', outcome: 'stranded' },
];

describe('app state machine', () => {
  it('a new game opens on the briefing, and Start mission begins play; the briefing can return to the menu', () => {
    const b = go(initialAppState, NEW);
    expect(b.screen).toEqual({ name: 'briefing' });
    expect(simulationRuns(b)).toBe(false);
    expect(go(b, START).screen).toEqual({ name: 'playing' });
    expect(go(b, { type: 'MAIN_MENU' })).toEqual(initialAppState);
    // The dev prototype room skips it.
    expect(go(initialAppState, { ...NEW, prototype: true } as AppAction).screen).toEqual({ name: 'playing' });
  });

  it('menu -> new game starts playing with the chosen difficulty and seed', () => {
    const s = go(initialAppState, NEW, START, START);
    expect(s.screen).toEqual({ name: 'playing' });
    expect(s.run).toEqual({ seed: 42n, difficulty: 'hard', attempt: 0 });
    expect(simulationRuns(s)).toBe(true);
  });

  it('instructions open from the menu and from pause, and BACK returns to where you were', () => {
    expect(go(initialAppState, { type: 'OPEN_INSTRUCTIONS' }, { type: 'BACK' }).screen.name).toBe('menu');
    const paused = go(initialAppState, NEW, START, { type: 'PAUSE' });
    const back = go(paused, { type: 'OPEN_INSTRUCTIONS' }, { type: 'BACK' });
    expect(back.screen.name).toBe('paused');
    expect(back.run).toEqual(paused.run);
  });

  it('the ship map opens from play and from pause, stops the simulation, and BACK returns there', () => {
    const playing = go(initialAppState, NEW, START, START);
    const m = go(playing, { type: 'OPEN_MAP' });
    expect(m.screen).toEqual({ name: 'map', back: 'playing' });
    expect(simulationRuns(m)).toBe(false);
    expect(go(m, { type: 'BACK' })).toEqual(playing);
    const fromPause = go(playing, { type: 'PAUSE' }, { type: 'OPEN_MAP' });
    expect(fromPause.screen).toEqual({ name: 'map', back: 'paused' });
    expect(go(fromPause, { type: 'BACK' }).screen.name).toBe('paused');
    // Nothing else leaks out of the map screen (no restart, no run end while it's open).
    for (const a of [{ type: 'RUN_ENDED', outcome: 'escaped' }, { type: 'RESTART' }, { type: 'PAUSE' }] as AppAction[]) expect(go(m, a)).toBe(m);
  });

  it('the debrief opens from either result screen, returns to it, and offers retry, new map and menu', () => {
    for (const [outcome, screen] of [['escaped', 'victory'], ['stranded', 'gameover']] as const) {
      const end = go(initialAppState, NEW, START, { type: 'RUN_ENDED', outcome });
      const d = go(end, { type: 'OPEN_DEBRIEF' });
      expect(d.screen).toEqual({ name: 'debrief', back: screen });
      expect(simulationRuns(d)).toBe(false);
      expect(go(d, { type: 'BACK' })).toEqual(end);
      expect(go(d, { type: 'RESTART' }).run).toEqual({ seed: 42n, difficulty: 'hard', attempt: 1 });
      expect(go(d, { type: 'MAIN_MENU' })).toEqual(initialAppState);
      expect(go(d, { ...NEW, seed: 7n }).run!.seed).toBe(7n);
    }
  });

  it("the ship's computer explainer opens from the menu, How to play and the debrief, and returns to exactly that screen", () => {
    expect(go(initialAppState, { type: 'OPEN_COMPUTER' }, { type: 'BACK' })).toEqual(initialAppState);
    const howto = go(initialAppState, { type: 'OPEN_INSTRUCTIONS' });
    expect(go(howto, { type: 'OPEN_COMPUTER' }, { type: 'BACK' })).toEqual(howto);
    const d = go(initialAppState, NEW, START, { type: 'RUN_ENDED', outcome: 'stranded' }, { type: 'OPEN_DEBRIEF' });
    const c = go(d, { type: 'OPEN_COMPUTER' });
    expect(c.screen.name).toBe('computer');
    expect(c.run).toEqual(d.run);
    expect(go(c, { type: 'BACK' })).toEqual(d); // back to the same debrief (and its result screen behind it)
  });

  it('sound settings open from the menu and from pause, and return there', () => {
    expect(go(initialAppState, { type: 'OPEN_SOUND' }, { type: 'BACK' })).toEqual(initialAppState);
    const paused = go(initialAppState, NEW, START, { type: 'PAUSE' });
    const s = go(paused, { type: 'OPEN_SOUND' });
    expect(s.screen.name).toBe('sound');
    expect(simulationRuns(s)).toBe(false);
    expect(go(s, { type: 'BACK' })).toEqual(paused);
  });

  it('pause stops the simulation; resume restarts it with the same run', () => {
    const p = go(initialAppState, NEW, START, { type: 'PAUSE' });
    expect(p.screen.name).toBe('paused');
    expect(simulationRuns(p)).toBe(false);
    const r = go(p, { type: 'RESUME' });
    expect(r.screen.name).toBe('playing');
    expect(r.run).toBe(p.run);
  });

  it('restart needs confirmation; cancel returns to where you were', () => {
    const playing = go(initialAppState, NEW, START, START);
    const asking = go(playing, { type: 'REQUEST', action: 'restart' });
    expect(asking.screen).toEqual({ name: 'confirm', action: 'restart', back: 'playing' });
    expect(simulationRuns(asking)).toBe(false);
    expect(go(asking, { type: 'CANCEL' })).toEqual(playing);
    const restarted = go(asking, { type: 'CONFIRM' });
    expect(restarted.screen.name).toBe('briefing'); // every run opens on the ship's computer briefing
    expect(restarted.run).toEqual({ seed: 42n, difficulty: 'hard', attempt: 1 }); // same map, new attempt
  });

  it('main menu from pause needs confirmation and clears the run', () => {
    const s = go(initialAppState, NEW, START, { type: 'PAUSE' }, { type: 'REQUEST', action: 'mainMenu' });
    expect(s.screen).toEqual({ name: 'confirm', action: 'mainMenu', back: 'paused' });
    expect(go(s, { type: 'CANCEL' }).screen.name).toBe('paused');
    expect(go(s, { type: 'CONFIRM' })).toEqual(initialAppState);
  });

  it('a finished run goes to victory or game over; both offer restart, new game and main menu', () => {
    for (const [outcome, screen] of [['escaped', 'victory'], ['stranded', 'gameover']] as const) {
      const end = go(initialAppState, NEW, START, { type: 'RUN_ENDED', outcome });
      expect(end.screen.name).toBe(screen);
      expect(simulationRuns(end)).toBe(false);
      expect(go(end, { type: 'RESTART' }).run).toEqual({ seed: 42n, difficulty: 'hard', attempt: 1 });
      const fresh = go(end, { type: 'NEW_GAME', seed: 7n, difficulty: 'easy' });
      expect(fresh.run).toEqual({ seed: 7n, difficulty: 'easy', attempt: 0 });
      expect(go(end, { type: 'MAIN_MENU' })).toEqual(initialAppState);
    }
  });

  it('a run can only end while playing (not while paused or confirming)', () => {
    const paused = go(initialAppState, NEW, START, { type: 'PAUSE' });
    expect(go(paused, { type: 'RUN_ENDED', outcome: 'escaped' })).toBe(paused);
  });

  it('every action that is not in the table leaves the state untouched (no hidden transitions)', () => {
    const states: AppState[] = [
      initialAppState,
      go(initialAppState, { type: 'OPEN_INSTRUCTIONS' }),
      go(initialAppState, NEW, START, START),
      go(initialAppState, NEW, START, { type: 'PAUSE' }),
      go(initialAppState, NEW, START, { type: 'REQUEST', action: 'restart' }),
      go(initialAppState, NEW, START, { type: 'RUN_ENDED', outcome: 'escaped' }),
      go(initialAppState, NEW, START, { type: 'RUN_ENDED', outcome: 'stranded' }),
      go(initialAppState, NEW, START, { type: 'OPEN_MAP' }),
      go(initialAppState, NEW, START, { type: 'RUN_ENDED', outcome: 'stranded' }, { type: 'OPEN_DEBRIEF' }),
      go(initialAppState, { type: 'OPEN_COMPUTER' }),
      go(initialAppState, { type: 'OPEN_SOUND' }),
      go(initialAppState, NEW),
    ];
    const allowed: Record<string, string[]> = {
      menu: ['NEW_GAME', 'OPEN_INSTRUCTIONS', 'OPEN_COMPUTER', 'OPEN_SOUND'],
      instructions: ['BACK', 'OPEN_COMPUTER'],
      computer: ['BACK'],
      briefing: ['START_MISSION', 'MAIN_MENU'],
      sound: ['BACK'],
      playing: ['PAUSE', 'REQUEST', 'RUN_ENDED', 'OPEN_MAP'],
      paused: ['RESUME', 'REQUEST', 'OPEN_INSTRUCTIONS', 'OPEN_MAP', 'OPEN_SOUND'],
      map: ['BACK'],
      confirm: ['CANCEL', 'CONFIRM'],
      victory: ['RESTART', 'NEW_GAME', 'MAIN_MENU', 'OPEN_DEBRIEF'],
      gameover: ['RESTART', 'NEW_GAME', 'MAIN_MENU', 'OPEN_DEBRIEF'],
      debrief: ['BACK', 'RESTART', 'NEW_GAME', 'MAIN_MENU', 'OPEN_COMPUTER'],
    };
    for (const s of states) {
      for (const a of ALL_ACTIONS) {
        const next = appReducer(s, a);
        if (!allowed[s.screen.name]!.includes(a.type)) expect(next, `${s.screen.name} + ${a.type}`).toBe(s);
        else expect(next, `${s.screen.name} + ${a.type}`).not.toBe(s);
      }
    }
  });

  it('a run always exists while playing, paused, confirming or on an end screen', () => {
    const s0 = go(initialAppState, NEW, START, START);
    for (const a of ALL_ACTIONS) {
      const s = appReducer(s0, a);
      if (s.screen.name !== 'menu' && s.screen.name !== 'instructions') expect(s.run).not.toBeNull();
    }
  });
});
