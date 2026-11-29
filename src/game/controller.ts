// Browser game loop: owns the canvas, keyboard input, camera and the session.
// React talks to it through start/setRunning and reads a HUD snapshot store that only
// changes when something visible changes (never 60 times a second).

import type { RunConfig } from '../app/screenMachine';
import { generateMap } from '../gen/generate';
import { CELL } from '../gen/geometry';
import { makePrototypeMap } from '../gen/prototype';
import { IllustratedRenderer } from '../render/art/scene';
import { drawDynamic, drawStatic, type Floater } from '../render/greybox';
import { followCamera, snapCamera, type Camera } from './camera';
import { buildHud, sameHud, type HudSnapshot } from './hud';
import { CAPTURED_KEYS, InputState } from './input';
import { GameSession, TICK } from './session';

export interface ControllerCallbacks {
  /** The run finished (after a short beat so the player sees what happened). */
  onEnded(outcome: 'escaped' | 'stranded'): void;
  onPauseRequest(): void;
  onRestartRequest(): void;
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
  renderer: 'greybox' | 'illustrated' = 'greybox';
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
    this.staticLayer = null;
    this.accumulator = 0;
    this.endCountdown = null;
    this.endFired = false;
    this.deduction = null;
    this.input.clear();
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
  private view() {
    const k = this.cellPx() / CELL;
    // Headroom so the HUD (top row, prompt at the bottom) never covers the ship's edge rooms.
    const room = { top: (innerWidth < 720 ? 250 : 140) / k, bottom: 110 / k };
    return { viewW: innerWidth / k, viewH: innerHeight / k, room };
  }

  /** In 3/4 everything rises northwards (walls, furniture), so frame a little north of the feet. */
  private cameraTarget(p: { x: number; y: number }) {
    return { x: p.x, y: p.y - (this.art ? 2 * CELL : 0) };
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
        const events = s.tick({ dir: this.input.direction(), interact: this.input.takeInteract() });
        for (const e of events) {
          if (e.kind === 'entered' || e.kind === 'rescued') {
            const kind = e.kind === 'entered' ? 'move' : 'rescue';
            this.deduction = { id: (this.deduction?.id ?? 0) + 1, kind };
            this.floaters.push({ x: s.pos.x, y: s.pos.y, text: kind === 'move' ? '−1 room' : '−1 rescue', color: kind === 'move' ? '#93c5fd' : '#fcd34d', age: 0 });
          }
        }
        this.accumulator -= TICK;
      }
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
    const k = px / CELL;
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
      this.art.draw(ctx, {
        cellPx: px, time: this.elapsed, dt: this.running ? dt : 0, alpha, floaters: this.floaters,
        view: { x0: -ox, y0: -oy, x1: innerWidth - ox, y1: innerHeight - oy },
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
