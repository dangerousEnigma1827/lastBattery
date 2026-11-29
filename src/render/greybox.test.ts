import { describe, expect, it } from 'vitest';
import { adjacency } from '../core/graph';
import { GameSession } from '../game/session';
import { interact, roomAnchor, walkTo } from '../game/testing/autopilot';
import { DIFFICULTIES } from '../gen/difficulty';
import { generateMap } from '../gen/generate';
import { drawDynamic, drawHud, drawStatic } from './greybox';

/** Minimal recording stand-in for CanvasRenderingContext2D (enough for the greybox renderer). */
function fakeCtx() {
  const calls: { fn: string; args: unknown[]; fillStyle: unknown }[] = [];
  const texts: string[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop === 'measureText') return (t: string) => ({ width: t.length * 7 });
      return (...args: unknown[]) => {
        calls.push({ fn: prop, args, fillStyle: target.fillStyle });
        if (prop === 'fillText') texts.push(String(args[0]));
      };
    },
    set(target, prop: string, v) { target[prop] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, texts };
}

const opts = { cellPx: 40, debug: true, floaters: [{ x: 10, y: 10, text: '−1 move', color: '#fff', age: 0.2 }], time: 1.5, alpha: 0.5 };

describe('greybox renderer', () => {
  it('draws static, dynamic and HUD layers on many maps without errors', () => {
    for (let s = 0; s < 30; s++) {
      const m = generateMap(BigInt(9000 + s), DIFFICULTIES[s % 3]!);
      const session = new GameSession(m);
      const f = fakeCtx();
      drawStatic(f.ctx, session, 40);
      drawDynamic(f.ctx, session, opts);
      drawHud(f.ctx, session, 1280, 720, { notice: null, difficulty: m.difficulty });
      const solidOrOpen = m.geometry.cells.filter((k) => k !== 0).length; // everything except outside space
      expect(f.calls.filter((c) => c.fn === 'fillRect').length).toBeGreaterThanOrEqual(solidOrOpen);
      expect(f.texts).toContain('ESCAPE POD');
      expect(f.texts.some((t) => t.startsWith(`Battery ${m.logical.battery} / ${m.logical.battery}`))).toBe(true);
      expect(f.texts.filter((t) => t === 'SOS')).toHaveLength(m.logical.astronauts.length);
    }
  });

  it('shows locked doors, prompts, and the end banners', () => {
    const m = generateMap(12n, 'normal');
    const s = new GameSession(m);
    // Rescue prompt (normal battery).
    const room = m.logical.astronauts[0]!.room;
    s.tracker = { lastRoom: room, zone: room };
    s.run = { ...s.run, room };
    s.pos = roomAnchor(s, room);
    walkTo(s, m.geometry.astronauts[0]!, [room]);
    s.tick({ dir: null, interact: false });
    let f = fakeCtx();
    drawDynamic(f.ctx, s, opts);
    expect(f.texts.some((t) => t.includes('Rescue astronaut'))).toBe(true);
    interact(s);
    expect(s.run.rescues).toBe(1);
    // In the pod room with 0 battery (not stranded): every other room's doors are drawn locked.
    const p = new GameSession(m);
    p.tracker = { lastRoom: m.logical.pod, zone: m.logical.pod };
    p.run = { ...p.run, room: m.logical.pod, battery: 0 };
    p.pos = roomAnchor(p, m.logical.pod);
    f = fakeCtx();
    drawDynamic(f.ctx, p, opts);
    expect(p.lockedDoors().length).toBeGreaterThan(0);
    expect(f.texts.filter((t) => t === '🔒').length).toBe(p.lockedDoors().length);
    expect(f.calls.some((c) => c.fn === 'fillRect' && c.fillStyle === '#b3263a')).toBe(true);

    const won = new GameSession(m);
    won.status = 'escaped';
    f = fakeCtx();
    drawHud(f.ctx, won, 1280, 720, { notice: null, difficulty: 'normal' });
    expect(f.texts.some((t) => t.startsWith('ESCAPED'))).toBe(true);
    won.status = 'stranded';
    f = fakeCtx();
    drawHud(f.ctx, won, 1280, 720, { notice: null, difficulty: 'normal' });
    expect(f.texts.some((t) => t.startsWith('BATTERY TOO LOW'))).toBe(true);
    expect(adjacency(m.logical).length).toBe(m.logical.rooms.length);
  });

  it('never changes game state while drawing', () => {
    const m = generateMap(13n, 'hard');
    const s = new GameSession(m);
    const before = JSON.stringify({ run: s.run, pos: s.pos, tracker: s.tracker });
    const f = fakeCtx();
    drawStatic(f.ctx, s, 40);
    drawDynamic(f.ctx, s, opts);
    drawHud(f.ctx, s, 1280, 720, { notice: 'x', difficulty: 'hard' });
    expect(JSON.stringify({ run: s.run, pos: s.pos, tracker: s.tracker })).toBe(before);
  });
});
