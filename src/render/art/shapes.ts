// Shared 3/4 drawing primitives used by every prop painter (one light model, one outline style).

import { mix } from './palette';

type Ctx = CanvasRenderingContext2D;

/** Metres to world units (docs/world-scale.md). */
export const M = 16;
export const OUT = 'rgba(30,24,34,0.6)';

/** A box in 3/4: top face lifted by h, front face below it, bevel and outline. */
export function box(ctx: Ctx, x: number, y: number, w: number, d: number, h: number, top: string | CanvasGradient, front: string, r = 0): void {
  const fg = ctx.createLinearGradient(0, y + d - h, 0, y + d);
  fg.addColorStop(0, front);
  fg.addColorStop(1, mix(front, '#1a1520', 0.3));
  ctx.fillStyle = fg;
  ctx.beginPath(); ctx.roundRect(x, y + d - h, w, h, [0, 0, r, r]); ctx.fill();
  ctx.fillStyle = top;
  ctx.beginPath(); ctx.roundRect(x, y - h, w, d, r); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.fillRect(x + r * 0.5, y - h, Math.max(0, w - r), Math.max(1, d * 0.05));
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(x, y + d - h - 0.5, w, Math.max(1, h * 0.05));
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x + 0.5, y - h + 0.5, Math.max(1, w - 1), Math.max(1, d + h - 1), r); ctx.stroke();
}

/** Vertical cylinder standing at (cx, baseY). */
export function cylinder(ctx: Ctx, cx: number, baseY: number, r: number, h: number, color: string): void {
  const ry = r * 0.42;
  const g = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
  g.addColorStop(0, mix(color, '#1a1520', 0.35));
  g.addColorStop(0.32, mix(color, '#ffffff', 0.28));
  g.addColorStop(1, mix(color, '#1a1520', 0.45));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx - r, baseY - h);
  ctx.lineTo(cx - r, baseY);
  ctx.ellipse(cx, baseY, r, ry, 0, Math.PI, 0, true);
  ctx.lineTo(cx + r, baseY - h);
  ctx.fill();
  ctx.strokeStyle = OUT; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = mix(color, '#ffffff', 0.2);
  ctx.beginPath(); ctx.ellipse(cx, baseY - h, r, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

/** A dark display with a bezel (content is drawn by the animated pass). */
export function screen(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = '#2e333a';
  ctx.beginPath(); ctx.roundRect(x - 1, y - 1, w + 2, h + 2, Math.min(w, h) * 0.12); ctx.fill();
  ctx.fillStyle = '#142226';
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
}

/** A trace/waveform inside a screen rectangle. */
export function trace(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, time: number, seed: number, spiky: boolean): void {
  if (w <= 2 || h <= 2) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = '#132a2f';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, h * 0.06);
  ctx.beginPath();
  for (let j = 0; j <= 18; j++) {
    const u = j / 18, ph = (u * 5 + time * 1.3 + seed) % 5;
    const spike = spiky && ph > 2.4 && ph < 2.9 ? -Math.sin((ph - 2.4) * Math.PI * 2) * 0.32 : 0;
    const yy = y + h * (0.6 + spike + (spiky ? 0.03 * Math.sin(u * 30) : 0.18 * Math.sin(u * 9 + time * 2 + seed)));
    if (j === 0) ctx.moveTo(x + u * w, yy); else ctx.lineTo(x + u * w, yy);
  }
  ctx.stroke();
  ctx.restore();
}

/** A small round status light with an optional soft glow. */
export function lamp(ctx: Ctx, x: number, y: number, r: number, color: string, glow: boolean): void {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  if (!glow) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
  g.addColorStop(0, color.startsWith('#') ? `${color}66` : color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
}
