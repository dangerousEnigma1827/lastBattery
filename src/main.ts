/// <reference types="vite/client" />
// Browser entry for the Phase 3 greybox: wires keyboard input, the fixed-step loop and the renderer.
// URL options: ?seed=LB-XXXX&d=easy|normal|hard (reproduce a map), &debug=1.

import { parseSeed } from './core/rng';
import { followCamera, snapCamera, type Camera } from './game/camera';
import { CAPTURED_KEYS, InputState } from './game/input';
import { GameSession, TICK } from './game/session';
import { DIFFICULTIES, type Difficulty } from './gen/difficulty';
import { generateMap, newSeed } from './gen/generate';
import { CELL } from './gen/geometry';
import { drawDynamic, drawHud, drawStatic, type Floater } from './render/greybox';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const params = new URLSearchParams(location.search);
let difficulty: Difficulty = DIFFICULTIES.includes(params.get('d') as Difficulty) ? (params.get('d') as Difficulty) : 'normal';
let debug = params.get('debug') === '1';

const input = new InputState();
let session!: GameSession;
const camera: Camera = { x: 0, y: 0 };
let staticLayer: HTMLCanvasElement | null = null;
let staticKey = '';
const floaters: Floater[] = [];
let notice: { text: string; until: number; confirm?: 'restart' | 'new' } | null = null;
let accumulator = 0;
let last = performance.now();
let elapsed = 0;

function start(seed: bigint): void {
  const map = generateMap(seed, difficulty);
  session = new GameSession(map);
  floaters.length = 0;
  staticLayer = null;
  history.replaceState(null, '', `?seed=${map.seedCode}&d=${difficulty}${debug ? '&debug=1' : ''}`);
  const { viewW, viewH } = view();
  snapCamera(camera, session.pos, viewW, viewH, map.geometry.width * CELL, map.geometry.height * CELL);
}

/** Pixels per cell: show roughly 24 x 15 cells, within readable limits. */
function cellPx(): number {
  return Math.max(28, Math.min(64, Math.round(Math.min(innerWidth / 24, innerHeight / 15))));
}
function view() {
  const k = cellPx() / CELL;
  return { viewW: innerWidth / k, viewH: innerHeight / k };
}

function resize(): void {
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  canvas.style.width = `${innerWidth}px`;
  canvas.style.height = `${innerHeight}px`;
}

function ensureStatic(): HTMLCanvasElement {
  const px = cellPx();
  const key = `${session.map.seedCode}|${difficulty}|${px}`;
  if (!staticLayer || staticKey !== key) {
    const g = session.map.geometry;
    staticLayer = document.createElement('canvas');
    staticLayer.width = g.width * px;
    staticLayer.height = g.height * px;
    drawStatic(staticLayer.getContext('2d')!, session, px);
    staticKey = key;
  }
  return staticLayer;
}

function confirmOr(kind: 'restart' | 'new', action: () => void): void {
  if (session.status !== 'playing' || (notice?.confirm === kind && performance.now() < notice.until)) {
    notice = null;
    action();
  } else {
    notice = { text: kind === 'restart' ? 'Press R again to restart this map' : 'Press N again for a new map', until: performance.now() + 2000, confirm: kind };
  }
}

function handleKeys(): void {
  while (input.takePressed('KeyR')) confirmOr('restart', () => start(parseSeed(session.map.seedCode)!));
  while (input.takePressed('KeyN')) confirmOr('new', () => start(newSeed()));
  while (input.takePressed('KeyG')) { debug = !debug; staticLayer = null; }
}

function frame(now: number): void {
  const dt = Math.min(0.25, (now - last) / 1000); // avoid a spiral after a background tab
  last = now;
  elapsed += dt;
  handleKeys();
  accumulator += dt;
  while (accumulator >= TICK) {
    const events = session.tick({ dir: input.direction(), interact: input.takeInteract() });
    for (const e of events) {
      if (e.kind === 'entered') floaters.push({ x: session.pos.x, y: session.pos.y, text: '−1 move', color: '#93c5fd', age: 0 });
      if (e.kind === 'rescued') floaters.push({ x: session.pos.x, y: session.pos.y, text: '−1 rescue', color: '#fcd34d', age: 0 });
    }
    accumulator -= TICK;
  }
  for (const f of floaters) f.age += dt;
  while (floaters.length && floaters[0]!.age > 1.2) floaters.shift();
  if (notice && now > notice.until) notice = null;

  const px = cellPx();
  const k = px / CELL;
  const { viewW, viewH } = view();
  const g = session.map.geometry;
  followCamera(camera, session.pos, dt, viewW, viewH, g.width * CELL, g.height * CELL);

  const dpr = canvas.width / innerWidth;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#070a10';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  const ox = Math.round(innerWidth / 2 - camera.x * k), oy = Math.round(innerHeight / 2 - camera.y * k);
  ctx.translate(ox, oy);
  ctx.drawImage(ensureStatic(), 0, 0);
  drawDynamic(ctx, session, { cellPx: px, debug, floaters, time: elapsed, alpha: accumulator / TICK });
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawHud(ctx, session, innerWidth, innerHeight, { notice: notice?.text ?? null, difficulty });
  requestAnimationFrame(frame);
}

addEventListener('keydown', (e) => {
  if (CAPTURED_KEYS.has(e.code)) e.preventDefault(); // no page scrolling / button activation
  input.keyDown(e.code, e.repeat);
});
addEventListener('keyup', (e) => input.keyUp(e.code));
addEventListener('blur', () => input.clear());
addEventListener('resize', () => { resize(); staticLayer = null; });

// Dev-only hook so automated browser checks can read state (stripped from production builds).
if (import.meta.env.DEV) (window as unknown as { __lastBattery: unknown }).__lastBattery = { get session() { return session; }, start: (code: string) => start(parseSeed(code)!) };

resize();
start(parseSeed(params.get('seed') ?? '') ?? newSeed());
requestAnimationFrame(frame);
