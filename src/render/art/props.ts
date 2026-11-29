// Props drawn as dimensional 3/4 objects: lit top face, shaded front face, details per kind.
// Static parts render once into a sprite; a few kinds add a small animated overlay each frame.

import type { Prop } from '../../gen/geometry';
import { hash2, mix, type RoomTheme } from './palette';

type Ctx = CanvasRenderingContext2D;

/** Height of each prop kind in world units (CELL = 16). */
const HEIGHTS: Readonly<Record<string, number>> = {
  medBed: 8, scanner: 21, cabinet: 24, monitor: 13, terminal: 13, console: 12, controlPanel: 14,
  locker: 25, seatRow: 11, fuelCell: 20, crates: 13, barrels: 11, shelf: 22, container: 18, workbench: 11,
  bunk: 14, table: 9, chartTable: 10, serverRack: 25, antennaRack: 22, cryoPod: 12, pipeBank: 19,
  turbine: 22, toolRack: 20, coolantTank: 23, specimenTank: 19, plant: 17, ivStand: 24,
};
export const propHeight = (kind: string) => HEIGHTS[kind] ?? 14;

const OUT = 'rgba(30,24,34,0.55)';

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

/** A box seen in 3/4: top face lifted by h, front face below it. */
function box(ctx: Ctx, x: number, y: number, w: number, d: number, h: number, top: string, front: string, inset = 0): void {
  x += inset; y += inset; w -= inset * 2; d -= inset * 2;
  const fg = ctx.createLinearGradient(0, y + d - h, 0, y + d);
  fg.addColorStop(0, front);
  fg.addColorStop(1, mix(front, '#1a1520', 0.28));
  ctx.fillStyle = fg;
  ctx.fillRect(x, y + d - h, w, h);
  ctx.fillStyle = top;
  ctx.fillRect(x, y - h, w, d);
  // Bevel: light top edge, dark crease where top meets front, dark outline.
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(x, y - h, w, Math.max(1, d * 0.06));
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(x, y + d - h - 1, w, Math.max(1, h * 0.06));
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y - h + 0.5, w - 1, d + h - 1);
}

/** Vertical cylinder standing on the footprint centre line. */
function cylinder(ctx: Ctx, cx: number, baseY: number, r: number, h: number, color: string): void {
  const ry = r * 0.45;
  const g = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
  g.addColorStop(0, mix(color, '#1a1520', 0.35));
  g.addColorStop(0.35, mix(color, '#ffffff', 0.25));
  g.addColorStop(1, mix(color, '#1a1520', 0.45));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx - r, baseY - h);
  ctx.lineTo(cx - r, baseY);
  ctx.ellipse(cx, baseY, r, ry, 0, Math.PI, 0, true);
  ctx.lineTo(cx + r, baseY - h);
  ctx.fill();
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = mix(color, '#ffffff', 0.18);
  ctx.beginPath();
  ctx.ellipse(cx, baseY - h, r, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function screen(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = '#1c2a2e';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.12);
  ctx.fill();
  ctx.strokeStyle = '#59646b';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Paints the static prop at frame f. */
export function drawPropStatic(ctx: Ctx, kind: string, f: PropFrame, t: RoomTheme, seed: number): void {
  const { x, y, w, d, h, s } = f;
  const horizontal = w >= d;
  switch (kind) {
    case 'medBed': {
      box(ctx, x, y, w, d, h * 0.55, '#c9ced4', '#aeb4bb', s * 0.06);
      // Mattress + sheet.
      const mx = x + s * 0.1, my = y - h * 0.55 - s * 0.02, mw = w - s * 0.2, md = d - s * 0.2;
      ctx.fillStyle = '#f4f8f7';
      ctx.beginPath(); ctx.roundRect(mx, my + s * 0.1, mw, md, s * 0.12); ctx.fill();
      ctx.strokeStyle = OUT; ctx.stroke();
      // Pillow at the head (north or west), teal blanket over the rest.
      ctx.fillStyle = '#ffffff';
      if (horizontal) { ctx.beginPath(); ctx.roundRect(mx + s * 0.08, my + s * 0.2, s * 0.55, md - s * 0.2, s * 0.12); ctx.fill(); ctx.stroke(); }
      else { ctx.beginPath(); ctx.roundRect(mx + s * 0.1, my + s * 0.18, mw - s * 0.2, s * 0.45, s * 0.12); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = t.accent;
      ctx.globalAlpha = 0.85;
      if (horizontal) ctx.fillRect(mx + mw * 0.42, my + s * 0.1, mw * 0.58, md);
      else ctx.fillRect(mx, my + s * 0.1 + md * 0.45, mw, md * 0.55);
      ctx.globalAlpha = 1;
      // Chrome side rail.
      ctx.strokeStyle = '#e9edf0'; ctx.lineWidth = Math.max(1, s * 0.04);
      ctx.beginPath(); ctx.moveTo(x + s * 0.15, y + d - h * 0.25); ctx.lineTo(x + w - s * 0.15, y + d - h * 0.25); ctx.stroke();
      break;
    }
    case 'scanner': {
      box(ctx, x, y, w, d, h * 0.14, '#e7ecef', '#c3cbd1', s * 0.05);
      const pillar = Math.min(w, d) * 0.18;
      const top = y - h;
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, '#d9e0e5'); g.addColorStop(0.5, '#f7fafb'); g.addColorStop(1, '#b8c2c9');
      ctx.fillStyle = g;
      // Arch: two pillars and a bridge, with a teal inner band.
      const ax = x + s * 0.12, aw = w - s * 0.24, ay = y + d * 0.4;
      ctx.beginPath();
      ctx.roundRect(ax, top + d * 0.4, pillar, h, pillar * 0.4);
      ctx.roundRect(ax + aw - pillar, top + d * 0.4, pillar, h, pillar * 0.4);
      ctx.roundRect(ax, top + d * 0.4, aw, pillar * 1.2, pillar * 0.5);
      ctx.fill();
      ctx.strokeStyle = OUT; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = t.accent;
      ctx.fillRect(ax + pillar, top + d * 0.4 + pillar * 0.75, aw - pillar * 2, pillar * 0.22);
      void ay;
      break;
    }
    case 'cabinet': {
      box(ctx, x, y, w, d, h, '#e8ecee', '#f2f4f5', s * 0.04);
      // Glass doors with shelves and supplies on the front face.
      const fx = x + s * 0.12, fy = y + d - h + s * 0.15, fw = w - s * 0.24, fh = h - s * 0.3;
      const gl = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
      gl.addColorStop(0, '#cfe3ea'); gl.addColorStop(1, '#9fb9c3');
      ctx.fillStyle = gl;
      ctx.fillRect(fx, fy, fw, fh);
      const colors = ['#d64545', '#2a9d8f', '#f4a261', '#ffffff', '#7d5ba6'];
      for (let r = 0; r < 3; r++) {
        const sy = fy + fh * (0.3 + 0.32 * r);
        ctx.fillStyle = '#8aa1aa'; ctx.fillRect(fx, sy, fw, Math.max(1, s * 0.03));
        for (let i = 0; i < 5; i++) {
          if (hash2(seed, r * 7 + i) < 0.3) continue;
          ctx.fillStyle = colors[Math.floor(hash2(seed, r, i) * colors.length)]!;
          const bw = fw * 0.12, bh = fh * (0.12 + 0.08 * hash2(i, r, seed));
          ctx.fillRect(fx + fw * (0.06 + 0.19 * i), sy - bh, bw, bh);
        }
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(fx + fw / 2, fy); ctx.lineTo(fx + fw / 2, fy + fh); ctx.stroke();
      // Red cross plate on top-front.
      const c = s * 0.16, cx = x + w / 2, cy = y + d - h + s * 0.02;
      ctx.fillStyle = '#d64545';
      ctx.fillRect(cx - c * 0.3, cy - c, c * 0.6, c * 2); ctx.fillRect(cx - c, cy - c * 0.3, c * 2, c * 0.6);
      break;
    }
    case 'monitor': case 'terminal': case 'console': case 'controlPanel': {
      box(ctx, x, y, w, d, h * 0.62, mix(t.accent, '#5b6068', 0.75), mix(t.accent, '#7b8088', 0.7), s * 0.05);
      // Angled screen standing on the back half of the desk.
      screen(ctx, x + s * 0.15, y - h, w - s * 0.3, d * 0.55 + h * 0.28);
      // Keyboard strip.
      ctx.fillStyle = '#3a3f46';
      ctx.fillRect(x + s * 0.2, y + d * 0.62 - h * 0.62, w - s * 0.4, d * 0.18);
      break;
    }
    case 'locker': {
      box(ctx, x, y, w, d, h, '#6d8597', '#7f98aa', s * 0.04);
      const n = Math.max(1, Math.round(w / (s * 0.55)));
      for (let i = 0; i < n; i++) {
        const lx = x + s * 0.04 + (i * (w - s * 0.08)) / n;
        ctx.strokeStyle = 'rgba(20,25,35,0.45)'; ctx.lineWidth = 1;
        ctx.strokeRect(lx + 1, y + d - h + s * 0.08, (w - s * 0.08) / n - 2, h - s * 0.14);
        ctx.fillStyle = 'rgba(20,25,35,0.4)';
        for (let v = 0; v < 3; v++) ctx.fillRect(lx + s * 0.08, y + d - h + s * (0.18 + v * 0.09), (w - s * 0.08) / n - s * 0.16, Math.max(1, s * 0.025));
        ctx.fillStyle = '#d9dee3';
        ctx.fillRect(lx + (w - s * 0.08) / n - s * 0.14, y + d - h * 0.55, s * 0.04, s * 0.18);
      }
      break;
    }
    case 'seatRow': {
      box(ctx, x, y, w, d, h * 0.35, '#c8cdd3', '#a9b0b8', s * 0.05);
      const n = Math.max(1, Math.round((horizontal ? w : d) / (s * 0.9)));
      for (let i = 0; i < n; i++) {
        const sx = horizontal ? x + s * 0.08 + (i * (w - s * 0.16)) / n : x + s * 0.1;
        const sy = horizontal ? y + s * 0.1 : y + s * 0.08 + (i * (d - s * 0.16)) / n;
        const sw = horizontal ? (w - s * 0.16) / n - s * 0.08 : w - s * 0.2;
        const sd = horizontal ? d - s * 0.2 : (d - s * 0.16) / n - s * 0.08;
        ctx.fillStyle = '#e2701d';
        ctx.beginPath(); ctx.roundRect(sx, sy - h * 0.45, sw, sd, s * 0.1); ctx.fill();
        ctx.strokeStyle = OUT; ctx.stroke();
        ctx.fillStyle = '#c45d12';
        ctx.beginPath(); ctx.roundRect(sx, sy - h, sw, s * 0.22 + h * 0.4, s * 0.1); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#2b2a2e';
        ctx.fillRect(sx + sw * 0.45, sy - h * 0.6, sw * 0.1, sd * 0.8);
      }
      break;
    }
    case 'fuelCell': case 'coolantTank': case 'specimenTank': {
      const r = Math.min(w, d) * 0.4;
      cylinder(ctx, x + w / 2, y + d * 0.6, r, h, kind === 'specimenTank' ? '#9fc8b8' : kind === 'fuelCell' ? '#d9dde1' : '#8fa3b5');
      ctx.fillStyle = kind === 'fuelCell' ? '#e2701d' : t.accent;
      ctx.fillRect(x + w / 2 - r, y + d * 0.6 - h * 0.7, r * 2, Math.max(2, h * 0.1));
      ctx.fillRect(x + w / 2 - r, y + d * 0.6 - h * 0.3, r * 2, Math.max(2, h * 0.08));
      break;
    }
    case 'crates': case 'container': {
      const wood = ['#b88a52', '#7d8b5a', '#6f8aa0'][Math.floor(hash2(seed, 3) * 3)]!;
      box(ctx, x, y, w, d, h, mix(wood, '#ffffff', 0.15), wood, s * 0.05);
      ctx.strokeStyle = 'rgba(40,28,20,0.35)'; ctx.lineWidth = 1;
      for (let i = 1; i < 3; i++) { const yy = y + d - h + (h * i) / 3; ctx.beginPath(); ctx.moveTo(x + s * 0.05, yy); ctx.lineTo(x + w - s * 0.05, yy); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(x + s * 0.05, y + d - h); ctx.lineTo(x + w - s * 0.05, y + d); ctx.stroke();
      if (w > s * 1.2 && hash2(seed, 9) > 0.4) box(ctx, x + w * 0.15, y + d * 0.1, w * 0.45, d * 0.5, h * 1.6, mix(wood, '#ffffff', 0.25), mix(wood, '#ffffff', 0.08), 0);
      break;
    }
    case 'barrels': {
      const n = Math.max(1, Math.round(w / (s * 0.8)));
      for (let i = 0; i < n; i++) cylinder(ctx, x + (w * (i + 0.5)) / n, y + d * 0.62, Math.min(w / n, d) * 0.38, h, hash2(seed, i) > 0.5 ? '#c0473a' : '#3f7a8c');
      break;
    }
    case 'cryoPod': {
      box(ctx, x, y, w, d, h * 0.5, '#d7e2ea', '#b3c3cf', s * 0.05);
      const gl = ctx.createLinearGradient(x, y - h, x + w, y + d);
      gl.addColorStop(0, 'rgba(220,240,255,0.95)'); gl.addColorStop(1, 'rgba(120,170,200,0.9)');
      ctx.fillStyle = gl;
      ctx.beginPath(); ctx.roundRect(x + s * 0.12, y - h, w - s * 0.24, d - s * 0.1, s * 0.25); ctx.fill();
      ctx.strokeStyle = OUT; ctx.stroke();
      break;
    }
    case 'plant': {
      const cx = x + w / 2, base = y + d * 0.65, r = Math.min(w, d) * 0.3;
      cylinder(ctx, cx, base, r, h * 0.32, '#b8664a');
      const leaves: [number, number, number, number][] = [[-0.5, -0.55, 0.5, -0.5], [0.45, -0.6, 0.45, 0.45], [0, -0.85, 0.42, 0], [-0.3, -0.95, 0.35, -0.9], [0.3, -0.95, 0.35, 0.9], [0, -1.1, 0.3, 0]];
      for (const [lx, ly, lr, rot] of leaves) {
        const gr = ctx.createLinearGradient(cx, base - h, cx, base);
        gr.addColorStop(0, '#7fbf6a'); gr.addColorStop(1, '#3f7a45');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.ellipse(cx + lx * w * 0.4, base - h * 0.32 + ly * h * 0.6, lr * w * 0.45, lr * w * 0.2, rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(30,50,30,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      }
      break;
    }
    case 'ivStand': {
      const cx = x + w / 2, base = y + d * 0.65;
      ctx.strokeStyle = '#9aa3ad'; ctx.lineWidth = Math.max(1.5, s * 0.05);
      for (const a of [-0.35, 0.35, Math.PI - 0.35, Math.PI + 0.35]) {
        ctx.beginPath(); ctx.moveTo(cx, base); ctx.lineTo(cx + Math.cos(a) * s * 0.3, base + Math.sin(a) * s * 0.1); ctx.stroke();
      }
      ctx.strokeStyle = '#c9d0d6';
      ctx.beginPath(); ctx.moveTo(cx, base); ctx.lineTo(cx, base - h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - s * 0.18, base - h); ctx.lineTo(cx + s * 0.18, base - h); ctx.stroke();
      const bag = ctx.createLinearGradient(0, base - h, 0, base - h * 0.6);
      bag.addColorStop(0, 'rgba(230,245,255,0.95)'); bag.addColorStop(1, 'rgba(170,210,230,0.95)');
      ctx.fillStyle = bag;
      ctx.beginPath(); ctx.roundRect(cx + s * 0.04, base - h + s * 0.04, s * 0.22, h * 0.32, s * 0.06); ctx.fill();
      ctx.strokeStyle = 'rgba(30,24,34,0.45)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.strokeStyle = 'rgba(150,190,210,0.9)';
      ctx.beginPath(); ctx.moveTo(cx + s * 0.15, base - h * 0.62); ctx.quadraticCurveTo(cx + s * 0.35, base - h * 0.3, cx + s * 0.5, base - h * 0.25); ctx.stroke();
      break;
    }
    default: {
      // Generic machine in the room's accent colour.
      box(ctx, x, y, w, d, h, mix(t.accent, '#9aa0a8', 0.6), mix(t.accent, '#7d838b', 0.65), s * 0.04);
      ctx.fillStyle = 'rgba(20,20,26,0.35)';
      for (let i = 0; i < 4; i++) ctx.fillRect(x + s * 0.15, y + d - h + s * (0.12 + i * 0.08), w * 0.4, Math.max(1, s * 0.03));
      screen(ctx, x + w * 0.58, y + d - h + s * 0.1, w * 0.3, h * 0.35);
      break;
    }
  }
}

/** Small per-frame animation on top of the static sprite (screens, scan lines, status lights). */
export function drawPropAnimated(ctx: Ctx, kind: string, f: PropFrame, t: RoomTheme, time: number, seed: number): void {
  const { x, y, w, d, h, s } = f;
  switch (kind) {
    case 'scanner': {
      const ph = (Math.sin(time * 1.6 + seed) + 1) / 2;
      const sy = y - h + d * 0.4 + h * (0.15 + 0.75 * ph);
      ctx.fillStyle = 'rgba(80,220,200,0.55)';
      ctx.fillRect(x + s * 0.25, sy, w - s * 0.5, Math.max(1, s * 0.04));
      break;
    }
    case 'monitor': case 'terminal': case 'console': case 'controlPanel': {
      const sx = x + s * 0.2, sy = y - h + s * 0.06, sw = w - s * 0.4, sh = d * 0.55 + h * 0.28 - s * 0.12;
      ctx.save();
      ctx.beginPath(); ctx.rect(sx, sy, sw, sh); ctx.clip();
      ctx.fillStyle = '#163a3a';
      ctx.fillRect(sx, sy, sw, sh);
      // Scrolling heartbeat / data trace in the room accent.
      ctx.strokeStyle = mix(t.accent, '#d6fff6', 0.4);
      ctx.lineWidth = Math.max(1, s * 0.035);
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const u = i / 24, ph = (u * 6 + time * 1.4 + seed) % 6;
        const spike = ph > 2.6 && ph < 3.1 ? -Math.sin((ph - 2.6) * Math.PI * 2) * 0.35 : 0;
        const yy = sy + sh * (0.6 + spike + 0.04 * Math.sin(u * 20 + time * 3));
        if (i === 0) ctx.moveTo(sx + u * sw, yy); else ctx.lineTo(sx + u * sw, yy);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(214,255,246,0.5)';
      for (let i = 0; i < 3; i++) ctx.fillRect(sx + sw * 0.08, sy + sh * (0.12 + i * 0.12), sw * (0.2 + 0.25 * ((Math.sin(time + i + seed) + 1) / 2)), Math.max(1, s * 0.025));
      ctx.restore();
      break;
    }
    case 'fuelCell': case 'cryoPod': case 'locker': case 'seatRow': case 'cabinet': case 'medBed': case 'crates':
    case 'container': case 'barrels': case 'coolantTank': case 'specimenTank': case 'plant': case 'ivStand':
      if (kind === 'fuelCell' || kind === 'cryoPod') {
        const on = Math.sin(time * 2.2 + seed) > -0.2;
        ctx.fillStyle = on ? (kind === 'fuelCell' ? '#7fe08a' : '#8fd3ff') : '#2a3a40';
        ctx.beginPath(); ctx.arc(x + w * 0.5, y + d * 0.6 - h * 0.5, Math.max(1.5, s * 0.05), 0, Math.PI * 2); ctx.fill();
      }
      break;
    default: {
      const on = Math.sin(time * 3 + seed * 1.7) > 0;
      ctx.fillStyle = on ? '#7fe08a' : '#2b3a2e';
      ctx.fillRect(x + w * 0.62, y + d - h + h * 0.55, Math.max(2, s * 0.06), Math.max(2, s * 0.06));
    }
  }
}
