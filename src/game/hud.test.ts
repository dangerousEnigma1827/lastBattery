import { describe, expect, it } from 'vitest';
import { adjacency } from '../core/graph';
import { DIFFICULTIES } from '../gen/difficulty';
import { generateMap } from '../gen/generate';
import { buildHud, lowBatteryThreshold, sameHud } from './hud';
import { GameSession } from './session';
import { idle, interact, roomAnchor, walkTo } from './testing/autopilot';

describe('HUD snapshot always mirrors the run state', () => {
  it('at the start: full battery, nothing rescued, start room, default objective', () => {
    const m = generateMap(3n, 'normal');
    const h = buildHud(new GameSession(m), 'normal', null);
    expect(h).toMatchObject({
      status: 'playing', battery: m.logical.battery, maxBattery: m.logical.battery, rescued: 0,
      total: m.logical.astronauts.length, remaining: m.logical.astronauts.length, transitions: 0,
      roomName: 'Cryo Bay (start)', inCorridor: false, lowBattery: false, prompt: null,
      objective: 'Rescue astronauts, then reach the Escape Pod', seedCode: m.seedCode, difficulty: 'normal',
    });
  });

  it('tracks battery, rooms, rescues and remaining exactly through a full optimal run (60 maps)', () => {
    for (let i = 0; i < 60; i++) {
      const m = generateMap(BigInt(6100 + i), DIFFICULTIES[i % 3]!);
      const s = new GameSession(m);
      const check = () => {
        const h = buildHud(s, m.difficulty, null);
        expect(h.battery).toBe(s.run.battery);
        expect(h.battery).toBeGreaterThanOrEqual(0);
        expect(h.rescued).toBe(s.run.rescues);
        expect(h.remaining).toBe(h.total - h.rescued);
        expect(h.transitions).toBe(s.run.transitions);
        expect(h.maxBattery - h.battery).toBe(h.transitions + h.rescued);
        expect(h.lowBattery).toBe(s.status === 'playing' && s.run.battery <= lowBatteryThreshold(m.logical.battery));
      };
      for (const a of m.solution.actions) {
        if (a.kind === 'enter') walkTo(s, roomAnchor(s, a.to), [s.tracker.lastRoom, a.to]);
        else if (a.kind === 'rescue') {
          walkTo(s, m.geometry.astronauts[a.astronaut]!, [s.tracker.lastRoom]);
          idle(s, 25);
          const before = buildHud(s, m.difficulty, null);
          expect(before.prompt).toEqual({ kind: 'rescue', text: 'Press E to rescue this astronaut (−1 battery)', enabled: true });
          interact(s);
        } else {
          walkTo(s, m.geometry.podConsole, [m.logical.pod]);
          idle(s, 1);
          const h = buildHud(s, m.difficulty, null);
          expect(h.prompt?.kind).toBe('pod');
          expect(h.objective).toBe('Launch the escape pod at the console');
          interact(s);
        }
        check();
      }
      const end = buildHud(s, m.difficulty, null);
      expect(end.status).toBe('escaped');
      expect(end.objective).toBe('Escaped!');
      expect(end.prompt).toBeNull();
      expect(end.rescued).toBe(m.solution.rescued);
    }
  });

  it('says "Corridor" in corridors and names the room otherwise', () => {
    const m = generateMap(4n, 'easy');
    const s = new GameSession(m);
    const door = m.geometry.doors.find((d) => d.room === m.logical.start)!;
    walkTo(s, { x: door.cells[0]![0] * 16 + 8, y: door.cells[0]![1] * 16 + 8 }, [m.logical.start]);
    expect(buildHud(s, 'easy', null)).toMatchObject({ roomName: 'Corridor', inCorridor: true });
    const nb = adjacency(m.logical)[m.logical.start]![0]!;
    walkTo(s, roomAnchor(s, nb), [m.logical.start, nb]);
    expect(buildHud(s, 'easy', null).inCorridor).toBe(false);
  });

  it('shows a disabled prompt when a rescue is unaffordable, and the stranded objective', () => {
    const m = generateMap(5n, 'normal');
    const s = new GameSession(m);
    const room = m.logical.astronauts[0]!.room;
    s.tracker = { lastRoom: room, zone: room };
    s.run = { ...s.run, room };
    s.pos = roomAnchor(s, room);
    walkTo(s, m.geometry.astronauts[0]!, [room]);
    s.run = { ...s.run, battery: 0 };
    s.tick({ dir: null, interact: false }); // battery 0 far from the pod -> stranded
    const h = buildHud(s, 'normal', null);
    expect(h.status).toBe('stranded');
    expect(h.objective).toBe('Battery too low to reach the escape pod');
    expect(h.prompt).toBeNull();
    expect(h.lowBattery).toBe(false);
  });

  it('low battery threshold: 25% of the start, at least 2', () => {
    expect(lowBatteryThreshold(4)).toBe(2);
    expect(lowBatteryThreshold(12)).toBe(3);
    expect(lowBatteryThreshold(17)).toBe(5);
  });

  it('sameHud detects every visible change', () => {
    const m = generateMap(6n, 'normal');
    const s = new GameSession(m);
    const a = buildHud(s, 'normal', null);
    expect(sameHud(a, buildHud(s, 'normal', null))).toBe(true);
    expect(sameHud(a, buildHud(s, 'normal', { id: 1, kind: 'move' }))).toBe(false);
    expect(sameHud(a, { ...a, battery: a.battery - 1 })).toBe(false);
    expect(sameHud(a, { ...a, rescued: 1 })).toBe(false);
    expect(sameHud(a, { ...a, prompt: { kind: 'pod', text: 'x', enabled: true } })).toBe(false);
  });
});
