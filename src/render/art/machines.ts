// Room-type furniture and machinery (engine, reactor, control, quarters, storage, comms, lab).
// Each painter works in the prop's real-size body rectangle (px) and shares the light model.

import { hash2, mix, type RoomTheme } from './palette';
import { box, cylinder, lamp, OUT, screen, trace } from './shapes';

type Ctx = CanvasRenderingContext2D;

export interface Body { readonly x: number; readonly y: number; readonly w: number; readonly d: number; readonly h: number; readonly s: number }

const STEEL = '#8a9099', STEEL_TOP = '#b7bdc4', DARK = '#3c4048';

function hazard(ctx: Ctx, x: number, y: number, w: number, h: number, s: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = '#2b2a2e'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#e3a72f';
  for (let i = -h; i < w + h; i += s * 0.3) {
    ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + s * 0.15, y + h); ctx.lineTo(x + i + s * 0.15 + h, y); ctx.lineTo(x + i + h, y); ctx.fill();
  }
  ctx.restore();
}

function chair(ctx: Ctx, cx: number, cy: number, s: number, color: string, facingUp = true) {
  ctx.fillStyle = '#2f3339';
  ctx.beginPath(); ctx.ellipse(cx, cy, s * 0.17, s * 0.05, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(cx - s * 0.015, cy - s * 0.22, s * 0.03, s * 0.22);
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(cx - s * 0.18, cy - s * 0.33, s * 0.36, s * 0.14, s * 0.06); ctx.fill();
  if (facingUp) { ctx.beginPath(); ctx.roundRect(cx - s * 0.16, cy - s * 0.56, s * 0.32, s * 0.22, s * 0.08); ctx.fill(); }
  ctx.strokeStyle = OUT; ctx.lineWidth = 1; ctx.stroke();
}

/** Static painter. Returns false for kinds it doesn't know. */
export function drawMachineStatic(ctx: Ctx, kind: string, b: Body, t: RoomTheme, seed: number): boolean {
  const { x, y, w, d, h, s } = b;
  switch (kind) {
    case 'engineCore': {
      // Plinth with hazard band, a horizontal turbine drum, front intake, exhaust stacks and feed pipes.
      box(ctx, x, y, w, d, h * 0.12, '#55595f', '#43474d', s * 0.05);
      hazard(ctx, x + s * 0.05, y + d - h * 0.1, w - s * 0.1, h * 0.06, s);
      for (const px of [0.28, 0.72]) {
        ctx.fillStyle = '#6f757c';
        ctx.fillRect(x + w * px - s * 0.08, y - h - s * 0.9, s * 0.16, s * 0.9 + d * 0.2);
      }
      const dg = ctx.createLinearGradient(0, y + d * 0.15 - h * 0.85, 0, y + d * 0.85);
      dg.addColorStop(0, '#c9ced4'); dg.addColorStop(0.45, '#8c939b'); dg.addColorStop(1, '#5c6168');
      box(ctx, x + w * 0.05, y + d * 0.12, w * 0.9, d * 0.72, h * 0.85, dg, '#7a8088', Math.min(w, d) * 0.22);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let i = 1; i < 5; i++) ctx.fillRect(x + w * (0.05 + 0.18 * i), y + d * 0.12 - h * 0.85, 1.5, d * 0.72);
      const ix = x + w / 2, iy = y + d * 0.84 - h * 0.42, R = Math.min(w * 0.3, h * 0.36);
      ctx.fillStyle = '#2a2d33'; ctx.beginPath(); ctx.arc(ix, iy, R * 1.1, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#c9ced4'; ctx.lineWidth = Math.max(2, R * 0.12); ctx.stroke();
      for (const ex of [0.25, 0.75]) cylinder(ctx, x + w * ex, y + d * 0.35 - h * 0.85, Math.min(w, d) * 0.09, h * 0.2, '#7d838a');
      ctx.fillStyle = '#e3a72f'; ctx.fillRect(x + w * 0.62, y + d * 0.84 - h * 0.78, w * 0.2, h * 0.1);
      ctx.fillStyle = '#2b2a2e'; ctx.font = `800 ${Math.round(s * 0.11)}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText('HIGH VOLTAGE', x + w * 0.72, y + d * 0.84 - h * 0.71, w * 0.19);
      return true;
    }
    case 'generator': {
      box(ctx, x, y, w, d, h, '#9aa59a', '#7d8a7f', s * 0.05);
      ctx.fillStyle = 'rgba(20,24,22,0.45)';
      for (let i = 0; i < 6; i++) ctx.fillRect(x + w * 0.08, y + d - h + h * (0.2 + i * 0.1), w * 0.45, Math.max(1, h * 0.04));
      screen(ctx, x + w * 0.62, y + d - h + h * 0.18, w * 0.28, h * 0.24);
      ctx.strokeStyle = '#2b2d31'; ctx.lineWidth = Math.max(2, s * 0.05);
      ctx.beginPath(); ctx.moveTo(x + w * 0.8, y - h + d * 0.2); ctx.bezierCurveTo(x + w * 0.9, y - h - s * 0.4, x + w * 0.6, y - h - s * 0.5, x + w * 0.55, y - h - s * 0.9); ctx.stroke();
      ctx.fillStyle = '#e3a72f'; ctx.fillRect(x + w * 0.1, y - h + d * 0.3, w * 0.2, d * 0.25);
      return true;
    }
    case 'pipeBank': {
      box(ctx, x, y, w, d, h * 0.06, '#55595f', '#43474d');
      const n = 3;
      for (let i = 0; i < n; i++) {
        const px = x + (w * (i + 0.5)) / n;
        cylinder(ctx, px, y + d * 0.55, Math.min(w / n, d) * 0.3, h, i === 1 ? '#a3814f' : '#7d8f9c');
        lamp(ctx, px, y + d * 0.55 - h * (0.45 + 0.1 * i), Math.min(w / n, d) * 0.18, '#c0392b', false);
      }
      ctx.fillStyle = '#f5f2ea'; ctx.beginPath(); ctx.arc(x + w * 0.2, y + d * 0.55 - h * 0.7, s * 0.08, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = OUT; ctx.lineWidth = 1; ctx.stroke();
      return true;
    }
    case 'toolRack': {
      box(ctx, x, y, w, d, h, '#6e7680', '#8d96a0', s * 0.02);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) ctx.fillRect(x + w * (0.1 + 0.11 * i), y + d - h + h * (0.12 + 0.12 * j), 1.2, 1.2);
      ctx.strokeStyle = '#d8dde2'; ctx.lineWidth = Math.max(1.5, s * 0.03);
      for (let i = 0; i < 4; i++) {
        const tx = x + w * (0.15 + 0.2 * i), ty = y + d - h + h * 0.2;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx, ty + h * (0.25 + 0.1 * hash2(seed, i)));
        ctx.stroke();
      }
      box(ctx, x + w * 0.1, y + d * 0.2, w * 0.8, d * 0.7, h * 0.18, '#c0392b', '#9e2f24', s * 0.03);
      return true;
    }
    case 'workbench': {
      box(ctx, x, y, w, d, h, '#8c6a49', '#6f7780', s * 0.03);
      ctx.fillStyle = '#4b5058'; ctx.fillRect(x + w * 0.1, y - h + d * 0.2, w * 0.18, d * 0.4);
      ctx.fillStyle = '#c9ced4'; ctx.fillRect(x + w * 0.4, y - h + d * 0.35, w * 0.25, d * 0.12);
      ctx.fillStyle = '#e2701d'; ctx.fillRect(x + w * 0.72, y - h + d * 0.25, w * 0.12, d * 0.3);
      ctx.strokeStyle = '#3a3f46'; ctx.lineWidth = Math.max(1.5, s * 0.03);
      ctx.beginPath(); ctx.moveTo(x + w * 0.85, y - h + d * 0.1); ctx.lineTo(x + w * 0.85, y - h - s * 0.45); ctx.lineTo(x + w * 0.65, y - h - s * 0.55); ctx.stroke();
      ctx.fillStyle = '#ffe6b0'; ctx.beginPath(); ctx.ellipse(x + w * 0.63, y - h - s * 0.52, s * 0.09, s * 0.05, 0, 0, Math.PI * 2); ctx.fill();
      return true;
    }
    case 'controlPanel': case 'monitor': {
      const vitals = kind === 'monitor';
      box(ctx, x + w * 0.2, y + d * 0.2, w * 0.6, d * 0.6, h * 0.55, vitals ? '#e8ecef' : STEEL_TOP, vitals ? '#c7cdd3' : STEEL, s * 0.04);
      ctx.fillStyle = DARK;
      ctx.beginPath(); ctx.roundRect(x + w * 0.08, y - h + d * 0.1, w * 0.84, h * 0.42, s * 0.05); ctx.fill();
      screen(ctx, x + w * 0.14, y - h + d * 0.1 + h * 0.05, w * 0.72, h * 0.3);
      return true;
    }
    case 'reactorCore': {
      cylinder(ctx, x + w / 2, y + d * 0.62, Math.min(w, d) * 0.48, h * 0.14, '#4d5157');
      const r = Math.min(w, d) * 0.32, cx = x + w / 2, base = y + d * 0.62 - h * 0.14;
      const g = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
      g.addColorStop(0, 'rgba(255,140,60,0.75)'); g.addColorStop(0.5, 'rgba(255,214,150,0.95)'); g.addColorStop(1, 'rgba(200,80,30,0.8)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, base - h * 0.74, r * 2, h * 0.74);
      ctx.strokeStyle = OUT; ctx.lineWidth = 1; ctx.strokeRect(cx - r, base - h * 0.74, r * 2, h * 0.74);
      for (const yy of [0.2, 0.5, 0.78]) {
        ctx.fillStyle = '#5d636b';
        ctx.beginPath(); ctx.ellipse(cx, base - h * 0.74 * yy, r * 1.2, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();
        ctx.stroke();
      }
      cylinder(ctx, cx, base - h * 0.74, r * 1.1, h * 0.1, '#6a7079');
      return true;
    }
    case 'consoleBank': {
      // Command consoles: a long desk with one station per ~1.1 m, screens, and chairs in front.
      const deskD = d * 0.48;
      box(ctx, x, y, w, deskD, h, mix(t.accent, '#55595f', 0.65), mix(t.accent, '#3f4349', 0.6), s * 0.06);
      const n = Math.max(2, Math.round(w / (s * 1.1)));
      for (let i = 0; i < n; i++) {
        const cx = x + (w * (i + 0.5)) / n;
        screen(ctx, cx - (w / n) * 0.38, y - h - s * 0.36, (w / n) * 0.76, s * 0.34);
        ctx.fillStyle = '#2b2f35'; ctx.fillRect(cx - (w / n) * 0.3, y - h + deskD * 0.55, (w / n) * 0.6, deskD * 0.2);
        ctx.fillStyle = mix(t.accent, '#ffffff', 0.3); ctx.fillRect(cx - (w / n) * 0.3, y - h + deskD * 0.55, (w / n) * 0.1, deskD * 0.08);
        chair(ctx, cx, y + d * 0.92, s, mix(t.accent, '#2b3036', 0.45));
      }
      return true;
    }
    case 'navTable': {
      const cx = x + w / 2, cy = y + d * 0.6, R = Math.min(w, d) * 0.48;
      cylinder(ctx, cx, cy, R * 0.35, h * 0.7, '#4d5157');
      ctx.fillStyle = '#2c3138';
      ctx.beginPath(); ctx.ellipse(cx, cy - h * 0.7, R, R * 0.42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = t.accent; ctx.lineWidth = Math.max(2, s * 0.05); ctx.stroke();
      ctx.fillStyle = '#1b2a2c';
      ctx.beginPath(); ctx.ellipse(cx, cy - h * 0.7, R * 0.82, R * 0.34, 0, 0, Math.PI * 2); ctx.fill();
      return true;
    }
    case 'serverRack': {
      box(ctx, x, y, w, d, h, '#3c4048', '#2e3238', s * 0.03);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      for (let i = 0; i < 9; i++) ctx.fillRect(x + w * 0.08, y + d - h + h * (0.06 + i * 0.1), w * 0.84, Math.max(1, h * 0.06));
      return true;
    }
    case 'bunk': {
      // Two-tier bunk: posts, lower and upper berths with personal blankets, ladder at the foot.
      const blanket = ['#c0473a', '#3f7a8c', '#7d8b5a', '#8e5a9b', '#d08c2f'][Math.floor(hash2(seed, 2) * 5)]!;
      const blanket2 = ['#3f7a8c', '#c0473a', '#d08c2f', '#7d8b5a'][Math.floor(hash2(seed, 5) * 4)]!;
      const post = Math.max(2, s * 0.06);
      ctx.fillStyle = '#6a5848';
      for (const px of [x, x + w - post]) for (const py of [y + post, y + d]) ctx.fillRect(px, py - h, post, h);
      for (const [lvl, col] of [[0.28, blanket], [0.8, blanket2]] as const) {
        const lh = h * lvl;
        box(ctx, x, y, w, d, lh, '#8a7460', '#6f5c4b', s * 0.03);
        ctx.fillStyle = '#f1ede4';
        ctx.beginPath(); ctx.roundRect(x + w * 0.08, y - lh + d * 0.04, w * 0.84, d * 0.92, s * 0.05); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(x + w * 0.16, y - lh + d * 0.06, w * 0.68, d * 0.16, s * 0.05); ctx.fill();
        ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x + w * 0.08, y - lh + d * 0.4, w * 0.84, d * 0.56, s * 0.04); ctx.fill();
        ctx.fillStyle = mix(col, '#ffffff', 0.35); ctx.fillRect(x + w * 0.08, y - lh + d * 0.4, w * 0.84, d * 0.06);
      }
      ctx.strokeStyle = '#4b3d31'; ctx.lineWidth = Math.max(1.5, s * 0.03);
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(x + w * 0.2, y + d - h * (0.2 + i * 0.18)); ctx.lineTo(x + w * 0.8, y + d - h * (0.2 + i * 0.18)); ctx.stroke(); }
      return true;
    }
    case 'table': {
      // Mess table with four chairs and a few personal items.
      const cx = x + w / 2, cy = y + d / 2;
      chair(ctx, cx, y + d * 0.18, s, '#7a5a46', false);
      box(ctx, x + w * 0.2, y + d * 0.22, w * 0.6, d * 0.56, h, '#b98a5e', '#946b46', s * 0.08);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx - w * 0.12, cy - h - d * 0.05, s * 0.07, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e2701d'; ctx.beginPath(); ctx.arc(cx + w * 0.14, cy - h + d * 0.05, s * 0.05, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f1ead8'; ctx.fillRect(cx - s * 0.06, cy - h - s * 0.1, s * 0.16, s * 0.1);
      chair(ctx, x + w * 0.08, cy + d * 0.12, s, '#7a5a46', false);
      chair(ctx, x + w * 0.92, cy + d * 0.12, s, '#7a5a46', false);
      chair(ctx, cx, y + d * 0.98, s, '#7a5a46', true);
      return true;
    }
    case 'shelf': {
      box(ctx, x, y, w, d, h, '#7f868e', '#9aa1a9', s * 0.02);
      const rows = 4;
      for (let r = 0; r < rows; r++) {
        const sy = y + d - h + (h * (r + 1)) / (rows + 0.4);
        ctx.fillStyle = '#5d636b'; ctx.fillRect(x + 2, sy, w - 4, Math.max(1.5, s * 0.03));
        let bx = x + w * 0.05;
        for (let i = 0; i < 6 && bx < x + w * 0.9; i++) {
          const bw = w * (0.1 + 0.08 * hash2(seed, r, i)), bh = (h / (rows + 0.4)) * (0.45 + 0.4 * hash2(i, r, seed));
          ctx.fillStyle = ['#c9a06a', '#6f8aa0', '#7d8b5a', '#d0d4d9', '#b55a46'][Math.floor(hash2(seed + 9, r, i) * 5)]!;
          ctx.fillRect(bx, sy - bh, bw, bh);
          bx += bw + w * 0.03;
        }
      }
      return true;
    }
    case 'crateStack': {
      // A cargo stack: two crates at the back, one in front, one on top, strapped.
      const c = Math.min(w, d) * 0.48;
      const crate = (cx: number, cy: number, z: number, col: string) => {
        box(ctx, cx, cy - z, c, c * 0.9, c * 0.85, mix(col, '#ffffff', 0.15), col, s * 0.03);
        ctx.strokeStyle = 'rgba(60,40,20,0.45)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx + 2, cy - z + c * 0.9 - c * 0.85 + 2); ctx.lineTo(cx + c - 2, cy - z + c * 0.9 - 2); ctx.stroke();
      };
      crate(x + w * 0.02, y, 0, '#b4834f');
      crate(x + w - c - w * 0.02, y, 0, '#a7794a');
      crate(x + w * 0.26, y + d - c * 0.95, 0, '#c08f58');
      crate(x + w * 0.04, y, c * 0.85, '#9e7245');
      ctx.fillStyle = '#e3a72f'; ctx.fillRect(x + w * 0.26, y + d - c * 0.95 - c * 0.85 + c * 0.3, c, Math.max(2, s * 0.05));
      return true;
    }
    case 'container': {
      const col = ['#c36a2d', '#3f7a8c', '#6f7d4e', '#8e5a4b'][Math.floor(hash2(seed, 7) * 4)]!;
      box(ctx, x, y, w, d, h, mix(col, '#ffffff', 0.18), col, s * 0.03);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      const along = w >= d;
      for (let i = 1; i < 8; i++) {
        if (along) ctx.fillRect(x + (w * i) / 8, y + d - h, 1.5, h);
        else ctx.fillRect(x, y + d - h + (h * i) / 8, w, 1.2);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = `800 ${Math.round(s * 0.16)}px "Arial Narrow", system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`LB-${100 + Math.floor(hash2(seed, 3) * 800)}`, x + w / 2, y + d - h / 2, w * 0.8);
      return true;
    }
    case 'commsConsole': {
      const deskD = d * 0.5;
      box(ctx, x, y, w, deskD, h, '#9a8a78', '#7c6d5e', s * 0.04);
      box(ctx, x + w * 0.08, y + deskD * 0.1, w * 0.5, deskD * 0.5, h + s * 0.45, '#4b5058', '#3a3f46', s * 0.03);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) lamp(ctx, x + w * (0.15 + i * 0.13), y + deskD * 0.6 - h - s * (0.38 - j * 0.15), Math.max(1.5, s * 0.035), j ? '#d9dee3' : t.accent, false);
      screen(ctx, x + w * 0.64, y - h - s * 0.3, w * 0.3, s * 0.3);
      ctx.strokeStyle = '#2b2d31'; ctx.lineWidth = Math.max(1.5, s * 0.03);
      ctx.beginPath(); ctx.arc(x + w * 0.75, y - h + deskD * 0.6, s * 0.1, Math.PI, 0); ctx.stroke();
      chair(ctx, x + w * 0.45, y + d * 0.92, s, '#5a4a3c');
      return true;
    }
    case 'antennaRack': {
      box(ctx, x + w * 0.15, y + d * 0.2, w * 0.7, d * 0.6, h * 0.25, '#55595f', '#43474d', s * 0.03);
      const cx = x + w / 2;
      ctx.strokeStyle = '#aab1b9'; ctx.lineWidth = Math.max(2, s * 0.05);
      ctx.beginPath(); ctx.moveTo(cx, y + d * 0.5 - h * 0.25); ctx.lineTo(cx, y - h); ctx.stroke();
      ctx.lineWidth = Math.max(1.5, s * 0.03);
      for (const [yy, len] of [[0.55, 0.42], [0.72, 0.32], [0.88, 0.22]] as const) {
        ctx.beginPath(); ctx.moveTo(cx - w * len, y + d * 0.5 - h * yy); ctx.lineTo(cx + w * len, y + d * 0.5 - h * yy); ctx.stroke();
      }
      lamp(ctx, cx, y - h, Math.max(2, s * 0.05), '#ff6b5b', false);
      return true;
    }
    case 'dishArray': {
      const cx = x + w / 2, base = y + d * 0.7;
      cylinder(ctx, cx, base, Math.min(w, d) * 0.3, h * 0.2, '#55595f');
      ctx.fillStyle = '#7d838a'; ctx.fillRect(cx - s * 0.06, base - h * 0.55, s * 0.12, h * 0.35);
      return true;
    }
    case 'fumeHood': {
      box(ctx, x, y, w, d, h * 0.42, '#d7dce1', '#c3c9cf', s * 0.03);
      box(ctx, x, y, w, d * 0.9, h, '#e8ebee', '#dfe3e7', s * 0.03);
      const gx = x + w * 0.08, gy = y + d * 0.9 - h + h * 0.12, gw = w * 0.84, gh = h * 0.42;
      const g = ctx.createLinearGradient(gx, gy, gx + gw, gy + gh);
      g.addColorStop(0, 'rgba(210,235,240,0.9)'); g.addColorStop(1, 'rgba(140,180,190,0.85)');
      ctx.fillStyle = g; ctx.fillRect(gx, gy, gw, gh);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.moveTo(gx + gw * 0.1, gy); ctx.lineTo(gx + gw * 0.3, gy); ctx.lineTo(gx + gw * 0.1, gy + gh * 0.6); ctx.fill();
      for (let i = 0; i < 3; i++) { ctx.fillStyle = ['#7fd17b', '#9b7fd6', '#f0b45a'][i]!; ctx.fillRect(gx + gw * (0.2 + i * 0.22), gy + gh * 0.62, gw * 0.08, gh * 0.3); }
      ctx.fillStyle = '#9aa1a9'; ctx.fillRect(x + w * 0.42, y - h - s * 0.6, w * 0.16, s * 0.6 + d * 0.1);
      return true;
    }
    case 'labIsland': {
      box(ctx, x, y, w, d, h, '#2f3a3a', '#d7dce1', s * 0.05);
      ctx.fillStyle = 'rgba(30,24,34,0.25)'; for (let i = 1; i < 4; i++) ctx.fillRect(x + (w * i) / 4, y + d - h + h * 0.15, 1, h * 0.75);
      const top = y - h;
      // Microscope, beakers, test-tube rack.
      ctx.fillStyle = '#e8ebee'; ctx.fillRect(x + w * 0.1, top + d * 0.2, w * 0.1, d * 0.35);
      ctx.fillStyle = '#3a3f46'; ctx.fillRect(x + w * 0.13, top + d * 0.05, w * 0.04, d * 0.3);
      const cols = ['#7fd17b', '#9b7fd6', '#f0b45a', '#5ab0d6'];
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = 'rgba(220,240,245,0.85)'; ctx.fillRect(x + w * (0.35 + i * 0.08), top + d * 0.25, w * 0.05, d * 0.35);
        ctx.fillStyle = cols[i]!; ctx.fillRect(x + w * (0.35 + i * 0.08), top + d * 0.42, w * 0.05, d * 0.18);
      }
      ctx.fillStyle = '#c9ced4'; ctx.fillRect(x + w * 0.72, top + d * 0.3, w * 0.18, d * 0.25);
      return true;
    }
  }
  return false;
}

/** Animated layer (fans, cores, holograms, LEDs, screens). Returns false for kinds it doesn't animate. */
export function drawMachineAnimated(ctx: Ctx, kind: string, b: Body, t: RoomTheme, time: number, seed: number): boolean {
  const { x, y, w, d, h, s } = b;
  switch (kind) {
    case 'engineCore': {
      const ix = x + w / 2, iy = y + d * 0.84 - h * 0.42, R = Math.min(w * 0.3, h * 0.36);
      ctx.save(); ctx.translate(ix, iy); ctx.rotate(time * 6);
      ctx.fillStyle = '#9aa1a9';
      for (let i = 0; i < 6; i++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.ellipse(R * 0.5, 0, R * 0.48, R * 0.16, 0.5, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
      ctx.fillStyle = '#3c4048'; ctx.beginPath(); ctx.arc(ix, iy, R * 0.18, 0, Math.PI * 2); ctx.fill();
      lamp(ctx, x + w * 0.12, y + d * 0.84 - h * 0.7, Math.max(2, s * 0.05), Math.sin(time * 4 + seed) > 0 ? '#7fe08a' : '#2b3a2e', false);
      return true;
    }
    case 'generator': case 'controlPanel': case 'monitor':
      if (kind === 'generator') trace(ctx, x + w * 0.62 + 2, y + d - h + h * 0.18 + 2, w * 0.28 - 4, h * 0.24 - 4, mix(t.accent, '#d6fff6', 0.45), time, seed, false);
      else trace(ctx, x + w * 0.14 + 2, y - h + d * 0.1 + h * 0.05 + 2, w * 0.72 - 4, h * 0.3 - 4, kind === 'monitor' ? '#7ff0c8' : mix(t.accent, '#d6fff6', 0.45), time, seed, kind === 'monitor');
      return true;
    case 'reactorCore': {
      const r = Math.min(w, d) * 0.32, cx = x + w / 2, base = y + d * 0.62 - h * 0.14;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4 + seed);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(cx, base - h * 0.4, 0, cx, base - h * 0.4, r * 3);
      g.addColorStop(0, `rgba(255,170,90,${0.25 + 0.2 * pulse})`); g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g; ctx.fillRect(cx - r * 3, base - h * 0.4 - r * 3, r * 6, r * 6);
      ctx.restore();
      return true;
    }
    case 'consoleBank': {
      const n = Math.max(2, Math.round(w / (s * 1.1)));
      for (let i = 0; i < n; i++) {
        const cx = x + (w * (i + 0.5)) / n;
        trace(ctx, cx - (w / n) * 0.38 + 2, y - h - s * 0.36 + 2, (w / n) * 0.76 - 4, s * 0.34 - 4, mix(t.accent, '#fff3d6', 0.4), time, seed + i, i % 2 === 0);
      }
      return true;
    }
    case 'navTable': {
      const cx = x + w / 2, cy = y + d * 0.6 - h * 0.7, R = Math.min(w, d) * 0.48;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const col = mix(t.accent, '#fff1c8', 0.4);
      ctx.strokeStyle = col; ctx.globalAlpha = 0.55; ctx.lineWidth = Math.max(1, s * 0.025);
      const py = cy - s * 0.55, pr = R * 0.32;
      ctx.beginPath(); ctx.arc(cx, py, pr, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(cx, py, pr * Math.abs(Math.cos(time * 0.8 + i)), pr, 0, 0, Math.PI * 2); ctx.stroke(); }
      ctx.beginPath(); ctx.ellipse(cx, py, pr * 1.8, pr * 0.5, 0.2, 0, Math.PI * 2); ctx.stroke();
      const a = time * 1.2;
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * pr * 1.8, py + Math.sin(a) * pr * 0.5, s * 0.04, 0, Math.PI * 2); ctx.fill();
      const beam = ctx.createLinearGradient(0, cy, 0, py - pr);
      beam.addColorStop(0, 'rgba(255,230,170,0.25)'); beam.addColorStop(1, 'rgba(255,230,170,0)');
      ctx.globalAlpha = 1; ctx.fillStyle = beam;
      ctx.beginPath(); ctx.moveTo(cx - R * 0.6, cy); ctx.lineTo(cx + R * 0.6, cy); ctx.lineTo(cx + pr * 1.2, py - pr); ctx.lineTo(cx - pr * 1.2, py - pr); ctx.fill();
      ctx.restore();
      return true;
    }
    case 'serverRack': {
      for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) {
        const on = Math.sin(time * (2 + j) + i * 1.7 + seed) > 0.2;
        lamp(ctx, x + w * (0.65 + j * 0.1), y + d - h + h * (0.09 + i * 0.1), Math.max(1, s * 0.022), on ? (j === 2 ? '#ffb347' : '#7fe08a') : '#25302a', false);
      }
      return true;
    }
    case 'commsConsole':
      trace(ctx, x + w * 0.64 + 2, y - h - s * 0.3 + 2, w * 0.3 - 4, s * 0.3 - 4, mix(t.accent, '#d6fff6', 0.4), time, seed, false);
      return true;
    case 'antennaRack':
      lamp(ctx, x + w / 2, y - h, Math.max(2, s * 0.05), Math.sin(time * 3 + seed) > 0 ? '#ff6b5b' : '#5a2a22', Math.sin(time * 3 + seed) > 0);
      return true;
    case 'dishArray': {
      // The dish slowly sweeps left and right on its yoke.
      const cx = x + w / 2, cy = y + d * 0.7 - h * 0.62, R = Math.min(w, d) * 0.46;
      const sweep = Math.sin(time * 0.5 + seed) * 0.5;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(sweep * 0.4);
      const g = ctx.createRadialGradient(-R * 0.2, -R * 0.1, R * 0.1, 0, 0, R);
      g.addColorStop(0, '#f3f5f7'); g.addColorStop(1, '#a9b1b9');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, 0, R, R * (0.55 + 0.15 * Math.cos(sweep)), 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = OUT; ctx.lineWidth = 1; ctx.stroke();
      ctx.strokeStyle = '#7d838a'; ctx.lineWidth = Math.max(1.5, s * 0.03);
      ctx.beginPath(); ctx.moveTo(-R * 0.6, 0); ctx.lineTo(0, -R * 0.55); ctx.lineTo(R * 0.6, 0); ctx.stroke();
      lamp(ctx, 0, -R * 0.55, Math.max(2, s * 0.045), t.accent, false);
      ctx.restore();
      return true;
    }
    case 'labIsland': {
      for (let i = 0; i < 3; i++) {
        const ph = (time * 0.8 + i * 0.37 + seed * 0.1) % 1;
        ctx.fillStyle = `rgba(255,255,255,${0.6 * (1 - ph)})`;
        ctx.beginPath(); ctx.arc(x + w * (0.375 + i * 0.08), y - h + d * (0.42 - ph * 0.18), Math.max(1, s * 0.02), 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
  }
  return false;
}
