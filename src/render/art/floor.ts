// Floor layer: materials per room, corridor plating, thresholds, stencils, baked light and shadow.
// Rendered once per map and scale into an offscreen canvas.

import { CELL, CORRIDOR, DOOR, FLOOR, OBSTACLE, WALL, type Door, type Prop, type Rect, type WorldGeometry } from '../../gen/geometry';
import type { LogicalMap } from '../../core/types';
import { CORRIDOR_THEME, DISPLAY_FONT, hash2, mix, themeFor, WALL_H, type RoomTheme } from './palette';
import { propBody } from './props';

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
  ctx.font = `${Math.round(size)}px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.18;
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
    roomDecor(ctx, r, themeFor(map.rooms[id]!.type), map.rooms[id]!.type, s, g.doors.filter((d) => d.room === id), g.props.filter((p) => p.room === id));
  });

  // Corridors: a recessed centre grating strip running along each corridor piece.
  for (const c of g.corridors) {
    const rr = c.rect;
    if (!overlaps(region, rr.x, rr.y, rr.x + rr.w, rr.y + rr.h)) continue;
    const gw = s * 0.5;
    const gx = c.vertical ? (rr.x + rr.w / 2) * s - gw / 2 : rr.x * s;
    const gy = c.vertical ? rr.y * s : (rr.y + rr.h / 2) * s - gw / 2;
    const gwid = c.vertical ? gw : rr.w * s, ghei = c.vertical ? rr.h * s : gw;
    ctx.fillStyle = '#3b3f46';
    ctx.fillRect(gx, gy, gwid, ghei);
    ctx.fillStyle = '#6e737b';
    const step = s * 0.12;
    if (c.vertical) for (let yy = gy; yy < gy + ghei; yy += step) ctx.fillRect(gx + 1, yy, gwid - 2, step * 0.45);
    else for (let xx = gx; xx < gx + gwid; xx += step) ctx.fillRect(xx, gy + 1, step * 0.45, ghei - 2);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    if (c.vertical) ctx.fillRect(gx, gy, 1, ghei); else ctx.fillRect(gx, gy, gwid, 1);
  }

  // Doorways: warm light spills a little way into rooms and corridors ("go here").
  for (const d of g.doors) {
    const xs = d.cells.map(([cx]) => cx), ys = d.cells.map(([, cy]) => cy);
    if (!overlaps({ x0: region.x0 - 3, y0: region.y0 - 3, x1: region.x1 + 3, y1: region.y1 + 3 }, Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys) + 1)) continue;
    const cx = ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * s, cy = ((Math.min(...ys) + Math.max(...ys) + 1) / 2) * s;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 2.2);
    glow.addColorStop(0, 'rgba(255,236,200,0.26)');
    glow.addColorStop(1, 'rgba(255,236,200,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - s * 2.2, cy - s * 2.2, s * 4.4, s * 4.4);
  }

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
    // Shadow of the real-size object (not the whole footprint), cast to the south-east.
    const b = propBody(p, s);
    const off = Math.min(b.h, s * 1.2) * 0.3;
    lc.beginPath();
    lc.roundRect(b.x + off * 0.7, b.y + off * 0.4, b.w, b.d, s * 0.08);
    lc.fill();
  }
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.filter = `blur(${Math.max(1, s * 0.12)}px)`;
  ctx.drawImage(layer, lx0 * s, ly0 * s);
  ctx.restore();
  void WALL_H;
}

function roomDecor(ctx: Ctx, r: Rect, t: RoomTheme, type: string, s: number, doors: readonly Door[], props: readonly Prop[]): void {
  const x = r.x * s, y = r.y * s, w = r.w * s, h = r.h * s;
  // Perimeter band: a darker material strip along the walls with an inner trim line.
  const band = s * 0.38;
  ctx.fillStyle = mix(t.floorLine, '#1a1520', 0.12);
  ctx.fillRect(x, y, w, band); ctx.fillRect(x, y + h - band, w, band);
  ctx.fillRect(x, y, band, h); ctx.fillRect(x + w - band, y, band, h);
  ctx.fillStyle = mix(t.accent, '#ffffff', 0.3);
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = Math.max(1, s * 0.03);
  ctx.strokeRect(x + band + 1, y + band + 1, w - band * 2 - 2, h - band * 2 - 2);
  ctx.globalAlpha = 1;

  // Light: a warm pool under the ceiling light, a band of cove light near the back wall, dark corners.
  const cxp = x + w * 0.5, cyp = y + h * 0.48;
  const pool = ctx.createRadialGradient(cxp, cyp, 0, cxp, cyp, Math.max(w, h) * 0.7);
  pool.addColorStop(0, hexA(t.light, 0.28));
  pool.addColorStop(0.55, hexA(t.light, 0.06));
  pool.addColorStop(1, 'rgba(30,22,40,0.2)');
  ctx.fillStyle = pool;
  ctx.fillRect(x, y, w, h);
  const cove = ctx.createLinearGradient(0, y, 0, y + s * 2.2);
  cove.addColorStop(0, 'rgba(255,232,190,0.2)');
  cove.addColorStop(1, 'rgba(255,232,190,0)');
  ctx.fillStyle = cove;
  ctx.fillRect(x, y, w, s * 2.2);

  const doorInner = doors.map((d) => {
    const dx = Math.min(...d.cells.map(([cx]) => cx)), dy = Math.min(...d.cells.map(([, cy]) => cy));
    const vertical = d.side === 'E' || d.side === 'W';
    const px = vertical ? (d.side === 'W' ? r.x : r.x + r.w - 1) : dx;
    const py = vertical ? dy : (d.side === 'N' ? r.y : r.y + r.h - 1);
    return { x: (px + (vertical ? 0.5 : 1)) * s, y: (py + (vertical ? 1 : 0.5)) * s };
  });

  if (type === 'medbay') {
    // Bed bay: a calm tinted zone under the beds along the back wall.
    const beds = props.filter((p) => p.kind === 'medBed' && p.rect.y === r.y);
    if (beds.length) {
      const bx0 = Math.min(...beds.map((p) => p.rect.x)) - 0.4, bx1 = Math.max(...beds.map((p) => p.rect.x + p.rect.w)) + 0.4;
      const depth = Math.max(...beds.map((p) => p.rect.h)) + 0.5;
      ctx.fillStyle = 'rgba(42,157,143,0.12)';
      ctx.beginPath(); ctx.roundRect(bx0 * s, y + band, (bx1 - bx0) * s, depth * s, s * 0.15); ctx.fill();
      ctx.strokeStyle = 'rgba(42,157,143,0.35)'; ctx.lineWidth = Math.max(1, s * 0.025);
      ctx.setLineDash([s * 0.18, s * 0.12]);
      ctx.beginPath(); ctx.moveTo(bx0 * s, y + band + depth * s); ctx.lineTo(bx1 * s, y + band + depth * s); ctx.stroke();
      ctx.setLineDash([]);
    }
    // Treatment emblem: a ring with a cross, inlaid at the room's heart.
    const ex = x + w * 0.5, ey = y + h * 0.6, R = Math.min(w, h) * 0.2;
    ctx.strokeStyle = 'rgba(42,157,143,0.45)'; ctx.lineWidth = s * 0.1;
    ctx.beginPath(); ctx.arc(ex, ey, R, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(42,157,143,0.25)'; ctx.lineWidth = s * 0.04;
    ctx.beginPath(); ctx.arc(ex, ey, R * 1.25, 0, Math.PI * 2); ctx.stroke();
    const c = R * 0.55;
    ctx.fillStyle = 'rgba(214,69,69,0.42)';
    ctx.fillRect(ex - c * 0.32, ey - c, c * 0.64, c * 2); ctx.fillRect(ex - c, ey - c * 0.32, c * 2, c * 0.64);
    // Leading line from each door to the emblem.
    ctx.strokeStyle = 'rgba(42,157,143,0.4)'; ctx.lineWidth = s * 0.07; ctx.lineCap = 'round';
    for (const d of doorInner) {
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(ex + (d.x > ex ? R * 1.25 : -R * 1.25), d.y); ctx.lineTo(ex + (d.x > ex ? R * 1.25 : -R * 1.25), ey); ctx.stroke();
    }
    ctx.lineCap = 'butt';
  } else if (type === 'escapePod') {
    // Launch bay: hazard border, a launch circle under the console, chevrons pointing at the hatch.
    const hb = s * 0.18;
    ctx.save();
    ctx.beginPath(); ctx.rect(x + band, y + band, w - band * 2, h - band * 2); ctx.rect(x + band + hb, y + band + hb, w - band * 2 - hb * 2, h - band * 2 - hb * 2);
    ctx.clip('evenodd');
    ctx.fillStyle = '#2b2a2e'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#e3a72f';
    for (let i = -h; i < w + h; i += s * 0.5) {
      ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + s * 0.25, y + h); ctx.lineTo(x + i + s * 0.25 + h, y); ctx.lineTo(x + i + h, y); ctx.fill();
    }
    ctx.restore();
    const cx = x + w / 2;
    ctx.fillStyle = 'rgba(226,112,29,0.55)';
    for (let i = 0; i < 3; i++) {
      const cy = y + h * 0.82 - i * s * 0.6;
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.8, cy); ctx.lineTo(cx, cy - s * 0.4); ctx.lineTo(cx + s * 0.8, cy);
      ctx.lineTo(cx + s * 0.8, cy + s * 0.16); ctx.lineTo(cx, cy - s * 0.24); ctx.lineTo(cx - s * 0.8, cy + s * 0.16);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(226,112,29,0.6)'; ctx.lineWidth = s * 0.06;
    ctx.beginPath(); ctx.arc(cx, y + h * 0.42, s * 0.9, 0, Math.PI * 2); ctx.stroke();
  } else if (type === 'engine' || type === 'reactor' || type === 'cargo') {
    ctx.strokeStyle = 'rgba(227,167,47,0.55)';
    ctx.lineWidth = s * 0.08;
    ctx.setLineDash([s * 0.3, s * 0.2]);
    ctx.strokeRect(x + s * 0.9, y + s * 0.9, w - s * 1.8, h - s * 1.8);
    ctx.setLineDash([]);
  } else if (type === 'crewQuarters') {
    ctx.fillStyle = 'rgba(192,71,58,0.28)';
    ctx.beginPath(); ctx.roundRect(x + w * 0.3, y + h * 0.35, w * 0.4, h * 0.35, s * 0.3); ctx.fill();
    ctx.strokeStyle = 'rgba(240,220,190,0.35)'; ctx.lineWidth = s * 0.04;
    ctx.beginPath(); ctx.roundRect(x + w * 0.32, y + h * 0.37, w * 0.36, h * 0.31, s * 0.25); ctx.stroke();
  }
  // Room name stencilled by the front wall, kept clear of front doorways (whose walls would cut it).
  const size = s * 0.5;
  const half = t.sign.length * size * 0.3;
  const front = doors.filter((d) => d.side === 'S').map((d) => (Math.min(...d.cells.map(([cx]) => cx)) + 1) * s);
  const spots = [x + w / 2, x + band + half + s * 0.3, x + w - band - half - s * 0.3];
  const sx = spots.find((c) => front.every((dx) => Math.abs(dx - c) > half + s * 1.6)) ?? spots[1]!;
  stencil(ctx, t.sign, sx, y + h - band - s * 0.5, size, '#1d1a22');
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
