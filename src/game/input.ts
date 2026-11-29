// Keyboard input -> named actions. Movement is strictly 4-directional: the most recently pressed
// direction that is still held wins, so diagonals and conflicting keys can never combine.

import type { Dir } from './physics';

export const KEY_DIRS: Readonly<Record<string, Dir>> = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};
export const INTERACT_KEYS: readonly string[] = ['KeyE', 'Space'];

export class InputState {
  /** Held direction keys, oldest first (key codes, so WASD and arrows are independent). */
  private held: string[] = [];
  private interactQueued = false;
  readonly pressed = new Set<string>();

  keyDown(code: string, repeat = false): void {
    if (KEY_DIRS[code]) {
      if (!this.held.includes(code)) this.held.push(code);
    } else if (INTERACT_KEYS.includes(code) && !repeat) {
      this.interactQueued = true;
    } else if (!repeat) {
      this.pressed.add(code);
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

  direction(): Dir | null {
    const last = this.held[this.held.length - 1];
    return last ? KEY_DIRS[last]! : null;
  }

  /** Interact edge: true once per press, consumed by the first tick that reads it. */
  takeInteract(): boolean {
    const v = this.interactQueued;
    this.interactQueued = false;
    return v;
  }

  /** Other single-press keys (R, N, G...), consumed when read. */
  takePressed(code: string): boolean {
    return this.pressed.delete(code);
  }
}

/** Keys whose browser default (scrolling, button activation) must be suppressed during play. */
export const CAPTURED_KEYS = new Set([...Object.keys(KEY_DIRS), ...INTERACT_KEYS]);
