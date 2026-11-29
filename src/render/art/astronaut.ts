// Original astronaut, drawn in code at any scale. Feet at (0, 0); "up" is negative y.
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

const OUTLINE = '#2b2530';

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function fillStroke(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, lw = 0.9) {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
}

function bodyGradient(ctx: CanvasRenderingContext2D, suit: Suit, x0: number, y0: number, x1: number, y1: number) {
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
  const g = ctx.createRadialGradient(1, 0.5, 0, 1, 0.5, 8 * scale);
  g.addColorStop(0, 'rgba(24,16,30,0.42)');
  g.addColorStop(1, 'rgba(24,16,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(1, 0.5, 8 * scale, 3 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function batteryCells(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, frac: number, time: number) {
  const n = 4;
  const lit = Math.ceil(frac * n - 1e-9);
  const low = frac <= 0.25;
  ctx.fillStyle = '#1f2328';
  rr(ctx, x, y, w, h, 0.8);
  ctx.fill();
  const gap = 0.5, cw = (w - gap * (n + 1)) / n;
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
  fillStroke(ctx, g, 0.8);
  // Reflection streak that drifts slowly.
  const s = (Math.sin(time * 0.7) + 1) / 2;
  ctx.save();
  rr(ctx, x, y, w, h, h * 0.48);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(x + w * (0.25 + 0.15 * s), y + h * 0.3, w * 0.22, h * 0.16, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(x + w * (0.55 + 0.1 * s), y + h * 0.15, w * 0.07, h * 0.7);
  ctx.restore();
}

function helmet(ctx: CanvasRenderingContext2D, suit: Suit, cx: number, cy: number) {
  const g = ctx.createRadialGradient(cx - 2.5, cy - 3, 1, cx, cy, 8);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.45, suit.body);
  g.addColorStop(1, suit.shade);
  ctx.beginPath();
  ctx.arc(cx, cy, 7.4, 0, Math.PI * 2);
  fillStroke(ctx, g);
}

function limb(ctx: CanvasRenderingContext2D, suit: Suit, px: number, py: number, angle: number, w: number, len: number, tip: string) {
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);
  rr(ctx, -w / 2, 0, w, len, w / 2);
  fillStroke(ctx, bodyGradient(ctx, suit, -w, 0, w, len), 0.8);
  ctx.fillStyle = tip;
  rr(ctx, -w / 2 - 0.2, len - 2.6, w + 0.4, 2.8, 1.2);
  ctx.fill();
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.restore();
}

/** Draws the astronaut with feet at screen (x, y), scaled by k (screen px per world unit). */
export function drawAstronaut(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, suit: Suit, p: AstronautPose): void {
  const w = p.walkBlend;
  const stride = Math.sin(p.walkPhase);
  const bob = -Math.abs(Math.cos(p.walkPhase)) * 1.1 * w;
  const breathe = Math.sin(p.time * 2.3) * 0.35 * (1 - w);
  const boot = '#4a4550';
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.translate(0, -p.lift);
  ctx.lineJoin = 'round';
  const facing = p.facing;
  const mirrored = facing === 'left';
  if (mirrored) ctx.scale(-1, 1);
  const torsoTop = -19 + bob + breathe;

  if (facing === 'down' || facing === 'up') {
    const front = facing === 'down';
    // Legs: alternate lift and a small sway.
    for (const side of [-1, 1]) {
      const lift = Math.max(0, stride * side) * 2.2 * w;
      ctx.save();
      ctx.translate(side * 2.6, -9 + bob * 0.5 - lift);
      rr(ctx, -1.9, 0, 3.8, 9 + lift * 0.2, 1.8);
      fillStroke(ctx, bodyGradient(ctx, p.waving ? suit : suit, -2, 0, 2, 9), 0.8);
      ctx.fillStyle = boot;
      rr(ctx, -2.2, 6.4 + lift * 0.2, 4.4, 3, 1.3);
      ctx.fill();
      ctx.restore();
    }
    // Backpack behind (front view shows its edges; back view shows it fully, later).
    if (front) {
      ctx.fillStyle = suit.shade;
      rr(ctx, -7.6, torsoTop + 1.5, 15.2, 9.5, 3);
      fillStroke(ctx, suit.shade, 0.8);
    }
    // Torso.
    rr(ctx, -6.2, torsoTop, 12.4, 11.5, 4.2);
    fillStroke(ctx, bodyGradient(ctx, suit, -6, torsoTop, 6, torsoTop + 11));
    // Belt / accent band.
    ctx.fillStyle = suit.accent;
    ctx.fillRect(-6, torsoTop + 8.3, 12, 1.6);
    if (front) {
      // Chest panel with a small status light.
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      rr(ctx, -2.8, torsoTop + 2.6, 5.6, 3.6, 1);
      ctx.fill();
      ctx.fillStyle = p.waving ? (Math.sin(p.time * 5) > 0 ? '#ff6b5b' : '#7a2a22') : '#7fe08a';
      ctx.beginPath();
      ctx.arc(1.2, torsoTop + 4.4, 0.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Back view: the battery backpack is the focal point.
      rr(ctx, -6.4, torsoTop + 0.6, 12.8, 10.6, 2.6);
      fillStroke(ctx, bodyGradient(ctx, suit, -6, torsoTop, 6, torsoTop + 10));
      ctx.fillStyle = suit.accent;
      ctx.fillRect(-6.4, torsoTop + 1.8, 12.8, 1.2);
      if (p.battery !== null) batteryCells(ctx, -4.6, torsoTop + 4, 9.2, 4.6, p.battery, p.time);
      else { ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(-4.6, torsoTop + 4, 9.2, 4.6); }
    }
    // Arms swing opposite to legs.
    const swing = stride * 0.45 * w;
    if (p.waving) {
      limb(ctx, suit, -6.6, torsoTop + 2.2, 0.15 - swing, 3.4, 8, suit.accent);
      // Raised arm waving outward (negative angle = up and to the right).
      const wave = -(Math.PI - 0.75) + Math.sin(p.time * 7) * 0.4;
      limb(ctx, suit, 6.6, torsoTop + 2.2, wave, 3.4, 8, suit.accent);
    } else {
      limb(ctx, suit, -6.6, torsoTop + 2.2, 0.12 + swing, 3.4, 8, suit.accent);
      limb(ctx, suit, 6.6, torsoTop + 2.2, -0.12 - swing, 3.4, 8, suit.accent);
    }
    // Collar + helmet.
    rr(ctx, -4.8, torsoTop - 1.8, 9.6, 3.2, 1.5);
    fillStroke(ctx, suit.shade, 0.8);
    const hy = torsoTop - 6.2;
    helmet(ctx, suit, 0, hy);
    if (front) visor(ctx, suit, -5.6, hy - 3.2, 11.2, 6.6, p.time);
    else {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath();
      ctx.arc(0, hy + 1, 4.2, 0, Math.PI);
      ctx.fill();
    }
    if (p.waving) beacon(ctx, 0, hy - 7.6, p.time);
  } else {
    // Side view (right; left is mirrored).
    const legSwing = stride * 0.55 * w;
    for (const [side, a] of [[-1, -legSwing], [1, legSwing]] as const) {
      ctx.save();
      ctx.translate(side * 0.8, -9 + bob * 0.5);
      ctx.rotate(a);
      rr(ctx, -1.9, 0, 3.8, 9, 1.8);
      fillStroke(ctx, side < 0 ? suit.shade : bodyGradient(ctx, suit, -2, 0, 2, 9), 0.8);
      ctx.fillStyle = boot;
      rr(ctx, -2.1, 6.4, 5, 3, 1.3);
      ctx.fill();
      ctx.restore();
    }
    const swing = -stride * 0.5 * w;
    // Far arm (behind the body).
    limb(ctx, { ...suit, body: suit.shade }, 0.5, torsoTop + 2.6, p.waving ? 0.2 : -swing, 3.2, 7.6, suit.accent);
    // Backpack on the back (left side when facing right).
    rr(ctx, -9.2, torsoTop + 0.4, 5.6, 10.5, 2.2);
    fillStroke(ctx, bodyGradient(ctx, suit, -9, torsoTop, -4, torsoTop + 10));
    if (p.battery !== null) batteryCells(ctx, -8.6, torsoTop + 3, 4.4, 2.6, p.battery, p.time);
    // Torso.
    rr(ctx, -5, torsoTop, 10, 11.5, 4);
    fillStroke(ctx, bodyGradient(ctx, suit, -5, torsoTop, 5, torsoTop + 11));
    ctx.fillStyle = suit.accent;
    ctx.fillRect(-5, torsoTop + 8.3, 10, 1.6);
    // Near arm.
    if (p.waving) limb(ctx, suit, 1, torsoTop + 2.4, -(Math.PI - 0.75) + Math.sin(p.time * 7) * 0.4, 3.4, 8, suit.accent);
    else limb(ctx, suit, 0.8, torsoTop + 2.6, swing, 3.4, 8, suit.accent);
    rr(ctx, -4.4, torsoTop - 1.8, 8.8, 3.2, 1.5);
    fillStroke(ctx, suit.shade, 0.8);
    const hy = torsoTop - 6.2;
    helmet(ctx, suit, 0, hy);
    visor(ctx, suit, 0.6, hy - 3.1, 6.6, 6.4, p.time);
    if (p.waving) beacon(ctx, -1, hy - 7.6, p.time);
  }
  ctx.restore();
}

function beacon(ctx: CanvasRenderingContext2D, x: number, y: number, time: number) {
  const on = Math.sin(time * 5) > 0;
  ctx.fillStyle = '#4a4550';
  ctx.fillRect(x - 0.6, y, 1.2, 2.2);
  ctx.beginPath();
  ctx.arc(x, y, 1.3, 0, Math.PI * 2);
  ctx.fillStyle = on ? '#ff6b5b' : '#8a2f26';
  ctx.fill();
  if (on) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, 6);
    g.addColorStop(0, 'rgba(255,107,91,0.45)');
    g.addColorStop(1, 'rgba(255,107,91,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
  }
}
