// Floor layer: materials per room, corridor plating, thresholds, stencils, baked light and shadow.
// Rendered once per map and scale into an offscreen canvas.

import { CELL, CORRIDOR, DOOR, FLOOR, OBSTACLE, WALL, type Rect, type WorldGeometry } from '../../gen/geometry';
import type { LogicalMap } from '../../core/types';
import { CORRIDOR_THEME, hash2, mix, themeFor, WALL_H, type RoomTheme } from './palette';
import { propHeight } from './props';

type Ctx = CanvasRenderingContext2D;

function cellPattern(ctx: Ctx, t: RoomTheme, cx: number, cy: number, s: number): void {
  const x = cx * s, y = cy * s;
  const h = hash2(cx, cy, 7);
  ctx.fillStyle = h < 0.5 ? t.floor : t.floorAlt;
  ctx.fillRect(x, y, s, s);
  ctx.strokeStyle = t.floorLine;
  ctx.lineWidth = Math.max(1, s / 40);
  switch (t.pattern) {
    case 'tiles': {
      ctx.fillStyle = mix(t.floor, '#ffffff', 0.25 * h);
      ctx.fillRect(x + s * 0.06, y + s * 0.06, s * 0.88, s * 0.88);
      ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
      break;
    }
    case 'plate': {
      // 2x2-cell plates with rivets on the plate corners and fine brushed streaks.
      if (cx % 2 === 0) { ctx.beginPath(); ctx.moveTo(x + 0.5, y); ctx.lineTo(x + 0.5, y + s); ctx.stroke(); }
      if (cy % 2 === 0) { ctx.beginPath(); ctx.moveTo(x, y + 0.5); ctx.lineTo(x + s, y + 0.5); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      for (let i = 0; i < 4; i++) {
        const yy = y + s * (0.15 + 0.22 * i + 0.05 * hash2(cx, cy, i));
        ctx.beginPath(); ctx.moveTo(x + s * 0.08, yy); ctx.lineTo(x + s * 0.92, yy); ctx.stroke();
      }
      if (cx % 2 === 0 && cy % 2 === 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        for (const [dx, dy] of [[0.12, 0.12], [0.12, 0.88], [0.88, 0.12]]) {
          ctx.beginPath(); ctx.arc(x + s * dx!, y + s * dy!, s * 0.035, 0, Math.PI * 2); ctx.fill();
        }
      }
      break;
    }
    case 'grate': {
      ctx.fillStyle = '#2a1a12';
      ctx.fillRect(x, y, s, s);
      const glow = ctx.createRadialGradient(x + s / 2, y + s / 2, 0, x + s / 2, y + s / 2, s * 0.7);
      glow.addColorStop(0, 'rgba(255,138,60,0.35)');
      glow.addColorStop(1, 'rgba(255,138,60,0.05)');
      ctx.fillStyle = glow;
      ctx.fillRect(x, y, s, s);
      ctx.fillStyle = t.floor;
      for (let i = 0; i < 4; i++) ctx.fillRect(x + (i * s) / 4, y, s * 0.12, s);
      ctx.fillRect(x, y, s, s * 0.1);
      break;
    }
    case 'planks': {
      const off = (cy % 2) * 0.5;
      ctx.beginPath(); ctx.moveTo(x, y + 0.5); ctx.lineTo(x + s, y + 0.5); ctx.stroke();
      const jx = x + s * ((off + (cx % 3) * 0.33) % 1);
      ctx.beginPath(); ctx.moveTo(jx, y); ctx.lineTo(jx, y + s); ctx.stroke();
      ctx.strokeStyle = 'rgba(70,45,25,0.18)';
      for (let i = 0; i < 2; i++) {
        const yy = y + s * (0.3 + 0.35 * i + 0.1 * hash2(cx, cy, 3 + i));
        ctx.beginPath(); ctx.moveTo(x, yy); ctx.bezierCurveTo(x + s * 0.3, yy - s * 0.04, x + s * 0.6, yy + s * 0.04, x + s, yy); ctx.stroke();
      }
      break;
    }
    case 'rubber': {
      ctx.fillStyle = t.floorLine;
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        ctx.beginPath(); ctx.arc(x + s * (0.25 + 0.5 * i), y + s * (0.25 + 0.5 * j), s * 0.09, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'vinyl': {
      if (cx % 3 === 0) { ctx.beginPath(); ctx.moveTo(x + 0.5, y); ctx.lineTo(x + 0.5, y + s); ctx.stroke(); }
      if (cy % 3 === 0) { ctx.beginPath(); ctx.moveTo(x, y + 0.5); ctx.lineTo(x + s, y + 0.5); ctx.stroke(); }
      ctx.fillStyle = 'rgba(60,80,60,0.12)';
      for (let i = 0; i < 5; i++) ctx.fillRect(x + s * hash2(cx, cy, 20 + i), y + s * hash2(cx, cy, 40 + i), s * 0.04, s * 0.04);
      break;
    }
    case 'chevron':
    case 'carpet': {
      ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
      break;
    }
  }
  // Subtle wear.
  if (h > 0.86) {
    ctx.fillStyle = 'rgba(60,45,40,0.06)';
    ctx.beginPath();
    ctx.ellipse(x + s * hash2(cx, cy, 1), y + s * hash2(cx, cy, 2), s * 0.3, s * 0.18, h * 6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function hazardStripes(ctx: Ctx, x: number, y: number, w: number, h: number, s: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#2b2a2e';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#e3a72f';
  const step = s * 0.35;
  for (let i = -h; i < w + h; i += step * 2) {
    ctx.beginPath();
    ctx.moveTo(x + i, y + h);
    ctx.lineTo(x + i + step, y + h);
    ctx.lineTo(x + i + step + h, y);
    ctx.lineTo(x + i + h, y);
    ctx.fill();
  }
  ctx.restore();
}

function stencil(ctx: Ctx, text: string, x: number, y: number, size: number, color: string): void {
  ctx.save();
  ctx.font = `800 ${Math.round(size)}px "Arial Narrow", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.16;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** A rectangle of cells [x0, x1) x [y0, y1). */
export interface CellRegion {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const overlaps = (r: CellRegion, x0: number, y0: number, x1: number, y1: number) => x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0;

/**
 * Paints the floor for one region of the map at `cellPx` pixels per cell. The context must be set up
 * so map pixel (0, 0) is at the origin; anything outside the target canvas is simply clipped.
 */
export function paintFloor(ctx: Ctx, g: WorldGeometry, map: LogicalMap, cellPx: number, region: CellRegion = { x0: 0, y0: 0, x1: g.width, y1: g.height }): void {
  const s = cellPx;
  const k = s / CELL;
  const { width, height, cells, roomOf } = g;
  const rx0 = Math.max(0, region.x0), ry0 = Math.max(0, region.y0), rx1 = Math.min(width, region.x1), ry1 = Math.min(height, region.y1);
  for (let cy = ry0; cy < ry1; cy++) {
    for (let cx = rx0; cx < rx1; cx++) {
      const kind = cells[cy * width + cx]!;
      if (kind === FLOOR || kind === OBSTACLE) cellPattern(ctx, themeFor(map.rooms[roomOf[cy * width + cx]!]!.type), cx, cy, s);
      else if (kind === CORRIDOR) cellPattern(ctx, CORRIDOR_THEME, cx, cy, s);
      else if (kind === DOOR) {
        cellPattern(ctx, CORRIDOR_THEME, cx, cy, s);
        ctx.fillStyle = 'rgba(30,30,34,0.25)';
        ctx.fillRect(cx * s, cy * s, s, s);
      } else if (kind === WALL) {
        // Under walls (only visible through openings): dark steel.
        ctx.fillStyle = '#3a3e45';
        ctx.fillRect(cx * s, cy * s, s, s);
      }
    }
  }

  // Corridor edge lines: amber lines along corridor cells that touch a wall.
  ctx.fillStyle = 'rgba(227,167,47,0.85)';
  for (let cy = Math.max(1, ry0); cy < Math.min(height - 1, ry1); cy++) {
    for (let cx = Math.max(1, rx0); cx < Math.min(width - 1, rx1); cx++) {
      if (cells[cy * width + cx] !== CORRIDOR) continue;
      const lw = s * 0.07, inset = s * 0.12;
      if (cells[cy * width + cx - 1] === WALL) ctx.fillRect(cx * s + inset, cy * s, lw, s);
      if (cells[cy * width + cx + 1] === WALL) ctx.fillRect((cx + 1) * s - inset - lw, cy * s, lw, s);
      if (cells[(cy - 1) * width + cx] === WALL) ctx.fillRect(cx * s, cy * s + inset, s, lw);
      if (cells[(cy + 1) * width + cx] === WALL) ctx.fillRect(cx * s, (cy + 1) * s - inset - lw, s, lw);
    }
  }

  // Door thresholds: hazard stripes across the doorway.
  for (const d of g.doors) {
    const xs = d.cells.map(([x]) => x), ys = d.cells.map(([, y]) => y);
    if (!overlaps(region, Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys) + 1)) continue;
    const x0 = Math.min(...xs) * s, y0 = Math.min(...ys) * s, x1 = (Math.max(...xs) + 1) * s, y1 = (Math.max(...ys) + 1) * s;
    const horizontal = d.side === 'N' || d.side === 'S';
    if (horizontal) hazardStripes(ctx, x0, y0 + s * 0.38, x1 - x0, s * 0.24, s);
    else hazardStripes(ctx, x0 + s * 0.38, y0, s * 0.24, y1 - y0, s);
  }

  // Per-room decor: stencil, accent markings, light pool and soft edge shading.
  g.rooms.forEach((r, id) => {
    if (!overlaps(region, r.x, r.y, r.x + r.w, r.y + r.h)) return;
    roomDecor(ctx, r, themeFor(map.rooms[id]!.type), map.rooms[id]!.type, s);
  });

  // Baked shadows from the north-west key light: walls and props cast soft shadows to the south-east.
  // Drawn sharp onto one small offscreen layer (region + 1-cell margin so blurs meet seamlessly
  // across chunk edges), then blurred once.
  const m = 1;
  const lx0 = rx0 - m, ly0 = ry0 - m;
  const layer = document.createElement('canvas');
  layer.width = (rx1 - rx0 + 2 * m) * s;
  layer.height = (ry1 - ry0 + 2 * m) * s;
  const lc = layer.getContext('2d')!;
  lc.translate(-lx0 * s, -ly0 * s);
  lc.fillStyle = '#1e1628';
  for (let cy = Math.max(1, ly0); cy < Math.min(height, ry1 + m); cy++) {
    for (let cx = Math.max(1, lx0); cx < Math.min(width, rx1 + m); cx++) {
      if (cells[cy * width + cx] === WALL || cells[cy * width + cx] === 0) continue;
      const north = cells[(cy - 1) * width + cx]!, west = cells[cy * width + cx - 1]!;
      if (north === WALL) lc.fillRect(cx * s, cy * s, s, s * 0.45);
      if (west === WALL) lc.fillRect(cx * s, cy * s, s * 0.32, s);
    }
  }
  const shadowRegion = { x0: lx0, y0: ly0, x1: rx1 + m, y1: ry1 + m };
  for (const p of g.props) {
    if (!overlaps(shadowRegion, p.rect.x, p.rect.y, p.rect.x + p.rect.w + 1, p.rect.y + p.rect.h + 1)) continue;
    const off = propHeight(p.kind) * k * 0.35;
    lc.fillRect(p.rect.x * s + off * 0.7, p.rect.y * s + off * 0.5, p.rect.w * s, p.rect.h * s);
  }
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.filter = `blur(${Math.max(1, s * 0.12)}px)`;
  ctx.drawImage(layer, lx0 * s, ly0 * s);
  ctx.restore();
  void WALL_H;
}

function roomDecor(ctx: Ctx, r: Rect, t: RoomTheme, type: string, s: number): void {
  const x = r.x * s, y = r.y * s, w = r.w * s, h = r.h * s;
  // Light pool (warm/cool by room) and darker edges: depth without glow.
  const cxp = x + w * 0.45, cyp = y + h * 0.45;
  const pool = ctx.createRadialGradient(cxp, cyp, 0, cxp, cyp, Math.max(w, h) * 0.75);
  pool.addColorStop(0, hexA(t.light, 0.22));
  pool.addColorStop(0.6, hexA(t.light, 0.05));
  pool.addColorStop(1, 'rgba(30,22,40,0.16)');
  ctx.fillStyle = pool;
  ctx.fillRect(x, y, w, h);

  // Room-type markings.
  if (type === 'medbay') {
    // A red cross inset in the floor and a teal walkway band.
    const c = Math.min(w, h) * 0.12;
    ctx.fillStyle = 'rgba(214,69,69,0.35)';
    ctx.fillRect(x + w * 0.5 - c * 0.35, y + h * 0.55 - c, c * 0.7, c * 2);
    ctx.fillRect(x + w * 0.5 - c, y + h * 0.55 - c * 0.35, c * 2, c * 0.7);
    ctx.fillStyle = 'rgba(42,157,143,0.18)';
    ctx.fillRect(x, y + h - s * 1.4, w, s * 0.18);
  } else if (type === 'escapePod') {
    // Orange launch chevrons pointing at the console.
    ctx.fillStyle = 'rgba(226,112,29,0.55)';
    for (let i = 0; i < 3; i++) {
      const cy = y + h * 0.78 - i * s * 0.55, cx = x + w / 2;
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.9, cy);
      ctx.lineTo(cx, cy - s * 0.45);
      ctx.lineTo(cx + s * 0.9, cy);
      ctx.lineTo(cx + s * 0.9, cy + s * 0.18);
      ctx.lineTo(cx, cy - s * 0.27);
      ctx.lineTo(cx - s * 0.9, cy + s * 0.18);
      ctx.fill();
    }
  } else if (type === 'engine' || type === 'reactor' || type === 'cargo') {
    ctx.strokeStyle = 'rgba(227,167,47,0.5)';
    ctx.lineWidth = s * 0.08;
    ctx.setLineDash([s * 0.3, s * 0.2]);
    ctx.strokeRect(x + s * 0.6, y + s * 0.6, w - s * 1.2, h - s * 1.2);
    ctx.setLineDash([]);
  } else if (type === 'crewQuarters') {
    ctx.fillStyle = 'rgba(192,71,58,0.28)';
    ctx.beginPath();
    ctx.roundRect(x + w * 0.3, y + h * 0.35, w * 0.4, h * 0.35, s * 0.3);
    ctx.fill();
  }
  stencil(ctx, t.sign, x + w / 2, y + h - s * 0.8, s * 0.7, '#1d1a22');
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
