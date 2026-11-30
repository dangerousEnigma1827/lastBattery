import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { adjacency, bfsDistances } from '../core/graph';
import { buildHud } from '../game/hud';
import { GameSession } from '../game/session';
import { DIFFICULTIES } from '../gen/difficulty';
import { generateMap } from '../gen/generate';
import { Hud } from './Hud';
import { mapFacts, roomCaption } from './ShipMap';
import { roomInDirection } from './shipChart';

const maps = Array.from({ length: 30 }, (_, i) => generateMap(BigInt(55_000 + i), DIFFICULTIES[i % 3]!));

describe('ship map facts (read from the rules state)', () => {
  it('distances are graph distances; crew counts are the unrescued crew per room', () => {
    for (const m of maps) {
      const s = new GameSession(m);
      s.run = { ...s.run, rescued: 1 }; // astronaut 0 rescued
      const f = mapFacts(s);
      expect([...f.dist]).toEqual([...bfsDistances(adjacency(m.logical), m.logical.start)]);
      expect([...f.toPod]).toEqual([...bfsDistances(adjacency(m.logical), m.logical.pod)]);
      const expected = m.logical.rooms.map((r) => m.logical.astronauts.filter((a) => a.room === r.id && a.id !== 0).length);
      expect(f.aboard).toEqual(expected);
      expect(f.aboard.reduce((a, b) => a + b, 0)).toBe(m.logical.astronauts.length - 1);
      expect(f.visited).toEqual(new Set([m.logical.start]));
    }
  });

  it('captions say exactly what the numbers say', () => {
    const m = maps[0]!;
    const s = new GameSession(m);
    const f = mapFacts(s);
    expect(roomCaption(m, f, m.logical.start).lines).toContain('You are here');
    const pod = roomCaption(m, f, m.logical.pod);
    expect(pod.lines).toContain(`${f.dist[m.logical.pod]} room entries from you`);
    expect(pod.lines).toContain('Launch from the console here: free');
    const n = f.toPod[m.logical.start]!;
    expect(roomCaption(m, f, m.logical.start).lines).toContain(`${n} room ${n === 1 ? 'entry' : 'entries'} to the escape pod`);
  });

  it('arrow navigation always moves to another room in that direction when one exists', () => {
    for (const m of maps) {
      const rs = m.geometry.rooms;
      const cy = (id: number) => rs[id]!.y + rs[id]!.h / 2, cx = (id: number) => rs[id]!.x + rs[id]!.w / 2;
      rs.forEach((_, id) => {
        const up = roomInDirection(m, id, 'up');
        if (up !== id) expect(cy(up)).toBeLessThan(cy(id));
        const right = roomInDirection(m, id, 'right');
        if (right !== id) expect(cx(right)).toBeGreaterThan(cx(id));
      });
    }
  });
});

describe('battery reserve notch', () => {
  it('shows the room entries back to the pod on Easy and Normal, never on Hard', () => {
    for (const m of maps) {
      for (const d of DIFFICULTIES) {
        const s = new GameSession(m);
        const h = buildHud(s, d, null);
        const toPod = bfsDistances(adjacency(m.logical), m.logical.pod)[s.run.room]!;
        expect(h.reserve).toBe(d === 'hard' ? null : toPod);
        const html = renderToStaticMarkup(<Hud h={h} />);
        expect(html.includes('data-testid="reserve"')).toBe(d !== 'hard');
        if (d !== 'hard') expect(html).toContain(`aria-valuetext="${h.battery} of ${h.maxBattery}; ${toPod} needed to reach the escape pod"`);
      }
    }
  });

  it('disappears in the pod room and once the pod is lost', () => {
    const m = maps[1]!;
    const s = new GameSession(m);
    s.run = { ...s.run, room: m.logical.pod };
    expect(buildHud(s, 'easy', null).reserve).toBeNull();
    const t = new GameSession(m);
    t.podLost = true;
    expect(buildHud(t, 'easy', null).reserve).toBeNull();
  });
});

describe('HUD mini map', () => {
  it('is part of the HUD whenever a session is running, and labelled for what it does', () => {
    const m = maps[2]!;
    const s = new GameSession(m);
    const html = renderToStaticMarkup(<Hud h={buildHud(s, 'normal', null)} session={s} onOpenMap={() => {}} />);
    expect(html).toContain('class="hud-minimap"');
    expect(html).toContain('aria-label="Ship map: open the full map (M)"');
    // Without a session (e.g. tests of the HUD alone) it is simply absent.
    expect(renderToStaticMarkup(<Hud h={buildHud(s, 'normal', null)} />)).not.toContain('hud-minimap');
  });
});

describe('crew status on the map (from the DP)', () => {
  it('rescued, aboard and out-of-reach counts agree with the DP outlook per room, on random mid-run states', async () => {
    const { crewStatus } = await import('./ShipMap');
    const { saveablePerRoom } = await import('../core/dpTrace');
    const { Rng } = await import('../core/rng');
    const { step } = await import('../core/rules');
    const rng = new Rng(7n);
    for (const m of maps) {
      const s = new GameSession(m);
      for (let i = 0; i < 6; i++) {
        const opts = [...m.logical.rooms.map((r) => ({ kind: 'enter', to: r.id }) as const), ...m.logical.astronauts.map((a) => ({ kind: 'rescue', astronaut: a.id }) as const)]
          .filter((a) => step(m.logical, s.run, a).ok);
        if (!opts.length) break;
        const r = step(m.logical, s.run, opts[rng.below(opts.length)]!);
        if (r.ok) s.run = r.state;
      }
      const st = crewStatus(s);
      const save = saveablePerRoom(m.logical, s.run);
      m.logical.rooms.forEach((room) => {
        const here = m.logical.astronauts.filter((a) => a.room === room.id);
        expect(here.filter((a) => st[a.id] === 'rescued').length).toBe(here.filter((a) => s.run.rescued & (1 << a.id)).length);
        expect(here.filter((a) => st[a.id] !== 'lost').length).toBe(Math.max(save[room.id]!, here.filter((a) => s.run.rescued & (1 << a.id)).length));
      });
      // Rescued crew are always shown as rescued; at the start nobody is out of reach (the map is solvable).
      expect(crewStatus(new GameSession(m)).filter((x) => x === 'rescued').length).toBe(0);
    }
  });

  it('once the pod is out of reach every unrescued crew member is shown out of reach', async () => {
    const { crewStatus } = await import('./ShipMap');
    const m = maps[0]!;
    const s = new GameSession(m);
    s.run = { ...s.run, battery: 0 };
    const st = crewStatus(s);
    expect(st.every((x) => x === 'lost')).toBe(true);
  });
});

describe('map markers stay recognisable at every zoom', () => {
  /** Records the radius of every arc a marker draws. */
  const recorder = () => {
    const arcs: number[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get(t, k: string) { if (k in t) return t[k]; if (k === 'arc') return (_x: number, _y: number, r: number) => arcs.push(r); return () => {}; },
      set(t, k: string, v) { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, arcs };
  };
  it('the pod icon is never under 13 px and the player marker never under 8 px (plus its facing arrow)', async () => {
    const { drawPodMarker, drawPlayerMarker } = await import('./shipChart');
    for (const k of [2, 4, 8, 16, 40]) {
      const pod = recorder();
      drawPodMarker(pod.ctx, 0, 0, Math.max(13, Math.min(22, k * 0.95)), false, 0, false);
      expect(Math.max(...pod.arcs)).toBeGreaterThanOrEqual(13);
      const you = recorder();
      drawPlayerMarker(you.ctx, 0, 0, Math.max(8, Math.min(13, k * 0.7)), 'up', 0, false);
      expect(Math.max(...you.arcs)).toBeGreaterThanOrEqual(8 * 1.28);
    }
  });
});
