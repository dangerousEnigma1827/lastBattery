// Original astronaut, drawn in code at real scale (docs/world-scale.md): ~1.55 m tall,
// 0.55 m shoulders, 0.62 m helmet. Feet at (0, 0); "up" is negative y; 1 unit = 1/16 m.
// Four facings, a walk cycle, breathing idle, a waving distress idle for stranded crew,
// and a backpack whose battery cells show the player's real remaining battery.

import type { Dir } from '../../game/physics';
import type { Suit } from './palette';

export interface AstronautPose {
  readonly facing: Dir;
  /** Walk cycle phase in radians (advances with distance walked). */
  readonly walkPhase: number;
  /** 0 = standing, 1 = full walk (blended for smooth start/stop). */
  readonly walkBlend: number;
  /** Seconds, for breathing and small idle motion. */
  readonly time: number;
  /** Stranded crew wave for help. */
  readonly waving: boolean;
  /** Battery fraction shown on the backpack (null = plain backpack). */
  readonly battery: number | null;
  /** Extra lift (world units) for the rescue beam. */
  readonly lift: number;
}

/** Overall height in world units (top of helmet). */
export const ASTRONAUT_HEIGHT = 25;
/** Half width for bounding boxes (arms included). */
export const ASTRONAUT_HALF_W = 6.5;

const OUTLINE = '#2b2530';
const BOOT = '#4a4550';

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function fillStroke(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, lw = 0.55) {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
}

function grad(ctx: CanvasRenderingContext2D, suit: Suit, x0: number, y0: number, x1: number, y1: number) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, suit.body);
  g.addColorStop(1, suit.shade);
  return g;
}

/** Contact shadow under a character (drawn on the floor, before anything stands on it). */
export function drawCharacterShadow(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, scale = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  const g = ctx.createRadialGradient(0.8, 0.4, 0, 0.8, 0.4, 6 * scale);
  g.addColorStop(0, 'rgba(24,16,30,0.45)');
  g.addColorStop(1, 'rgba(24,16,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0.8, 0.4, 6 * scale, 2.2 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function batteryCells(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, frac: number, time: number) {
  const n = 4;
  const lit = Math.ceil(frac * n - 1e-9);
  const low = frac <= 0.25;
  ctx.fillStyle = '#1f2328';
  rr(ctx, x, y, w, h, 0.5);
  ctx.fill();
  const gap = 0.35, cw = (w - gap * (n + 1)) / n;
  for (let i = 0; i < n; i++) {
    const on = i < lit;
    const blink = low && on && Math.sin(time * 6) > 0;
    ctx.fillStyle = on ? (low ? (blink ? '#ff8a6b' : '#c9432e') : '#7fe08a') : '#3a4048';
    ctx.fillRect(x + gap + i * (cw + gap), y + gap, cw, h - 2 * gap);
  }
}

function visor(ctx: CanvasRenderingContext2D, suit: Suit, x: number, y: number, w: number, h: number, time: number) {
  const g = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  g.addColorStop(0, suit.visorLight);
  g.addColorStop(1, suit.visorDark);
  rr(ctx, x, y, w, h, h * 0.48);
  fillStroke(ctx, g, 0.5);
  const s = (Math.sin(time * 0.7) + 1) / 2;
  ctx.save();
  rr(ctx, x, y, w, h, h * 0.48);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(x + w * (0.26 + 0.14 * s), y + h * 0.3, w * 0.2, h * 0.15, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(x + w * (0.56 + 0.1 * s), y + h * 0.15, w * 0.06, h * 0.7);
  ctx.restore();
}

function helmet(ctx: CanvasRenderingContext2D, suit: Suit, cx: number, cy: number, r: number) {
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, 0.5, cx, cy, r * 1.1);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.45, suit.body);
  g.addColorStop(1, suit.shade);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  fillStroke(ctx, g);
  // Helmet ridge (a seam over the top): gives it a manufactured, non-blob silhouette.
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.15, r * 0.92, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
}

function limb(ctx: CanvasRenderingContext2D, suit: Suit, px: number, py: number, angle: number, w: number, len: number, tip: string) {
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);
  rr(ctx, -w / 2, 0, w, len, w / 2);
  fillStroke(ctx, grad(ctx, suit, -w, 0, w, len));
  ctx.fillStyle = tip;
  rr(ctx, -w / 2 - 0.1, len - 1.9, w + 0.2, 2, 0.9);
  ctx.fill();
  ctx.lineWidth = 0.45;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.restore();
}

/** Draws the astronaut with feet at screen (x, y), scaled by k (screen px per world unit). */
export function drawAstronaut(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, suit: Suit, p: AstronautPose): void {
  const w = p.walkBlend;
  const stride = Math.sin(p.walkPhase);
  const bob = -Math.abs(Math.cos(p.walkPhase)) * 0.7 * w;
  const breathe = Math.sin(p.time * 2.3) * 0.25 * (1 - w);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.translate(0, -p.lift);
  ctx.lineJoin = 'round';
  const facing = p.facing;
  if (facing === 'left') ctx.scale(-1, 1);
  // Proportions (world units): legs 7.5, torso 9, helmet radius 5.
  const torsoTop = -16 + bob + breathe;
  const hr = 5;
  const hy = torsoTop - 4.2;
  const waveAngle = -(Math.PI - 0.75) + Math.sin(p.time * 7) * 0.4;

  if (facing === 'down' || facing === 'up') {
    const front = facing === 'down';
    for (const side of [-1, 1]) {
      const lift = Math.max(0, stride * side) * 1.5 * w;
      ctx.save();
      ctx.translate(side * 1.9, -7.6 + bob * 0.5 - lift);
      rr(ctx, -1.45, 0, 2.9, 7.6 + lift * 0.2, 1.4);
      fillStroke(ctx, grad(ctx, suit, -1.5, 0, 1.5, 7.6));
      ctx.fillStyle = BOOT;
      rr(ctx, -1.7, 5.5 + lift * 0.2, 3.4, 2.2, 1);
      ctx.fill();
      ctx.restore();
    }
    if (front) {
      rr(ctx, -5.4, torsoTop + 1.2, 10.8, 7, 2.2);
      fillStroke(ctx, suit.shade);
    }
    rr(ctx, -4.5, torsoTop, 9, 9.2, 3.2);
    fillStroke(ctx, grad(ctx, suit, -4.5, torsoTop, 4.5, torsoTop + 9));
    ctx.fillStyle = suit.accent;
    ctx.fillRect(-4.4, torsoTop + 6.5, 8.8, 1.2);
    if (front) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      rr(ctx, -2, torsoTop + 2, 4, 2.6, 0.7);
      ctx.fill();
      ctx.fillStyle = p.waving ? (Math.sin(p.time * 5) > 0 ? '#ff6b5b' : '#7a2a22') : '#7fe08a';
      ctx.beginPath();
      ctx.arc(0.9, torsoTop + 3.3, 0.55, 0, Math.PI * 2);
      ctx.fill();
    } else {
      rr(ctx, -4.8, torsoTop + 0.4, 9.6, 8.4, 2);
      fillStroke(ctx, grad(ctx, suit, -4.8, torsoTop, 4.8, torsoTop + 8));
      ctx.fillStyle = suit.accent;
      ctx.fillRect(-4.8, torsoTop + 1.3, 9.6, 0.9);
      if (p.battery !== null) batteryCells(ctx, -3.4, torsoTop + 3.2, 6.8, 3.4, p.battery, p.time);
      else { ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(-3.4, torsoTop + 3.2, 6.8, 3.4); }
    }
    const swing = stride * 0.42 * w;
    limb(ctx, suit, -5, torsoTop + 1.6, 0.12 + swing, 2.5, 6.4, suit.accent);
    limb(ctx, suit, 5, torsoTop + 1.6, p.waving ? waveAngle : -0.12 - swing, 2.5, 6.4, suit.accent);
    rr(ctx, -3.5, torsoTop - 1.3, 7, 2.3, 1.1);
    fillStroke(ctx, suit.shade);
    helmet(ctx, suit, 0, hy, hr);
    if (front) visor(ctx, suit, -3.9, hy - 2.3, 7.8, 4.8, p.time);
    else {
      ctx.fillStyle = 'rgba(0,0,0,0.1)';
      ctx.beginPath();
      ctx.arc(0, hy + 0.8, 2.9, 0, Math.PI);
      ctx.fill();
    }
    if (p.waving) beacon(ctx, 0, hy - hr - 0.4, p.time);
  } else {
    const legSwing = stride * 0.5 * w;
    for (const [side, a] of [[-1, -legSwing], [1, legSwing]] as const) {
      ctx.save();
      ctx.translate(side * 0.6, -7.6 + bob * 0.5);
      ctx.rotate(a);
      rr(ctx, -1.45, 0, 2.9, 7.6, 1.4);
      fillStroke(ctx, side < 0 ? suit.shade : grad(ctx, suit, -1.5, 0, 1.5, 7.6));
      ctx.fillStyle = BOOT;
      rr(ctx, -1.6, 5.5, 3.8, 2.2, 1);
      ctx.fill();
      ctx.restore();
    }
    const swing = -stride * 0.45 * w;
    limb(ctx, { ...suit, body: suit.shade }, 0.3, torsoTop + 1.9, p.waving ? 0.2 : -swing, 2.4, 6.2, suit.accent);
    rr(ctx, -6.9, torsoTop + 0.3, 4.2, 8.2, 1.6);
    fillStroke(ctx, grad(ctx, suit, -6.9, torsoTop, -2.7, torsoTop + 8));
    if (p.battery !== null) batteryCells(ctx, -6.5, torsoTop + 2.2, 3.4, 2, p.battery, p.time);
    rr(ctx, -3.7, torsoTop, 7.4, 9.2, 3);
    fillStroke(ctx, grad(ctx, suit, -3.7, torsoTop, 3.7, torsoTop + 9));
    ctx.fillStyle = suit.accent;
    ctx.fillRect(-3.7, torsoTop + 6.5, 7.4, 1.2);
    limb(ctx, suit, 0.6, torsoTop + 1.9, p.waving ? waveAngle : swing, 2.5, 6.4, suit.accent);
    rr(ctx, -3.2, torsoTop - 1.3, 6.4, 2.3, 1.1);
    fillStroke(ctx, suit.shade);
    helmet(ctx, suit, 0, hy, hr);
    visor(ctx, suit, 0.4, hy - 2.3, 4.7, 4.6, p.time);
    if (p.waving) beacon(ctx, -0.8, hy - hr - 0.4, p.time);
  }
  ctx.restore();
}

function beacon(ctx: CanvasRenderingContext2D, x: number, y: number, time: number) {
  const on = Math.sin(time * 5) > 0;
  ctx.fillStyle = '#4a4550';
  ctx.fillRect(x - 0.4, y, 0.8, 1.5);
  ctx.beginPath();
  ctx.arc(x, y, 0.95, 0, Math.PI * 2);
  ctx.fillStyle = on ? '#ff6b5b' : '#8a2f26';
  ctx.fill();
  if (on) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, 4.5);
    g.addColorStop(0, 'rgba(255,107,91,0.45)');
    g.addColorStop(1, 'rgba(255,107,91,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
}
