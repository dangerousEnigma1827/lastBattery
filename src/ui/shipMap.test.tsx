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
