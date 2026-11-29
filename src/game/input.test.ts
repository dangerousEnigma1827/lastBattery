import { describe, expect, it } from 'vitest';
import { InputState } from './input';

describe('InputState (strict 4-way)', () => {
  it('maps arrows and WASD to the four directions', () => {
    for (const [code, dir] of [['ArrowUp', 'up'], ['KeyW', 'up'], ['ArrowDown', 'down'], ['KeyS', 'down'], ['ArrowLeft', 'left'], ['KeyA', 'left'], ['ArrowRight', 'right'], ['KeyD', 'right']] as const) {
      const s = new InputState();
      s.keyDown(code);
      expect(s.direction()).toBe(dir);
      s.keyUp(code);
      expect(s.direction()).toBeNull();
    }
  });

  it('the most recent held key wins; releasing it falls back to the earlier one', () => {
    const s = new InputState();
    s.keyDown('ArrowRight');
    s.keyDown('ArrowUp');
    expect(s.direction()).toBe('up');
    s.keyUp('ArrowUp');
    expect(s.direction()).toBe('right');
  });

  it('opposite keys never cancel into a diagonal or zero: last pressed wins', () => {
    const s = new InputState();
    s.keyDown('KeyA');
    s.keyDown('KeyD');
    expect(s.direction()).toBe('right');
  });

  it('key repeat does not reorder held keys', () => {
    const s = new InputState();
    s.keyDown('ArrowLeft');
    s.keyDown('ArrowUp');
    s.keyDown('ArrowLeft', true);
    expect(s.direction()).toBe('up');
  });

  it('interact is an edge: one press = one interaction, repeats ignored', () => {
    const s = new InputState();
    s.keyDown('KeyE');
    s.keyDown('KeyE', true);
    expect(s.takeInteract()).toBe(true);
    expect(s.takeInteract()).toBe(false);
    s.keyDown('Space');
    expect(s.takeInteract()).toBe(true);
  });

  it('clear() (window blur) stops movement and drops queued presses', () => {
    const s = new InputState();
    s.keyDown('ArrowDown');
    s.keyDown('KeyE');
    s.clear();
    expect(s.direction()).toBeNull();
    expect(s.takeInteract()).toBe(false);
  });

  it('other keys are single presses consumed once', () => {
    const s = new InputState();
    s.keyDown('KeyR');
    expect(s.takePressed('KeyR')).toBe(true);
    expect(s.takePressed('KeyR')).toBe(false);
  });

  it('two presses before they are read are both kept (fast double-tap)', () => {
    const s = new InputState();
    s.keyDown('KeyN');
    s.keyUp('KeyN');
    s.keyDown('KeyN');
    expect(s.takePressed('KeyN')).toBe(true);
    expect(s.takePressed('KeyN')).toBe(true);
    expect(s.takePressed('KeyN')).toBe(false);
  });
});
