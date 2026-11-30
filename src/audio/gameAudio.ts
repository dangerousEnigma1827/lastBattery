// Gameplay sound: turns session events and state into sounds. The controller calls events() with
// each tick's events and frame() once per rendered frame; everything else is decided here.

import { lowBatteryThreshold } from '../game/hud';
import type { GameSession, SessionEvent } from '../game/session';
import { themeFor } from '../render/art/palette';
import { audio, type Tension } from './engine';

/** Footstep colour per floor material: [pitch, loudness]. */
const FLOOR_STEP: Record<string, [number, number]> = {
  tiles: [1.05, 1], plate: [1.2, 1], grate: [1.3, 1.05], planks: [0.8, 0.85], carpet: [0.7, 0.6], rubber: [0.85, 0.75], vinyl: [0.95, 0.85], chevron: [1.1, 1],
};
const STEP_EVERY = 0.3; // seconds between footsteps while walking (matches the walk cycle)

export class GameAudio {
  private stepTimer = 0;
  private stepSide = 0;
  private lowWarned = false;

  /** A new run (or restart): forget warnings and walking state. */
  reset(): void {
    this.stepTimer = 0;
    this.lowWarned = false;
  }

  events(events: readonly SessionEvent[], s: GameSession): void {
    const m = s.map.logical;
    for (const e of events) {
      if (e.kind === 'entered') audio.play(e.to === m.pod ? 'podReady' : 'roomEnter');
      else if (e.kind === 'rescued') audio.play(s.run.rescues === m.astronauts.length ? 'allSaved' : 'rescue');
      else if (e.kind === 'blocked') audio.play('denied');
      else if (e.kind === 'podLost') audio.play('podLost');
    }
  }

  frame(s: GameSession, dt: number): void {
    const m = s.map.logical;
    // Footsteps, coloured by the floor underfoot.
    if (s.moving && s.status === 'playing') {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = STEP_EVERY;
        const zone = s.zoneAt(s.pos);
        const pattern = zone >= 0 ? themeFor(m.rooms[zone]!.type).pattern : 'plate';
        const [pitch, gain] = FLOOR_STEP[pattern] ?? [1, 1];
        this.stepSide ^= 1;
        audio.play('footstep', { pitch: pitch * (this.stepSide ? 1.04 : 0.96) * (0.97 + Math.random() * 0.06), gain });
      }
    } else this.stepTimer = 0.05; // the first step lands right as you start walking

    // Room tone follows where you are; corridors are the plain hum.
    const zone = s.zoneAt(s.pos);
    audio.setRoom(zone >= 0 ? m.rooms[zone]!.type : '');

    // Tension: low battery, then critical (pod out of reach, or one charge left away from the pod).
    const low = s.run.battery <= lowBatteryThreshold(m.battery);
    const critical = s.podLost || (s.run.battery <= 1 && s.run.room !== m.pod);
    const tension: Tension = s.status !== 'playing' ? 0 : critical ? 2 : low ? 1 : 0;
    audio.setTension(tension);
    if (low && !this.lowWarned && s.status === 'playing') { this.lowWarned = true; audio.play('lowBattery'); }
    if (!low) this.lowWarned = false;
  }
}
