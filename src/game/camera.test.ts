import { describe, expect, it } from 'vitest';
import { clampCenter, DEADZONE, followCamera, frameTarget, snapCamera, type Camera } from './camera';

describe('camera', () => {
  it('clamps the view inside the world', () => {
    expect(clampCenter({ x: 0, y: 0 }, 200, 100, 1000, 800)).toEqual({ x: 100, y: 50 });
    expect(clampCenter({ x: 999, y: 799 }, 200, 100, 1000, 800)).toEqual({ x: 900, y: 750 });
    expect(clampCenter({ x: 500, y: 400 }, 200, 100, 1000, 800)).toEqual({ x: 500, y: 400 });
  });

  it('centres on an axis where the ship is smaller than the view', () => {
    expect(clampCenter({ x: 10, y: 10 }, 2000, 100, 1000, 800)).toEqual({ x: 500, y: 50 });
  });

  it('does not move while the target stays inside the deadzone', () => {
    const cam: Camera = { x: 500, y: 400 };
    followCamera(cam, { x: 500 + DEADZONE.x - 1, y: 400 - DEADZONE.y + 1 }, 1 / 60, 200, 100, 1000, 800);
    expect(cam).toEqual({ x: 500, y: 400 });
  });

  it('follow is frame-rate independent (30 vs 144 fps lag within 5%)', () => {
    const lag = (fps: number) => {
      const cam: Camera = { x: 300, y: 400 };
      let tx = 300;
      const dt = 1 / fps;
      for (let t = 0; t < 2; t += dt) {
        tx += 80 * dt;
        followCamera(cam, { x: tx, y: 400 }, dt, 200, 100, 5000, 800);
      }
      return tx - cam.x;
    };
    expect(Math.abs(lag(30) - lag(144)) / lag(144)).toBeLessThan(0.05);
  });

  it('headroom lets the view extend past the top and bottom edges (room for the HUD)', () => {
    expect(clampCenter({ x: 500, y: 0 }, 200, 100, 1000, 800, { top: 40, bottom: 0 }).y).toBe(10);
    expect(clampCenter({ x: 500, y: 9999 }, 200, 100, 1000, 800, { top: 0, bottom: 30 }).y).toBe(780);
  });

  it('snaps on start/restart', () => {
    const cam: Camera = { x: 0, y: 0 };
    snapCamera(cam, { x: 600, y: 300 }, 200, 100, 1000, 800);
    expect(cam).toEqual({ x: 600, y: 300 });
  });
});

describe('frameTarget (room-aware framing)', () => {
  const room = { x0: 0, y0: 0, x1: 200, y1: 160 };
  it('centres a room that fits the usable view, wherever the player stands in it', () => {
    expect(frameTarget({ x: 20, y: 150 }, room, 300, 200)).toEqual({ x: 100, y: 80 });
    expect(frameTarget({ x: 190, y: 5 }, room, 300, 200)).toEqual({ x: 100, y: 80 });
  });
  it('follows inside a room larger than the view, without scrolling past its walls', () => {
    expect(frameTarget({ x: 5, y: 5 }, room, 100, 80)).toEqual({ x: 50, y: 40 }); // back wall stays fully in view
    expect(frameTarget({ x: 120, y: 90 }, room, 100, 80)).toEqual({ x: 120, y: 90 });
    expect(frameTarget({ x: 199, y: 159 }, room, 100, 80)).toEqual({ x: 150, y: 120 });
  });
  it('follows the player in corridors', () => {
    expect(frameTarget({ x: 7, y: 9 }, null, 100, 80)).toEqual({ x: 7, y: 9 });
  });
});
