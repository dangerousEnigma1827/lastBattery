// Keyboard input -> named actions. Movement is 8-directional: the most recently pressed held key is
// the primary direction, and the most recent held key on the other axis adds the diagonal.
// Opposite keys on one axis never cancel: the later one wins.

import type { Dir } from './physics';

export const KEY_DIRS: Readonly<Record<string, Dir>> = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};
/** Rescue / launch. Enter only, so no other key can trigger an interaction by accident. */
export const INTERACT_KEYS: readonly string[] = ['Enter', 'NumpadEnter'];

export class InputState {
  /** Held direction keys, oldest first (key codes, so WASD and arrows are independent). */
  private held: string[] = [];
  private interactQueued = false;
  /** Single-press keys not yet consumed, counted so two presses in one frame are both kept. */
  private readonly pressed = new Map<string, number>();

  keyDown(code: string, repeat = false): void {
    if (KEY_DIRS[code]) {
      if (!this.held.includes(code)) this.held.push(code);
    } else if (INTERACT_KEYS.includes(code) && !repeat) {
      this.interactQueued = true;
    } else if (!repeat) {
      this.pressed.set(code, (this.pressed.get(code) ?? 0) + 1);
    }
  }

  keyUp(code: string): void {
    this.held = this.held.filter((c) => c !== code);
  }

  /** Window lost focus: drop everything so the player doesn't keep walking. */
  clear(): void {
    this.held = [];
    this.interactQueued = false;
    this.pressed.clear();
  }

  /** Primary direction: the most recently pressed key still held (also the facing). */
  direction(): Dir | null {
    const last = this.held[this.held.length - 1];
    return last ? KEY_DIRS[last]! : null;
  }

  /** The perpendicular direction held alongside the primary one (making a diagonal), if any. */
  secondary(): Dir | null {
    const primary = this.direction();
    if (!primary) return null;
    const horizontal = primary === 'left' || primary === 'right';
    for (let i = this.held.length - 2; i >= 0; i--) {
      const d = KEY_DIRS[this.held[i]!]!;
      if ((d === 'left' || d === 'right') !== horizontal) return d;
    }
    return null;
  }

  /** Interact edge: true once per press, consumed by the first tick that reads it. */
  takeInteract(): boolean {
    const v = this.interactQueued;
    this.interactQueued = false;
    return v;
  }

  /** Other single-press keys (R, N, G...): consumes one press, true if there was one. */
  takePressed(code: string): boolean {
    const n = this.pressed.get(code) ?? 0;
    if (n <= 1) this.pressed.delete(code);
    else this.pressed.set(code, n - 1);
    return n > 0;
  }
}

/** Keys whose browser default (scrolling, button activation) must be suppressed during play. */
export const CAPTURED_KEYS = new Set([...Object.keys(KEY_DIRS), ...INTERACT_KEYS]);
