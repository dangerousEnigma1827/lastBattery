// Furniture and machinery at real scale (docs/world-scale.md). Each prop is drawn at its true size
// inside its logic footprint, backed against the north side, with structure-based silhouettes and
// the shared key light. Static parts render once into a sprite; some kinds add a small animation.

import type { Prop } from '../../gen/geometry';
import { hash2, mix, type RoomTheme } from './palette';

type Ctx = CanvasRenderingContext2D;

/** Metres to world units. */
const M = 16;

/** Real size (width, depth, height in metres) per kind; width runs along the longer footprint side. */
const SIZES: Readonly<Record<string, readonly [number, number, number]>> = {
  medBed: [0.95, 2.05, 0.65], nightstand: [0.6, 0.5, 0.7], scanner: [1.0, 2.2, 1.1], cabinet: [0.9, 0.45, 1.9],
  sink: [0.8, 0.55, 0.9], terminal: [1.4, 0.7, 0.75], desk: [1.4, 0.7, 0.75], monitor: [1.2, 0.6, 0.75], console: [1.4, 0.7, 0.8],
  controlPanel: [1.0, 0.6, 1.0], seatRow: [0.6, 0.6, 1.2], locker: [0.9, 0.5, 1.9], fuelCell: [0.7, 0.7, 1.6],
  coolantTank: [0.8, 0.8, 1.9], specimenTank: [0.7, 0.7, 1.5], plant: [0.45, 0.45, 1.1], ivStand: [0.5, 0.5, 1.7],
  crates: [0.9, 0.9, 0.8], container: [1.8, 0.9, 1.1], barrels: [0.6, 0.6, 0.9], shelf: [1.8, 0.45, 1.9],
  workbench: [1.6, 0.7, 0.85], bunk: [0.9, 2.0, 1.5], table: [1.2, 0.8, 0.75], chartTable: [1.6, 1.0, 0.9],
  serverRack: [0.7, 0.9, 2.0], antennaRack: [0.8, 0.6, 2.0], cryoPod: [0.9, 2.1, 0.9], pipeBank: [1.0, 0.6, 2.0],
  turbine: [1.6, 1.6, 1.8], toolRack: [1.2, 0.4, 1.8],
};
const sizeOf = (kind: string) => SIZES[kind] ?? [0.9, 0.9, 1.0];

/** Height in world units (used for shadows and depth). */
export const propHeight = (kind: string) => sizeOf(kind)[2] * M;

const OUT = 'rgba(30,24,34,0.6)';

/** Footprint in px, with the object's height in px: the shared frame for sprite and overlay. */
export interface PropFrame {
  readonly x: number; // footprint left
  readonly y: number; // footprint top
  readonly w: number;
  readonly d: number; // footprint depth (north-south) in px
  readonly h: number; // object height in px
  readonly s: number; // px per cell
}

export function frameOf(p: Prop, s: number): PropFrame {
  const k = s / 16;
  return { x: p.rect.x * s, y: p.rect.y * s, w: p.rect.w * s, d: p.rect.h * s, h: propHeight(p.kind) * k, s };
}

/** The object's real-size box inside the footprint (centred east-west, backed against the north). */
interface Body { x: number; y: number; w: number; d: number; h: number; s: number }
function body(f: PropFrame, kind: string): Body {
  const k = f.s / 16;
  const [rw, rd, rh] = sizeOf(kind);
  const long = Math.max(rw, rd), short = Math.min(rw, rd);
  const northSouth = f.d > f.w; // the object's long side follows the footprint's long side
  let w = (northSouth ? short : long) * M * k;
  let d = (northSouth ? long : short) * M * k;
  // Never exceed the footprint (minus a small margin); scale down uniformly if it must.
  const pad = f.s * 0.06;
  const scale = Math.min(1, (f.w - pad * 2) / w, (f.d - pad * 2) / d);
  w *= scale; d *= scale;
  return { x: f.x + (f.w - w) / 2, y: f.y + pad, w, d, h: rh * M * k * Math.max(scale, 0.8), s: f.s };
}

/** The real-size object rectangle (px) inside a prop's footprint: used for its contact shadow. */
export function propBody(p: Prop, s: number): { x: number; y: number; w: number; d: number; h: number } {
  const b = body(frameOf(p, s), p.kind);
  return { x: b.x, y: b.y, w: b.w, d: b.d, h: b.h };
}

/** A box in 3/4: top face lifted by h, front face below it, bevel and outline. */
function box(ctx: Ctx, x: number, y: number, w: number, d: number, h: number, top: string | CanvasGradient, front: string, r = 0): void {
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

function cylinder(ctx: Ctx, cx: number, baseY: number, r: number, h: number, color: string): void {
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

function screen(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = '#2e333a';
  ctx.beginPath(); ctx.roundRect(x - 1, y - 1, w + 2, h + 2, Math.min(w, h) * 0.12); ctx.fill();
  ctx.fillStyle = '#142226';
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
}

/** Paints the static prop at frame f. */
export function drawPropStatic(ctx: Ctx, kind: string, f: PropFrame, t: RoomTheme, seed: number): void {
  const b = body(f, kind);
  const { x, y, w, d, h, s } = b;
  ctx.lineJoin = 'round';
  switch (kind) {
    case 'medBed': {
      // Hospital bed: steel frame on castors, raised head section, mattress, folded blanket, rails, chart.
      const leg = Math.max(2, s * 0.05);
      for (const lx of [x + leg, x + w - leg * 2]) {
        ctx.fillStyle = '#7c848d';
        ctx.fillRect(lx, y + d - h * 0.6, leg, h * 0.6);
        ctx.fillStyle = '#2b2d31'; ctx.beginPath(); ctx.arc(lx + leg / 2, y + d - leg * 0.3, leg * 0.9, 0, Math.PI * 2); ctx.fill();
      }
      box(ctx, x, y, w, d - leg, h * 0.62, '#b9c1c9', '#9aa3ad', s * 0.04);
      box(ctx, x + w * 0.05, y + d * 0.02, w * 0.9, d * 0.9, h, '#f6f8f8', '#dfe5e6', s * 0.07);
      const head = d * 0.3;
      box(ctx, x + w * 0.06, y + d * 0.02, w * 0.88, head, h + s * 0.2, '#ffffff', '#e8eded', s * 0.07);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(30,24,34,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(x + w * 0.16, y + d * 0.04 - h - s * 0.2, w * 0.68, head * 0.62, s * 0.07); ctx.fill(); ctx.stroke();
      const by = y + d * 0.42 - h;
      const bg = ctx.createLinearGradient(x, by, x + w, by);
      bg.addColorStop(0, mix(t.accent, '#ffffff', 0.15)); bg.addColorStop(1, mix(t.accent, '#0d2d29', 0.2));
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.roundRect(x + w * 0.05, by, w * 0.9, d * 0.48, s * 0.05); ctx.fill();
      ctx.fillStyle = mix(t.accent, '#ffffff', 0.45);
      ctx.fillRect(x + w * 0.05, by, w * 0.9, d * 0.06);
      ctx.strokeStyle = 'rgba(10,40,36,0.25)';
      for (let i = 1; i < 3; i++) { ctx.beginPath(); ctx.moveTo(x + w * (0.25 * i + 0.1), by + d * 0.1); ctx.lineTo(x + w * (0.25 * i + 0.05), by + d * 0.44); ctx.stroke(); }
      ctx.strokeStyle = '#e8edf1'; ctx.lineWidth = Math.max(1.5, s * 0.03);
      for (const rx of [x + w * 0.02, x + w * 0.98]) { ctx.beginPath(); ctx.moveTo(rx, y + d * 0.2 - h * 0.9); ctx.lineTo(rx, y + d * 0.6 - h * 0.9); ctx.stroke(); }
      box(ctx, x + w * 0.04, y + d * 0.88, w * 0.92, d * 0.08, h * 1.35, '#c7ced5', '#aab3bc', s * 0.02);
      ctx.fillStyle = '#f1ead8'; ctx.fillRect(x + w * 0.38, y + d * 0.96 - h * 1.2, w * 0.24, h * 0.55);
      ctx.fillStyle = 'rgba(60,60,70,0.5)'; for (let i = 0; i < 3; i++) ctx.fillRect(x + w * 0.41, y + d * 0.96 - h * 1.1 + i * h * 0.14, w * 0.18, 1);
      break;
    }
    case 'nightstand': {
      box(ctx, x, y, w, d, h, '#eef1f3', '#d4dade', s * 0.04);
      ctx.strokeStyle = 'rgba(30,24,34,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + 2, y + d - h * 0.55); ctx.lineTo(x + w - 2, y + d - h * 0.55); ctx.stroke();
      ctx.fillStyle = '#9aa3ad'; ctx.fillRect(x + w * 0.42, y + d - h * 0.8, w * 0.16, Math.max(1, h * 0.05));
      ctx.fillStyle = 'rgba(200,230,245,0.9)'; ctx.fillRect(x + w * 0.2, y - h - s * 0.1, s * 0.07, s * 0.1);
      ctx.fillStyle = '#4b5058'; ctx.fillRect(x + w * 0.65, y - h - s * 0.2, s * 0.025, s * 0.2);
      ctx.fillStyle = '#ffe6b0'; ctx.beginPath(); ctx.ellipse(x + w * 0.66, y - h - s * 0.22, s * 0.08, s * 0.045, 0, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'scanner': {
      // Diagnostic pod: plinth, rounded capsule, glass canopy, and a tall overhead scanner arm (a landmark).
      box(ctx, x - w * 0.05, y + d * 0.05, w * 1.1, d * 0.9, h * 0.22, '#dfe4e8', '#c4cbd2', s * 0.05);
      ctx.fillStyle = mix(t.accent, '#ffffff', 0.35);
      ctx.fillRect(x, y + d * 0.95 - h * 0.12, w, Math.max(1.5, s * 0.025));
      const cg = ctx.createLinearGradient(x, 0, x + w, 0);
      cg.addColorStop(0, '#d9dfe4'); cg.addColorStop(0.4, '#ffffff'); cg.addColorStop(1, '#b8c1c9');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.roundRect(x, y - h * 0.7, w, d * 0.95, Math.min(w, d) * 0.45); ctx.fill();
      ctx.strokeStyle = OUT; ctx.lineWidth = 1; ctx.stroke();
      const gg = ctx.createLinearGradient(x, y - h, x + w, y + d * 0.6 - h);
      gg.addColorStop(0, 'rgba(225,245,250,0.85)'); gg.addColorStop(1, 'rgba(120,190,205,0.75)');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.roundRect(x + w * 0.1, y - h * 0.95, w * 0.8, d * 0.72, Math.min(w, d) * 0.38); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(x + w * 0.25, y - h * 0.9, w * 0.08, d * 0.55);
      const ax = x + w / 2, top = y - h - s * 0.85;
      ctx.fillStyle = '#c9d0d6';
      ctx.fillRect(ax - s * 0.05, top, s * 0.1, s * 0.7);
      ctx.fillStyle = '#eef2f5';
      ctx.beginPath(); ctx.roundRect(ax - w * 0.42, top - s * 0.05, w * 0.84, s * 0.2, s * 0.09); ctx.fill();
      ctx.strokeStyle = OUT; ctx.stroke();
      ctx.fillStyle = t.accent; ctx.fillRect(ax - w * 0.3, top + s * 0.09, w * 0.6, Math.max(1.5, s * 0.025));
      break;
    }
    case 'cabinet': {
      box(ctx, x, y, w, d, h * 0.05, '#c5ccd3', '#a9b2bb');
      box(ctx, x, y, w, d, h, '#eef1f4', '#f4f6f8', s * 0.03);
      const fx = x + w * 0.08, fy = y + d - h + h * 0.08, fw = w * 0.84, fh = h * 0.84;
      const gl = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
      gl.addColorStop(0, '#d6e7ed'); gl.addColorStop(1, '#a6c0c9');
      ctx.fillStyle = gl; ctx.fillRect(fx, fy, fw, fh);
      const colors = ['#ffffff', t.accent, '#e9c46a', '#d64545', '#7d5ba6'];
      for (let r = 0; r < 4; r++) {
        const sy = fy + fh * (0.24 + 0.25 * r);
        ctx.fillStyle = '#8ea4ad'; ctx.fillRect(fx, sy, fw, Math.max(1, s * 0.02));
        let cx0 = fx + fw * 0.05;
        for (let i = 0; i < 4; i++) {
          const bw = fw * (0.14 + 0.1 * hash2(seed, r, i)), bh = fh * (0.08 + 0.07 * hash2(i, r, seed));
          if (cx0 + bw > fx + fw * 0.97) break;
          ctx.fillStyle = colors[Math.floor(hash2(seed + 3, r, i) * colors.length)]!;
          ctx.fillRect(cx0, sy - bh, bw, bh);
          cx0 += bw + fw * 0.05;
        }
      }
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath(); ctx.moveTo(fx + fw * 0.1, fy); ctx.lineTo(fx + fw * 0.35, fy); ctx.lineTo(fx + fw * 0.1, fy + fh * 0.5); ctx.fill();
      ctx.strokeStyle = '#c3cad1'; ctx.lineWidth = Math.max(1, s * 0.02);
      ctx.strokeRect(fx, fy, fw, fh);
      ctx.beginPath(); ctx.moveTo(fx + fw / 2, fy); ctx.lineTo(fx + fw / 2, fy + fh); ctx.stroke();
      break;
    }
    case 'sink': {
      box(ctx, x, y, w, d, h, '#eef1f4', '#d5dbe0', s * 0.04);
      ctx.fillStyle = '#c7d3da';
      ctx.beginPath(); ctx.ellipse(x + w / 2, y + d * 0.5 - h, w * 0.32, d * 0.28, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#9fb3be';
      ctx.beginPath(); ctx.ellipse(x + w / 2, y + d * 0.55 - h, w * 0.22, d * 0.17, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#a9b4bd'; ctx.lineWidth = Math.max(1.5, s * 0.035);
      ctx.beginPath(); ctx.moveTo(x + w / 2, y + d * 0.1 - h); ctx.lineTo(x + w / 2, y + d * 0.1 - h - s * 0.12); ctx.lineTo(x + w / 2, y + d * 0.3 - h - s * 0.12); ctx.stroke();
      ctx.fillStyle = t.accent; ctx.fillRect(x + w * 0.8, y + d * 0.1 - h - s * 0.14, s * 0.07, s * 0.14);
      break;
    }
    case 'terminal': case 'desk': case 'monitor': case 'console': {
      // Workstation: desk with a drawer pedestal, two monitors, keyboard and a mug; chair in front.
      box(ctx, x, y, w, d * 0.72, h, mix(t.accent, '#e8ebee', 0.82), mix(t.accent, '#c3c9cf', 0.78), s * 0.03);
      box(ctx, x + w * 0.66, y + d * 0.1, w * 0.3, d * 0.6, h * 0.94, '#d7dce1', '#bfc6cd');
      for (let i = 1; i < 3; i++) { ctx.fillStyle = 'rgba(30,24,34,0.25)'; ctx.fillRect(x + w * 0.68, y + d * 0.7 - h * 0.94 + i * h * 0.3, w * 0.26, 1); }
      const top = y - h;
      for (const [mx, mw] of [[0.12, 0.36], [0.52, 0.36]] as const) {
        ctx.fillStyle = '#4b5058'; ctx.fillRect(x + w * (mx + mw / 2) - s * 0.02, top + d * 0.08 - s * 0.12, s * 0.04, s * 0.14);
        screen(ctx, x + w * mx, top - s * 0.4, w * mw, s * 0.32);
      }
      ctx.fillStyle = '#3a3f46'; ctx.fillRect(x + w * 0.2, top + d * 0.3, w * 0.4, d * 0.1);
      ctx.fillStyle = '#e2701d'; ctx.beginPath(); ctx.arc(x + w * 0.08, top + d * 0.38, s * 0.045, 0, Math.PI * 2); ctx.fill();
      const chx = x + w * 0.38, chy = y + d * 0.92;
      ctx.fillStyle = '#2f3339'; ctx.fillRect(chx - s * 0.015, chy - s * 0.24, s * 0.03, s * 0.24);
      ctx.beginPath(); ctx.ellipse(chx, chy, s * 0.18, s * 0.055, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = mix(t.accent, '#2b3036', 0.5);
      ctx.beginPath(); ctx.roundRect(chx - s * 0.19, chy - s * 0.36, s * 0.38, s * 0.15, s * 0.06); ctx.fill();
      ctx.beginPath(); ctx.roundRect(chx - s * 0.17, chy - s * 0.62, s * 0.34, s * 0.25, s * 0.08); ctx.fill();
      ctx.strokeStyle = OUT; ctx.lineWidth = 1; ctx.stroke();
      break;
    }
    case 'seatRow': {
      // Pod seats: one per ~0.75 m along the footprint, with headrests and orange harness straps.
      const alongX = f.w >= f.d;
      const len = alongX ? f.w : f.d;
      const n = Math.max(1, Math.floor(len / (s * 0.75)));
      box(ctx, f.x + s * 0.05, f.y + s * 0.05, f.w - s * 0.1, alongX ? f.d * 0.8 : f.d - s * 0.1, s * 0.1, '#9aa3ad', '#7f8892');
      for (let i = 0; i < n; i++) {
        const sw = s * 0.56, sd = s * 0.55;
        const sx = alongX ? f.x + (len * (i + 0.5)) / n - sw / 2 : f.x + (f.w - sw) / 2;
        const sy = alongX ? f.y + s * 0.08 : f.y + (len * (i + 0.5)) / n - sd / 2;
        box(ctx, sx, sy + sd * 0.35, sw, sd * 0.6, s * 0.32, '#3a3f46', '#2b2f35', s * 0.08);
        box(ctx, sx + sw * 0.08, sy, sw * 0.84, sd * 0.3, s * 0.75, '#444a52', '#33383f', s * 0.1);
        ctx.fillStyle = '#e2701d';
        ctx.fillRect(sx + sw * 0.22, sy - s * 0.42, sw * 0.1, s * 0.66);
        ctx.fillRect(sx + sw * 0.68, sy - s * 0.42, sw * 0.1, s * 0.66);
        ctx.fillStyle = '#c9ced4'; ctx.fillRect(sx + sw * 0.42, sy + s * 0.08, sw * 0.16, s * 0.07);
      }
      break;
    }
    case 'locker': {
      box(ctx, x, y, w, d, h, '#7d93a3', '#8aa1b1', s * 0.03);
      for (let i = 0; i < 2; i++) {
        const lw = (w * 0.92) / 2 - 2, lx = x + w * 0.04 + i * (lw + 2);
        ctx.strokeStyle = 'rgba(20,25,35,0.45)'; ctx.lineWidth = 1;
        ctx.strokeRect(lx + 1, y + d - h + h * 0.04, lw, h * 0.92);
        ctx.fillStyle = 'rgba(20,25,35,0.35)';
        for (let v = 0; v < 4; v++) ctx.fillRect(lx + lw * 0.2, y + d - h + h * (0.08 + v * 0.035), lw * 0.6, Math.max(1, s * 0.012));
        ctx.fillStyle = '#f1ead8'; ctx.fillRect(lx + lw * 0.25, y + d - h + h * 0.3, lw * 0.5, h * 0.06);
        ctx.fillStyle = '#d9dee3'; ctx.fillRect(lx + lw * (i ? 0.1 : 0.8), y + d - h * 0.5, Math.max(1.5, s * 0.025), h * 0.1);
      }
      break;
    }
    case 'fuelCell': case 'coolantTank': case 'specimenTank': {
      const r = Math.min(w, d) * 0.45, cx = x + w / 2, base = y + d * 0.6;
      box(ctx, cx - r * 1.15, base - r * 0.9, r * 2.3, r * 1.5, h * 0.06, '#5d636b', '#4a4f57');
      cylinder(ctx, cx, base, r, h, kind === 'specimenTank' ? '#a9d4c2' : kind === 'fuelCell' ? '#dfe3e7' : '#94a8b9');
      ctx.fillStyle = kind === 'fuelCell' ? '#e2701d' : t.accent;
      ctx.fillRect(cx - r, base - h * 0.78, r * 2, Math.max(2, h * 0.06));
      ctx.fillRect(cx - r, base - h * 0.3, r * 2, Math.max(2, h * 0.05));
      ctx.fillStyle = '#f5f2ea'; ctx.beginPath(); ctx.arc(cx, base - h * 0.55, r * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = OUT; ctx.stroke();
      ctx.strokeStyle = '#2b2a2e'; ctx.beginPath(); ctx.moveTo(cx, base - h * 0.55); ctx.lineTo(cx + r * 0.2, base - h * 0.62); ctx.stroke();
      break;
    }
    case 'plant': {
      const cx = x + w / 2, base = y + d * 0.7, r = Math.min(w, d) * 0.42;
      cylinder(ctx, cx, base, r, h * 0.32, '#b8664a');
      const leaves: [number, number, number, number][] = [[-0.6, -0.5, 0.55, -0.6], [0.6, -0.55, 0.5, 0.55], [0, -0.85, 0.48, 0], [-0.35, -1.0, 0.4, -0.9], [0.35, -1.0, 0.4, 0.9], [0, -1.15, 0.32, 0]];
      for (const [lx, ly, lr, rot] of leaves) {
        const gr = ctx.createLinearGradient(cx, base - h, cx, base);
        gr.addColorStop(0, '#86c46f'); gr.addColorStop(1, '#3f7a45');
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.ellipse(cx + lx * r * 1.4, base - h * 0.32 + ly * h * 0.6, lr * r * 1.6, lr * r * 0.7, rot, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(30,50,30,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      }
      break;
    }
    case 'ivStand': {
      const cx = x + w / 2, base = y + d * 0.7;
      ctx.strokeStyle = '#9aa3ad'; ctx.lineWidth = Math.max(1.2, s * 0.025);
      for (const a of [-0.35, 0.35, Math.PI - 0.35, Math.PI + 0.35]) { ctx.beginPath(); ctx.moveTo(cx, base); ctx.lineTo(cx + Math.cos(a) * s * 0.2, base + Math.sin(a) * s * 0.06); ctx.stroke(); }
      ctx.strokeStyle = '#d0d6dc';
      ctx.beginPath(); ctx.moveTo(cx, base); ctx.lineTo(cx, base - h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - s * 0.1, base - h); ctx.lineTo(cx + s * 0.1, base - h); ctx.stroke();
      const bag = ctx.createLinearGradient(0, base - h, 0, base - h * 0.6);
      bag.addColorStop(0, 'rgba(232,246,255,0.95)'); bag.addColorStop(1, 'rgba(170,210,230,0.95)');
      ctx.fillStyle = bag;
      ctx.beginPath(); ctx.roundRect(cx + s * 0.025, base - h + s * 0.025, s * 0.13, h * 0.22, s * 0.035); ctx.fill();
      ctx.strokeStyle = 'rgba(30,24,34,0.45)'; ctx.lineWidth = 1; ctx.stroke();
      break;
    }
    case 'crates': case 'container': {
      const wood = ['#b88a52', '#7d8b5a', '#6f8aa0'][Math.floor(hash2(seed, 3) * 3)]!;
      box(ctx, x, y, w, d, h, mix(wood, '#ffffff', 0.15), wood, s * 0.03);
      ctx.strokeStyle = 'rgba(40,28,20,0.35)'; ctx.lineWidth = 1;
      ctx.strokeRect(x + w * 0.08, y + d - h + h * 0.1, w * 0.84, h * 0.8);
      ctx.beginPath(); ctx.moveTo(x + w * 0.08, y + d - h + h * 0.1); ctx.lineTo(x + w * 0.92, y + d - h * 0.1); ctx.stroke();
      break;
    }
    case 'barrels': {
      cylinder(ctx, x + w / 2, y + d * 0.65, Math.min(w, d) * 0.45, h, hash2(seed, 1) > 0.5 ? '#c0473a' : '#3f7a8c');
      break;
    }
    case 'cryoPod': {
      box(ctx, x, y, w, d, h * 0.45, '#d7e2ea', '#b3c3cf', s * 0.05);
      const gl = ctx.createLinearGradient(x, y - h, x + w, y + d);
      gl.addColorStop(0, 'rgba(220,240,255,0.95)'); gl.addColorStop(1, 'rgba(120,170,200,0.9)');
      ctx.fillStyle = gl;
      ctx.beginPath(); ctx.roundRect(x + w * 0.1, y - h, w * 0.8, d * 0.9, Math.min(w, d) * 0.4); ctx.fill();
      ctx.strokeStyle = OUT; ctx.stroke();
      break;
    }
    default: {
      // Generic equipment: plinth, layered housing, vents, small display, in the room's accent.
      box(ctx, x, y, w, d, h * 0.08, '#5d636b', '#4a4f57');
      box(ctx, x + w * 0.04, y + d * 0.04, w * 0.92, d * 0.88, h, mix(t.accent, '#c9ced4', 0.68), mix(t.accent, '#9aa1a9', 0.66), s * 0.04);
      ctx.fillStyle = 'rgba(20,20,26,0.3)';
      for (let i = 0; i < 4; i++) ctx.fillRect(x + w * 0.12, y + d - h + h * (0.2 + i * 0.1), w * 0.35, Math.max(1, s * 0.02));
      screen(ctx, x + w * 0.56, y + d - h + h * 0.15, w * 0.3, h * 0.3);
      break;
    }
  }
}

/** Small per-frame animation on top of the static sprite (screens, scan lines, status lights). */
export function drawPropAnimated(ctx: Ctx, kind: string, f: PropFrame, t: RoomTheme, time: number, seed: number): void {
  const b = body(f, kind);
  const { x, y, w, d, h, s } = b;
  switch (kind) {
    case 'scanner': {
      const ph = (Math.sin(time * 1.4 + seed) + 1) / 2;
      ctx.fillStyle = 'rgba(90,230,210,0.6)';
      ctx.fillRect(x + w * 0.14, y - h * 0.9 + d * 0.6 * ph, w * 0.72, Math.max(1, s * 0.025));
      break;
    }
    case 'terminal': case 'desk': case 'monitor': case 'console': {
      const top = y - h;
      for (const [i, mx, mw] of [[0, 0.12, 0.36], [1, 0.52, 0.36]] as const) {
        const sx = x + w * mx + 2, sy = top - s * 0.4 + 2, sw = w * mw - 4, sh = s * 0.32 - 4;
        if (sw <= 2 || sh <= 2) continue;
        ctx.save();
        ctx.beginPath(); ctx.rect(sx, sy, sw, sh); ctx.clip();
        ctx.fillStyle = i ? '#132a2f' : '#16242c';
        ctx.fillRect(sx, sy, sw, sh);
        ctx.strokeStyle = mix(t.accent, '#d6fff6', 0.45); ctx.lineWidth = Math.max(1, s * 0.02);
        ctx.beginPath();
        for (let j = 0; j <= 18; j++) {
          const u = j / 18, ph = (u * 5 + time * 1.3 + seed + i) % 5;
          const spike = i === 0 && ph > 2.4 && ph < 2.9 ? -Math.sin((ph - 2.4) * Math.PI * 2) * 0.32 : 0;
          const yy = sy + sh * (0.62 + spike + (i ? 0.18 * Math.sin(u * 9 + time * 2) : 0.03 * Math.sin(u * 30)));
          if (j === 0) ctx.moveTo(sx + u * sw, yy); else ctx.lineTo(sx + u * sw, yy);
        }
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'fuelCell': case 'cryoPod': {
      const on = Math.sin(time * 2.2 + seed) > -0.2;
      ctx.fillStyle = on ? (kind === 'fuelCell' ? '#7fe08a' : '#8fd3ff') : '#2a3a40';
      ctx.beginPath(); ctx.arc(x + w * 0.5, y + d * 0.6 - h * 0.12, Math.max(1.5, s * 0.035), 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'nightstand': {
      const cx = x + w * 0.66, cy = y - h - s * 0.22;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.45);
      g.addColorStop(0, 'rgba(255,230,170,0.32)'); g.addColorStop(1, 'rgba(255,230,170,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - s * 0.45, cy - s * 0.45, s * 0.9, s * 0.9);
      break;
    }
    case 'medBed': case 'cabinet': case 'sink': case 'seatRow': case 'locker': case 'plant': case 'ivStand':
    case 'crates': case 'container': case 'barrels': case 'coolantTank': case 'specimenTank':
      break;
    default: {
      const on = Math.sin(time * 3 + seed * 1.7) > 0;
      ctx.fillStyle = on ? '#7fe08a' : '#2b3a2e';
      ctx.fillRect(x + w * 0.2, y + d - h + h * 0.65, Math.max(2, s * 0.04), Math.max(2, s * 0.04));
    }
  }
}
