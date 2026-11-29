// Browser game loop: owns the canvas, keyboard input, camera and the session.
// React talks to it through start/setRunning and reads a HUD snapshot store that only
// changes when something visible changes (never 60 times a second).

import type { RunConfig } from '../app/screenMachine';
import { generateMap } from '../gen/generate';
import { CELL } from '../gen/geometry';
import { makePrototypeMap } from '../gen/prototype';
import { GameAudio } from '../audio/gameAudio';
import { audio } from '../audio/engine';
import { LOW_WALL_H, WALL_H } from '../render/art/palette';
import { IllustratedRenderer } from '../render/art/scene';
import { drawDynamic, drawStatic, type Floater } from '../render/greybox';
import { followCamera, frameTarget, snapCamera, type Camera, type Extent } from './camera';

/** Furthest the camera zooms out to fit a large room (keeps the crew readable). */
const MIN_ZOOM = 0.72;
import { buildHud, sameHud, type HudSnapshot } from './hud';
import { CAPTURED_KEYS, InputState } from './input';
import { GameSession, TICK } from './session';

export interface ControllerCallbacks {
  /** The run finished (after a short beat so the player sees what happened). */
  onEnded(outcome: 'escaped' | 'stranded'): void;
  onPauseRequest(): void;
  onRestartRequest(): void;
  onMapRequest(): void;
}

/** Delay between the run ending and the end screen. */
export const END_DELAY = 0.9;

export class GameController {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly input = new InputState();
  private readonly camera: Camera = { x: 0, y: 0 };
  private readonly floaters: Floater[] = [];
  private session: GameSession | null = null;
  private art: IllustratedRenderer | null = null;
  /** 'illustrated' = Phase 5 renderer; 'greybox' = Phase 3 renderer. */
  renderer: 'greybox' | 'illustrated' = 'illustrated';
  private readonly sound = new GameAudio();
  /** Extra zoom-out (<= 1) so a whole room fits the usable view; smoothed between rooms. */
  private zoom = 1;
  private run: RunConfig | null = null;
  private running = false;
  private debug = false;
  private staticLayer: HTMLCanvasElement | null = null;
  private staticKey = '';
  private accumulator = 0;
  private last = 0;
  private elapsed = 0;
  /** Seconds left before reporting the finished run; null while still playing. */
  private endCountdown: number | null = null;
  private endFired = false;
  private deduction: HudSnapshot['lastDeduction'] = null;
  private snapshot: HudSnapshot | null = null;
  private readonly listeners = new Set<() => void>();
  private raf = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly cb: ControllerCallbacks) {
    this.ctx = canvas.getContext('2d')!;
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('blur', this.onBlur);
    addEventListener('resize', this.onResize);
    this.onResize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    removeEventListener('keydown', this.onKeyDown);
    removeEventListener('keyup', this.onKeyUp);
    removeEventListener('blur', this.onBlur);
    removeEventListener('resize', this.onResize);
    this.listeners.clear();
  }

  /** Builds the map for this run (deterministic from seed + difficulty) and resets everything. */
  start(run: RunConfig): void {
    this.run = run;
    this.session = new GameSession(run.prototype ? makePrototypeMap() : generateMap(run.seed, run.difficulty));
    this.art = run.prototype || this.renderer === 'illustrated' ? new IllustratedRenderer(this.session) : null;
    this.floaters.length = 0;
    this.sound.reset();
    this.staticLayer = null;
    this.accumulator = 0;
    this.endCountdown = null;
    this.endFired = false;
    this.deduction = null;
    this.input.clear();
    this.zoom = 1;
    this.zoom = this.desiredZoom(this.session.pos);
    const { viewW, viewH, room } = this.view();
    const g = this.session.map.geometry;
    snapCamera(this.camera, this.cameraTarget(this.session.pos), viewW, viewH, g.width * CELL, g.height * CELL, room);
    this.publish(true);
  }

  /** Simulation advances only while running (playing screen). Input is dropped when paused. */
  setRunning(running: boolean): void {
    if (running === this.running) return;
    this.running = running;
    this.input.clear();
    this.last = performance.now();
    if (running) this.canvas.focus();
  }

  getSession(): GameSession | null { return this.session; }

  readonly subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  readonly getSnapshot = (): HudSnapshot | null => this.snapshot;

  private publish(force = false): void {
    if (!this.session || !this.run) return;
    const next = buildHud(this.session, this.run.difficulty, this.deduction);
    if (!force && this.snapshot && sameHud(this.snapshot, next)) return;
    this.snapshot = next;
    for (const l of this.listeners) l();
  }

  private cellPx(): number {
    // About 21 x 12.5 cells on screen (docs/world-scale.md), readable on small and large windows.
    return Math.max(34, Math.min(72, Math.round(Math.min(innerWidth / 21, innerHeight / 12.5))));
  }
  /** Screen pixels covered by the HUD at the top (measured) and bottom (footer and prompt). */
  /** Screen pixels the HUD covers: the top bar, the footer, and the mini map on the right. */
  private insets(): { top: number; bottom: number; right: number } {
    let top = 0;
    for (const el of document.querySelectorAll('.hud-battery, .hud-sign, .hud-crew')) top = Math.max(top, el.getBoundingClientRect().bottom);
    const mini = document.querySelector('.hud-minimap')?.getBoundingClientRect();
    // The mini map only narrows the view where it sits below the top bar (on wide screens).
    const right = mini && mini.width > 0 && innerWidth > 760 ? innerWidth - mini.left + 8 : 0;
    return { top: Math.min((top || 132) + 8, innerHeight * 0.45), bottom: 52, right };
  }

  private view() {
    const k = (this.cellPx() * this.zoom) / CELL;
    const inset = this.insets();
    // Headroom so the HUD never covers the ship's edge rooms; the usable view is what the HUD leaves free.
    const room = { top: inset.top / k, bottom: inset.bottom / k };
    return {
      viewW: innerWidth / k, viewH: innerHeight / k, room,
      usableW: (innerWidth - inset.right) / k, usableH: (innerHeight - inset.top - inset.bottom) / k,
      shiftX: inset.right / 2 / k, shiftY: (inset.top - inset.bottom) / 2 / k,
    };
  }

  /**
   * Where the camera centre should be. Rooms are framed as a whole when they fit the usable view;
   * in 3/4 everything rises northwards, so the frame includes the back wall's full height.
   */
  private cameraTarget(p: { x: number; y: number }) {
    const { usableW, usableH, shiftX, shiftY } = this.view();
    const extent = this.roomExtent(p);
    const lift = this.art ? 2 * CELL : 0;
    const t = frameTarget({ x: p.x, y: p.y - (extent ? 0 : lift) }, extent, usableW, usableH);
    return { x: t.x + shiftX, y: t.y - shiftY };
  }

  /** What must be visible to show the player's room (walls included), or null in corridors. */
  private roomExtent(p: { x: number; y: number }): Extent | null {
    const g = this.session?.map.geometry;
    if (!g || !this.art) return null;
    const r = g.roomOf[Math.floor(p.y / CELL) * g.width + Math.floor(p.x / CELL)] ?? -1;
    const rect = r >= 0 ? g.rooms[r] : undefined;
    if (!rect) return null;
    return {
      x0: (rect.x - 1.4) * CELL, x1: (rect.x + rect.w + 1.4) * CELL,
      y0: (rect.y - 1) * CELL - WALL_H - 6, y1: (rect.y + rect.h + 1) * CELL + LOW_WALL_H,
    };
  }

  /** Zoom that fits the player's room into the area the HUD leaves free (never below MIN_ZOOM). */
  private desiredZoom(p: { x: number; y: number }): number {
    const e = this.roomExtent(p);
    if (!e) return this.zoom; // corridors keep the current zoom: no pumping at every doorway
    const kb = this.cellPx() / CELL, inset = this.insets();
    const fit = Math.min((innerWidth - inset.right - 24) / ((e.x1 - e.x0) * kb), (innerHeight - inset.top - inset.bottom) / ((e.y1 - e.y0) * kb));
    return Math.min(1, Math.max(MIN_ZOOM, fit));
  }

  private readonly onResize = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.round(innerWidth * dpr);
    this.canvas.height = Math.round(innerHeight * dpr);
    this.canvas.style.width = `${innerWidth}px`;
    this.canvas.style.height = `${innerHeight}px`;
    this.staticLayer = null;
  };

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (!this.running) return; // menus handle their own keys
    if (CAPTURED_KEYS.has(e.code)) e.preventDefault(); // no page scrolling / button activation
    if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); if (!e.repeat) this.cb.onPauseRequest(); return; }
    if (e.code === 'KeyR') { if (!e.repeat) this.cb.onRestartRequest(); return; }
    if (e.code === 'KeyM' || e.code === 'Tab') { e.preventDefault(); if (!e.repeat) this.cb.onMapRequest(); return; }
    if (e.code === 'KeyG') { if (!e.repeat) this.debug = !this.debug; return; }
    this.input.keyDown(e.code, e.repeat);
  };
  private readonly onKeyUp = (e: KeyboardEvent) => this.input.keyUp(e.code);
  private readonly onBlur = () => {
    this.input.clear();
    if (this.running) this.cb.onPauseRequest(); // switching away pauses the game
  };

  private ensureStatic(px: number): HTMLCanvasElement {
    const s = this.session!;
    const key = `${s.map.seedCode}|${this.run!.difficulty}|${this.run!.attempt}|${px}`;
    if (!this.staticLayer || this.staticKey !== key) {
      const g = s.map.geometry;
      this.staticLayer = document.createElement('canvas');
      this.staticLayer.width = g.width * px;
      this.staticLayer.height = g.height * px;
      drawStatic(this.staticLayer.getContext('2d')!, s, px);
      this.staticKey = key;
    }
    return this.staticLayer;
  }

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    // A slow frame (tab switch, first raster) just slows time briefly; it never makes the player jump.
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const s = this.session;
    if (!s) return;

    if (this.running) {
      this.elapsed += dt;
      this.accumulator += dt;
      while (this.accumulator >= TICK) {
        const events = s.tick({ dir: this.input.direction(), dir2: this.input.secondary(), interact: this.input.takeInteract() });
        this.sound.events(events, s);
        for (const e of events) {
          if (e.kind === 'entered' || e.kind === 'rescued') {
            const kind = e.kind === 'entered' ? 'move' : 'rescue';
            this.deduction = { id: (this.deduction?.id ?? 0) + 1, kind };
            this.floaters.push({ x: s.pos.x, y: s.pos.y, text: kind === 'move' ? '−1 room' : '−1 rescue', color: kind === 'move' ? '#ffcf73' : '#8ff0bd', age: 0 });
          }
        }
        this.accumulator -= TICK;
      }
      this.sound.frame(s, dt);
      for (const f of this.floaters) f.age += dt;
      while (this.floaters.length && this.floaters[0]!.age > 1.2) this.floaters.shift();
      if (s.status !== 'playing' && !this.endFired) {
        this.endCountdown = (this.endCountdown ?? END_DELAY) - dt;
        if (this.endCountdown <= 0) {
          this.endFired = true;
          this.cb.onEnded(s.status === 'escaped' ? 'escaped' : 'stranded');
        }
      }
      this.publish();
    }

    const px = this.cellPx();
    if (this.running) this.zoom += (this.desiredZoom(s.pos) - this.zoom) * (1 - Math.exp(-3 * dt));
    const z = this.art ? this.zoom : 1;
    const k = (px * z) / CELL;
    const { viewW, viewH, room } = this.view();
    const g = s.map.geometry;
    followCamera(this.camera, this.cameraTarget(s.pos), this.running ? dt : 0, viewW, viewH, g.width * CELL, g.height * CELL, room);
    const dpr = this.canvas.width / innerWidth;
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    const ox = Math.round(innerWidth / 2 - this.camera.x * k), oy = Math.round(innerHeight / 2 - this.camera.y * k);
    ctx.translate(ox, oy);
    const alpha = this.running ? this.accumulator / TICK : 1;
    if (this.art) {
      // Static art is cached at the base scale; the room-fit zoom is a canvas scale on top.
      ctx.scale(z, z);
      this.art.draw(ctx, {
        cellPx: px, time: this.elapsed, dt: this.running ? dt : 0, alpha, floaters: this.floaters,
        onDoor: (opening) => audio.play(opening ? 'doorOpen' : 'doorClose'),
        view: { x0: -ox / z, y0: -oy / z, x1: (innerWidth - ox) / z, y1: (innerHeight - oy) / z },
      });
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const v = ctx.createRadialGradient(innerWidth / 2, innerHeight / 2, Math.min(innerWidth, innerHeight) * 0.35, innerWidth / 2, innerHeight / 2, Math.max(innerWidth, innerHeight) * 0.75);
      v.addColorStop(0, 'rgba(10,6,20,0)');
      v.addColorStop(1, 'rgba(10,6,20,0.45)');
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, innerWidth, innerHeight);
    } else {
      ctx.drawImage(this.ensureStatic(px), 0, 0);
      drawDynamic(ctx, s, { cellPx: px, debug: this.debug, floaters: this.floaters, time: this.elapsed, alpha });
    }
  };
}
