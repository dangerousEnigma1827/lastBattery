// Per-viewer preferences in localStorage. Storage can be unavailable (private mode, blocked),
// so every access is guarded and the game works without it.

import { DIFFICULTIES, type Difficulty } from '../gen/difficulty';

const KEY = 'lastBattery.difficulty';

export function loadDifficulty(): Difficulty {
  try {
    const v = localStorage.getItem(KEY);
    return DIFFICULTIES.includes(v as Difficulty) ? (v as Difficulty) : 'normal';
  } catch {
    return 'normal';
  }
}

export function saveDifficulty(d: Difficulty): void {
  try {
    localStorage.setItem(KEY, d);
  } catch {
    // ignore: the choice just won't be remembered
  }
}
