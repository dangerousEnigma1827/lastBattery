import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../../gen/difficulty';
import { generateMap } from '../../gen/generate';
import { drawAmbientFloor, drawAmbientOver, drawSpaceDepth } from './ambient';

/** Recording stand-in for a 2D context: counts draw calls and gradient creations. */
function fakeCtx() {
  const n = { calls: 0, gradients: 0 };
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get(t, prop: string) {
      if (prop in t) return t[prop];
      if (prop.startsWith('create')) return () => { n.gradients++; return { addColorStop() {} }; };
      return () => { n.calls++; };
    },
    set(t, prop: string, v) { t[prop] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, n };
}

describe('ambient ship life', () => {
  const maps = Array.from({ length: 9 }, (_, i) => generateMap(BigInt(90_000 + i), DIFFICULTIES[i % 3]!));
  const s = 32;

  it('is a pure function of the game clock: the same time draws the same frame, a frozen clock a frozen frame', () => {
    for (const m of maps) {
      const view = { x0: 0, y0: 0, x1: m.geometry.width * s, y1: m.geometry.height * s };
      const frame = (time: number) => {
        const { ctx, n } = fakeCtx();
        drawSpaceDepth(ctx, view, time);
        drawAmbientFloor(ctx, m.geometry, m.logical, s, time, view, 7);
        drawAmbientOver(ctx, m.geometry, m.logical, s, time, view, 7);
        return n.calls;
      };
      expect(frame(12.34)).toBe(frame(12.34)); // paused: the clock stops, so does the ship
      expect(frame(3)).toBeGreaterThan(0);
    }
  });

  it('steady frames reuse their light gradients instead of allocating new ones', () => {
    const m = maps[0]!;
    const view = { x0: 0, y0: 0, x1: m.geometry.width * s, y1: m.geometry.height * s };
    const { ctx, n } = fakeCtx();
    drawAmbientFloor(ctx, m.geometry, m.logical, s, 1, view, 7);
    drawAmbientOver(ctx, m.geometry, m.logical, s, 1, view, 7);
    const first = n.gradients;
    drawAmbientFloor(ctx, m.geometry, m.logical, s, 1.5, view, 7);
    drawAmbientOver(ctx, m.geometry, m.logical, s, 1.5, view, 7);
    const sparks = n.gradients - first; // only the occasional spark flash is created per frame
    expect(first).toBeGreaterThan(0);
    expect(sparks).toBeLessThanOrEqual(m.geometry.rooms.length);
  });

  it('draws nothing for rooms outside the view', () => {
    const m = maps[1]!;
    const { ctx, n } = fakeCtx();
    const far = { x0: -9000, y0: -9000, x1: -8000, y1: -8000 };
    drawAmbientFloor(ctx, m.geometry, m.logical, s, 2, far, 7);
    expect(n.calls).toBe(0);
  });
});
