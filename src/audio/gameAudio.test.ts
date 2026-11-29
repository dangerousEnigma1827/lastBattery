import { afterEach, describe, expect, it, vi } from 'vitest';
import { adjacency } from '../core/graph';
import { GameSession } from '../game/session';
import { roomAnchor, walkTo } from '../game/testing/autopilot';
import { generateMap } from '../gen/generate';
import { audio } from './engine';
import { GameAudio } from './gameAudio';

describe('gameplay audio follows the session', () => {
  afterEach(() => vi.restoreAllMocks());
  const m = generateMap(424_242n, 'normal');

  it('room entry, the pod-room milestone, rescues, the last rescue and refusals each have their sound', () => {
    const played: string[] = [];
    vi.spyOn(audio, 'play').mockImplementation((n) => { played.push(n); });
    const g = new GameAudio();
    const s = new GameSession(m);
    const L = m.logical;
    g.events([{ kind: 'entered', from: L.start, to: adjacency(L)[L.start]![0]!, cost: 1, battery: 1 }], s);
    g.events([{ kind: 'entered', from: 0, to: L.pod, cost: 1, battery: 1 }], s);
    g.events([{ kind: 'rescued', astronaut: 0, room: L.astronauts[0]!.room, cost: 1, battery: 1 }], s);
    s.run = { ...s.run, rescues: L.astronauts.length };
    g.events([{ kind: 'rescued', astronaut: 1, room: L.astronauts[1]!.room, cost: 1, battery: 1 }], s);
    g.events([{ kind: 'blocked', reason: 'no-battery' }, { kind: 'podLost' }], s);
    expect(played).toEqual(['roomEnter', 'podReady', 'rescue', 'allSaved', 'denied', 'podLost']);
  });

  it('footsteps while walking, the low-battery warning once per crossing, tension by state', () => {
    const played: string[] = [];
    const tension: number[] = [];
    vi.spyOn(audio, 'play').mockImplementation((n) => { played.push(n); });
    vi.spyOn(audio, 'setTension').mockImplementation((t) => { tension.push(t); });
    vi.spyOn(audio, 'setRoom').mockImplementation(() => {});
    const g = new GameAudio();
    const s = new GameSession(m);
    // Walk for a second of frames: footsteps every ~0.3 s.
    walkTo(s, roomAnchor(s, adjacency(m.logical)[m.logical.start]![0]!), null);
    s.moving = true;
    for (let i = 0; i < 60; i++) g.frame(s, 1 / 60);
    expect(played.filter((n) => n === 'footstep').length).toBeGreaterThanOrEqual(3);
    expect(played.filter((n) => n === 'footstep').length).toBeLessThanOrEqual(5);
    // Low battery: one warning per crossing, not one per frame.
    played.length = 0;
    s.moving = false;
    s.run = { ...s.run, battery: 2 };
    for (let i = 0; i < 30; i++) g.frame(s, 1 / 60);
    expect(played.filter((n) => n === 'lowBattery')).toEqual(['lowBattery']);
    expect(tension[tension.length - 1]).toBe(1);
    s.podLost = true;
    g.frame(s, 1 / 60);
    expect(tension[tension.length - 1]).toBe(2);
    s.status = 'stranded';
    g.frame(s, 1 / 60);
    expect(tension[tension.length - 1]).toBe(0); // the run is over: the ship settles
  });
});
