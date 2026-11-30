// Headless game session: player movement, collision, room tracking, rescues and the pod.
// Battery only ever changes through core/rules (via core/transitions for room entries).
// No DOM here, so every behaviour is unit-testable; the browser layer just feeds input and draws.

import { canRescue, initialState, isDepleted, isStranded, MOVE_COST, step, type Action, type GameEvent, type RunState } from '../core/rules';
import { createTracker, CORRIDOR, enterZone, type RoomTracker, type Zone } from '../core/transitions';
import type { AstronautId, RoomId } from '../core/types';
import type { GeneratedMap } from '../gen/generate';
import { CELL, DOOR, isWalkable, type Point } from '../gen/geometry';
import { DIR_VECTOR, moveDiagonal, moveStep, overlapsSolid, type Dir, type SolidFn, type Vec } from './physics';

/** Fixed simulation rate. */
export const TICK = 1 / 60;
/** Walking speed in world units per second (5 cells/s). */
export const SPEED = 5 * CELL;
/** How close (world units, feet to astronaut) the player must be to rescue. */
export const RESCUE_RANGE = 1.5 * CELL;
/** How close the player must be to the pod console to launch. */
export const CONSOLE_RANGE = 1.75 * CELL;
/** Interaction is locked this long after a rescue (rescue animation; prevents double presses). */
export const RESCUE_LOCK = 0.35;

export type SessionStatus = 'playing' | 'escaped' | 'stranded';

/** A sampled point of the player's walk; `step` = actions taken so far when it was recorded. */
export interface TrailPoint { readonly x: number; readonly y: number; readonly step: number }
/** Trail samples are at least this far apart (world units; a quarter of a cell). */
export const TRAIL_SPACING = 4;
/** Cap on stored samples (about an hour of non-stop walking). */
const MAX_TRAIL = 60_000;

export type Prompt =
  | { readonly kind: 'rescue'; readonly astronaut: AstronautId; readonly affordable: boolean }
  | { readonly kind: 'pod' }
  | null;

export interface TickInput {
  /** Primary direction (also the facing), or null when no movement key is held. */
  readonly dir: Dir | null;
  /** A perpendicular direction held with it: the two together move diagonally. */
  readonly dir2?: Dir | null;
  /** True only on the tick the interact key was pressed (edge, not held). */
  readonly interact: boolean;
}

export type SessionEvent =
  | GameEvent
  | { readonly kind: 'blocked'; readonly reason: string }
  | { readonly kind: 'podLost' }
  | { readonly kind: 'stranded'; readonly room: RoomId; readonly battery: number };

export class GameSession {
  readonly map: GeneratedMap;
  run: RunState;
  tracker: RoomTracker;
  /** Feet position (world units). */
  pos: Vec;
  /** Previous tick's position, for render interpolation. */
  prevPos: Vec;
  facing: Dir = 'down';
  moving = false;
  status: SessionStatus = 'playing';
  /** The escape pod can no longer be reached (the run continues until the battery is spent). */
  podLost = false;
  prompt: Prompt = null;
  /** Seconds left of the post-rescue interaction lock. */
  lock = 0;
  /** Every accepted rules action, in order (replayable through core/rules.replay). */
  readonly actions: Action[] = [];
  /**
   * Where the player walked, for the debrief replay (visual only, never read by the rules):
   * points at least TRAIL_SPACING apart, each tagged with how many actions had been taken.
   */
  readonly trail: TrailPoint[] = [];
  /** Total simulated time (s). */
  time = 0;
  private readonly doorRoom: Int16Array;

  constructor(map: GeneratedMap) {
    this.map = map;
    this.run = initialState(map.logical);
    this.tracker = createTracker(map.logical);
    this.pos = { ...map.geometry.spawn };
    this.prevPos = this.pos;
    this.trail.push({ x: this.pos.x, y: this.pos.y, step: 0 });
    const g = map.geometry;
    this.doorRoom = new Int16Array(g.width * g.height).fill(-1);
    for (const d of g.doors) for (const [x, y] of d.cells) this.doorRoom[y * g.width + x] = d.room;
  }

  /** Zone under the feet: a room id on room floor, CORRIDOR on corridors and doors. */
  zoneAt(p: Point): Zone {
    const g = this.map.geometry;
    const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
    const r = g.roomOf[cy * g.width + cx];
    return r !== undefined && r >= 0 ? r : CORRIDOR;
  }

  /** True when a door (or other room's floor) is closed because the battery can't pay for an entry. */
  isLockedCell(cx: number, cy: number): boolean {
    if (this.run.battery >= MOVE_COST) return false;
    const g = this.map.geometry;
    const i = cy * g.width + cx;
    const owner = g.cells[i] === DOOR ? this.doorRoom[i]! : g.roomOf[i]!;
    return owner >= 0 && owner !== this.tracker.lastRoom;
  }

  /** Solidity used by physics: walls, void, props, and locked doors/rooms. */
  readonly solid: SolidFn = (cx, cy) => {
    const g = this.map.geometry;
    if (cx < 0 || cy < 0 || cx >= g.width || cy >= g.height) return true;
    if (!isWalkable(g.cells[cy * g.width + cx]!)) return true;
    return this.isLockedCell(cx, cy);
  };

  /** Doors that are currently closed (for drawing). */
  lockedDoors(): number[] {
    if (this.run.battery >= MOVE_COST) return [];
    return this.map.geometry.doors.filter((d) => d.room !== this.tracker.lastRoom).map((d) => d.id);
  }

  /** Nearest unrescued astronaut within range in the player's current room, if any. */
  nearestAstronaut(): AstronautId | null {
    const zone = this.zoneAt(this.pos);
    if (zone === CORRIDOR) return null;
    let best: AstronautId | null = null;
    let bestD = Infinity;
    this.map.geometry.astronauts.forEach((a, id) => {
      if (this.run.rescued & (1 << id) || this.map.logical.astronauts[id]!.room !== zone) return;
      const d = Math.hypot(a.x - this.pos.x, a.y - this.pos.y);
      if (d <= RESCUE_RANGE && (d < bestD || (d === bestD && id < best!))) { best = id; bestD = d; }
    });
    return best;
  }

  nearConsole(): boolean {
    const c = this.map.geometry.podConsole;
    return this.zoneAt(this.pos) === this.map.logical.pod && Math.hypot(c.x - this.pos.x, c.y - this.pos.y) <= CONSOLE_RANGE;
  }

  private apply(action: Action, events: SessionEvent[]): boolean {
    const r = step(this.map.logical, this.run, action);
    if (!r.ok) { events.push({ kind: 'blocked', reason: r.reason }); return false; }
    this.run = r.state;
    this.actions.push(action);
    events.push(r.event);
    return true;
  }

  /** Advances one fixed tick. Returns what happened (for HUD, sound and tests). */
  tick(input: TickInput): SessionEvent[] {
    const events: SessionEvent[] = [];
    this.prevPos = this.pos;
    if (this.status !== 'playing') return events;
    this.time += TICK;
    this.lock = Math.max(0, this.lock - TICK);

    // Movement + room tracking.
    this.moving = false;
    if (input.dir) {
      this.facing = input.dir;
      const diagonal = input.dir2 && (input.dir === 'left' || input.dir === 'right') !== (input.dir2 === 'left' || input.dir2 === 'right');
      const { pos } = diagonal
        ? moveDiagonal(this.pos, input.dir, input.dir2!, SPEED * TICK, this.solid)
        : moveStep(this.pos, input.dir, SPEED * TICK, this.solid);
      this.moving = pos.x !== this.pos.x || pos.y !== this.pos.y;
      this.pos = pos;
      const zr = enterZone(this.map.logical, this.run, this.tracker, this.zoneAt(this.pos));
      if (zr.kind === 'entered') {
        this.run = zr.state;
        this.actions.push({ kind: 'enter', to: zr.tracker.lastRoom });
        events.push(zr.event);
      } else if (zr.kind === 'blocked') {
        // Physics closes unaffordable doors, so this should never happen; refuse the move if it does.
        this.pos = this.prevPos;
        events.push({ kind: 'blocked', reason: zr.reason });
      }
      this.tracker = zr.tracker;
    }

    // Interaction.
    const astro = this.nearestAstronaut();
    this.prompt = astro !== null
      ? { kind: 'rescue', astronaut: astro, affordable: canRescue(this.map.logical, this.run, astro) === null }
      : this.nearConsole() ? { kind: 'pod' } : null;
    if (input.interact && this.lock === 0 && this.prompt) {
      if (this.prompt.kind === 'rescue') {
        if (this.apply({ kind: 'rescue', astronaut: this.prompt.astronaut }, events)) this.lock = RESCUE_LOCK;
      } else if (this.apply({ kind: 'activatePod' }, events)) {
        this.status = 'escaped';
      }
    }

    this.recordTrail();

    if (this.status === 'playing' && !this.podLost && isStranded(this.map.logical, this.run)) {
      this.podLost = true; // a warning only: the run goes on until the battery is spent
      events.push({ kind: 'podLost' });
    }
    if (this.status === 'playing' && isDepleted(this.map.logical, this.run)) {
      this.status = 'stranded';
      events.push({ kind: 'stranded', room: this.tracker.lastRoom, battery: this.run.battery });
    }
    return events;
  }

  private recordTrail(): void {
    const last = this.trail[this.trail.length - 1]!;
    const step = this.actions.length;
    if (this.trail.length >= MAX_TRAIL) return;
    if (step !== last.step || Math.hypot(this.pos.x - last.x, this.pos.y - last.y) >= TRAIL_SPACING) {
      this.trail.push({ x: this.pos.x, y: this.pos.y, step });
    }
  }

  /** Sanity check used by tests: the player never overlaps anything solid. */
  inSolid(): boolean {
    return overlapsSolid(this.pos.x, this.pos.y, this.solid);
  }
}

export { DIR_VECTOR };
