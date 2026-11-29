// Walls in 3/4: every wall cell has a steel cap lifted by its height, and a face below it where the
// cell to the south is open. Back and side walls are tall; front walls (with a room or corridor
// to their north) are cut away low so the interior stays visible.

import type { LogicalMap } from '../../core/types';
import { CELL, CORRIDOR, DOOR, FLOOR, OBSTACLE, WALL, type Door, type WorldGeometry } from '../../gen/geometry';
import { CORRIDOR_THEME, HULL, LOW_WALL_H, WALL_H, hash2, mix, themeFor, type RoomTheme } from './palette';

type Ctx = CanvasRenderingContext2D;

export interface WallRun {
  readonly row: number;
  readonly x0: number;
  readonly x1: number; // exclusive
  /** Height in world units (how far the cap is lifted). */
  readonly h: number;
  /** Visible face height in world units below the cap (0 = no face). */
  readonly faceH: number;
  readonly face: 'interior' | 'exterior' | null;
  readonly theme: RoomTheme;
  /** Room type behind an interior face ('corridor' for corridors). */
  readonly place: string;
  /** Per cell: true when the cell to the north is not a wall (the cap's back edge is visible). */
  readonly northEdge: readonly boolean[];
  readonly westEdge: boolean;
  readonly eastEdge: boolean;
}

export interface WallDecor {
  readonly kind: 'monitor' | 'fan' | 'lamp' | 'beacon';
  /** Pixel rectangle in map space (same space as the floor layer). */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly seed: number;
}

const roomish = (k: number) => k === FLOOR || k === OBSTACLE;
const open = (k: number) => roomish(k) || k === CORRIDOR || k === DOOR;

/** Height of every wall cell: tall at the back and sides, low where a room or corridor lies to the north. */
export function wallHeights(g: WorldGeometry): Int8Array {
  const { width, height, cells } = g;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : cells[y * width + x]!);
  const hs = new Int8Array(width * height);
  const lowFront = (x: number, y: number) => at(x, y) === WALL && !open(at(x, y + 1)) && open(at(x, y - 1));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (at(x, y) !== WALL) continue;
    const south = at(x, y + 1), north = at(x, y - 1);
    let h = WALL_H;
    if (!open(south) && (open(north) || lowFront(x - 1, y) || lowFront(x + 1, y))) h = LOW_WALL_H; // front walls and their corners
    hs[y * width + x] = h;
  }
  return hs;
}

type RunAcc = { x0: number; h: number; faceH: number; face: WallRun['face']; theme: RoomTheme; place: string; north: boolean[] };

export function wallRuns(g: WorldGeometry, map: LogicalMap): WallRun[] {
  const { width, height, cells, roomOf } = g;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : cells[y * width + x]!);
  const hs = wallHeights(g);
  const hAt = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : hs[y * width + x]!);
  const runs: WallRun[] = [];
  for (let y = 0; y < height; y++) {
    let cur: RunAcc | null = null;
    const flush = (x: number) => {
      const c = cur as RunAcc | null;
      if (c) runs.push({
        row: y, x0: c.x0, x1: x, h: c.h, faceH: c.faceH, face: c.face, theme: c.theme, place: c.place, northEdge: c.north,
        westEdge: at(c.x0 - 1, y) !== WALL || hAt(c.x0 - 1, y) !== c.h, eastEdge: at(x, y) !== WALL || hAt(x, y) !== c.h,
      });
      cur = null;
    };
    for (let x = 0; x < width; x++) {
      if (at(x, y) !== WALL) { flush(x); continue; }
      const h = hAt(x, y);
      const south = at(x, y + 1);
      // Face: down to the floor if the south is open; down to a lower wall's cap if one is in front.
      let faceH = 0;
      let face: WallRun['face'] = null;
      if (open(south)) { faceH = h; face = 'interior'; }
      else if (south !== WALL) { faceH = h; face = 'exterior'; }
      else if (hAt(x, y + 1) < h) { faceH = h - hAt(x, y + 1); face = 'exterior'; }
      let place = 'void', theme = CORRIDOR_THEME;
      if (face === 'interior') {
        if (roomish(south)) { place = map.rooms[roomOf[(y + 1) * width + x]!]!.type; theme = themeFor(place); }
        else place = 'corridor';
      }
      const c = cur as RunAcc | null;
      if (!c || c.h !== h || c.faceH !== faceH || c.face !== face || c.place !== place) {
        flush(x);
        cur = { x0: x, h, faceH, face, theme, place, north: [] };
      }
      (cur as RunAcc | null)!.north.push(at(x, y - 1) !== WALL || hAt(x, y - 1) !== h);
    }
    flush(width);
  }
  return runs;
}

/** Sprite-space size of a run: width x (cap + face). Origin = (x0 * s, row * s - h * k). */
export function runSize(r: WallRun, s: number) {
  const k = s / CELL;
  return { w: (r.x1 - r.x0) * s, h: s + r.faceH * k, top: r.row * s - r.h * k };
}

/** Paints a run with its top-left at (0, 0). Returns animated decorations in sprite space. */
export function paintRun(ctx: Ctx, r: WallRun, s: number): WallDecor[] {
  const k = s / CELL;
  const W = (r.x1 - r.x0) * s;
  const H = r.faceH * k;
  const decor: WallDecor[] = [];

  // Cap: steel top. Bevel highlight only on edges that are really exposed, so long wall bands
  // read as one continuous surface instead of stacked slabs.
  const cap = ctx.createLinearGradient(0, 0, W, s);
  cap.addColorStop(0, mix(HULL.top, '#ffffff', 0.08));
  cap.addColorStop(1, HULL.top);
  ctx.fillStyle = cap;
  ctx.fillRect(0, 0, W, s);
  const edge = Math.max(1, s * 0.06);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  r.northEdge.forEach((on, i) => { if (on) ctx.fillRect(i * s, 0, s, edge); });
  if (r.westEdge) ctx.fillRect(0, 0, edge, s);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  if (r.eastEdge) ctx.fillRect(W - edge, 0, edge, s);
  if (r.faceH) ctx.fillRect(0, s - edge, W, edge);
  // Warm trim along the cap edge that overlooks a room or corridor.
  if (r.face === 'interior') {
    ctx.fillStyle = HULL.trim;
    ctx.fillRect(0, s - edge * 2.2, W, Math.max(1, edge * 0.7));
  }
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let x = r.x0; x < r.x1; x++) {
    if ((x * 7 + r.row * 3) % 5) continue;
    ctx.beginPath();
    ctx.arc((x - r.x0 + 0.5) * s, s * 0.5, Math.max(0.8, s * 0.03), 0, Math.PI * 2);
    ctx.fill();
  }
  if (!r.face) return decor;

  const fy = s; // face top
  if (r.face === 'exterior') {
    const g = ctx.createLinearGradient(0, fy, 0, fy + H);
    g.addColorStop(0, HULL.exterior);
    g.addColorStop(1, HULL.exteriorShade);
    ctx.fillStyle = g;
    ctx.fillRect(0, fy, W, H);
    ctx.strokeStyle = 'rgba(30,30,36,0.35)';
    ctx.lineWidth = 1;
    for (let x = r.x0; x <= r.x1; x += 2) { ctx.beginPath(); ctx.moveTo((x - r.x0) * s + 0.5, fy); ctx.lineTo((x - r.x0) * s + 0.5, fy + H); ctx.stroke(); }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, fy, W, Math.max(1, s * 0.06));
    return decor;
  }

  // Interior face: ivory panels, seams, accent stripe, baseboard, shadow under the cap.
  const g = ctx.createLinearGradient(0, fy, 0, fy + H);
  g.addColorStop(0, HULL.panel);
  g.addColorStop(1, HULL.panelShade);
  ctx.fillStyle = g;
  ctx.fillRect(0, fy, W, H);
  if (r.faceH < WALL_H) {
    // Low front wall: just a lip with an accent edge.
    ctx.fillStyle = r.theme.accent;
    ctx.fillRect(0, fy + H * 0.15, W, Math.max(1, H * 0.22));
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, fy, W, Math.max(1, H * 0.12));
    return decor;
  }
  ctx.strokeStyle = HULL.seam;
  ctx.lineWidth = 1;
  for (let x = r.x0; x <= r.x1; x++) {
    if (x % 2) continue;
    ctx.beginPath(); ctx.moveTo((x - r.x0) * s + 0.5, fy); ctx.lineTo((x - r.x0) * s + 0.5, fy + H); ctx.stroke();
  }
  ctx.fillStyle = r.theme.accent;
  ctx.fillRect(0, fy + H * 0.62, W, Math.max(2, H * 0.07));
  ctx.fillStyle = HULL.baseboard;
  ctx.fillRect(0, fy + H * 0.88, W, H * 0.12);
  const sh = ctx.createLinearGradient(0, fy, 0, fy + H * 0.22);
  sh.addColorStop(0, 'rgba(20,16,30,0.35)');
  sh.addColorStop(1, 'rgba(20,16,30,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(0, fy, W, H * 0.22);

  // Decorations, chosen per cell from a deterministic hash so maps stay stable.
  if (r.place === 'corridor') {
    // Pipe bundle across the top of the whole run.
    for (const [i, col] of [[0, '#a3814f'], [1, '#6f8d9c']] as const) {
      const py = fy + H * (0.12 + i * 0.12);
      const pg = ctx.createLinearGradient(0, py, 0, py + H * 0.09);
      pg.addColorStop(0, mix(col, '#ffffff', 0.35));
      pg.addColorStop(1, mix(col, '#1a1520', 0.3));
      ctx.fillStyle = pg;
      ctx.fillRect(0, py, W, H * 0.09);
    }
    for (let x = r.x0; x < r.x1; x++) {
      const px = (x - r.x0) * s;
      const hv = hash2(x, r.row, 11);
      if (x % 5 === 2 && x + 1 < r.x1) {
        grille(ctx, px + s * 0.15, fy + H * 0.36, s * 1.7, H * 0.32);
        decor.push({ kind: 'fan', x: px + s * 0.15, y: fy + H * 0.36, w: s * 1.7, h: H * 0.32, seed: x });
      } else if (x % 5 === 0 && hv > 0.3) {
        lamp(ctx, px + s * 0.3, fy + H * 0.36, s * 0.4, H * 0.14);
      }
    }
    return decor;
  }
  for (let x = r.x0; x < r.x1; x++) {
    const px = (x - r.x0) * s;
    const hv = hash2(x, r.row, 5);
    const roomW = r.x1 - r.x0;
    if (roomW < 2) continue;
    if (x === r.x0 + 1 || x === r.x1 - 2) {
      lamp(ctx, px + s * 0.3, fy + H * 0.08, s * 0.4, H * 0.12);
    } else if (hv < 0.22 && x + 1 < r.x1 - 1) {
      // Wall monitor (animated).
      wallScreen(ctx, px + s * 0.1, fy + H * 0.18, s * 1.6, H * 0.38);
      decor.push({ kind: 'monitor', x: px + s * 0.18, y: fy + H * 0.22, w: s * 1.44, h: H * 0.3, seed: x * 31 + r.row });
      x++;
    } else if (hv < 0.36 && r.place === 'medbay') {
      // Wall-mounted first-aid cabinet.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px + s * 0.2, fy + H * 0.2, s * 0.6, H * 0.34);
      ctx.strokeStyle = 'rgba(30,24,34,0.4)'; ctx.strokeRect(px + s * 0.2 + 0.5, fy + H * 0.2 + 0.5, s * 0.6 - 1, H * 0.34 - 1);
      const c = s * 0.1, cx = px + s * 0.5, cy = fy + H * 0.37;
      ctx.fillStyle = '#d64545';
      ctx.fillRect(cx - c * 0.35, cy - c, c * 0.7, c * 2); ctx.fillRect(cx - c, cy - c * 0.35, c * 2, c * 0.7);
    } else if (hv < 0.46) {
      // Fire extinguisher.
      ctx.fillStyle = '#c0392b';
      ctx.beginPath(); ctx.roundRect(px + s * 0.4, fy + H * 0.48, s * 0.2, H * 0.32, s * 0.06); ctx.fill();
      ctx.fillStyle = '#2b2a2e'; ctx.fillRect(px + s * 0.44, fy + H * 0.44, s * 0.12, H * 0.05);
    } else if (hv < 0.56) {
      // Handrail.
      ctx.fillStyle = '#c7ccd2';
      ctx.fillRect(px, fy + H * 0.52, s, Math.max(1, H * 0.04));
    }
  }
  return decor;
}

function grille(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = '#4a4f57';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, h * 0.15); ctx.fill();
  ctx.fillStyle = '#2a2d33';
  ctx.fillRect(x + w * 0.06, y + h * 0.12, w * 0.88, h * 0.76);
}

function lamp(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = '#fff2d2';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, h * 0.4); ctx.fill();
  const glow = ctx.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, w * 1.6);
  glow.addColorStop(0, 'rgba(255,236,190,0.35)');
  glow.addColorStop(1, 'rgba(255,236,190,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - w * 1.6, y - w * 1.6, w * 4.2, w * 4.2);
}

function wallScreen(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = '#3a3f46';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, h * 0.1); ctx.fill();
  ctx.fillStyle = '#18262a';
  ctx.fillRect(x + w * 0.05, y + h * 0.1, w * 0.9, h * 0.8);
}

/** Animated wall decorations (drawn right after their run each frame). */
export function drawDecor(ctx: Ctx, d: WallDecor, accent: string, time: number, s: number): void {
  if (d.kind === 'monitor') {
    ctx.save();
    ctx.beginPath(); ctx.rect(d.x, d.y, d.w, d.h); ctx.clip();
    ctx.fillStyle = '#10272a';
    ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.strokeStyle = mix(accent, '#d6fff6', 0.45);
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.beginPath();
    for (let i = 0; i <= 28; i++) {
      const u = i / 28;
      const v = Math.sin(u * 9 + time * 2 + d.seed) * 0.18 + Math.sin(u * 23 - time * 3) * 0.06;
      const yy = d.y + d.h * (0.55 + v);
      if (i === 0) ctx.moveTo(d.x + u * d.w, yy); else ctx.lineTo(d.x + u * d.w, yy);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(214,255,246,0.55)';
    for (let i = 0; i < 4; i++) {
      const hgt = d.h * (0.1 + 0.18 * ((Math.sin(time * 1.7 + i * 1.3 + d.seed) + 1) / 2));
      ctx.fillRect(d.x + d.w * (0.66 + i * 0.07), d.y + d.h * 0.92 - hgt, d.w * 0.045, hgt);
    }
    ctx.restore();
  } else if (d.kind === 'fan') {
    const n = 3;
    for (let i = 0; i < n; i++) {
      const cx = d.x + (d.w * (i + 0.5)) / n, cy = d.y + d.h / 2, r = Math.min(d.w / n, d.h) * 0.38;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * 4 + i);
      ctx.fillStyle = '#6a717a';
      for (let b = 0; b < 4; b++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath(); ctx.ellipse(r * 0.45, 0, r * 0.5, r * 0.2, 0.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }
}

// ---------- Doors ----------

export interface DoorGeom {
  readonly door: Door;
  /** Map-space px: x of the opening, the row of its lower cell, and orientation. */
  readonly vertical: boolean;
  readonly x0: number;
  readonly y0: number;
  /** Sort base (px). */
  readonly base: number;
  readonly fullHeight: boolean;
}

export function doorGeom(d: Door, g: WorldGeometry, s: number): DoorGeom {
  const xs = d.cells.map(([x]) => x), ys = d.cells.map(([, y]) => y);
  const vertical = d.side === 'E' || d.side === 'W';
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  // Door in a room's north wall: the wall is a tall back wall. South wall: a low front wall.
  const fullHeight = d.side !== 'S';
  void g;
  return { door: d, vertical, x0: x0 * s, y0: y0 * s, base: (Math.max(...ys) + 1) * s, fullHeight };
}

/** Draws a door with `openness` 0 (closed) .. 1 (open). */
export function drawDoor(ctx: Ctx, dg: DoorGeom, openness: number, locked: boolean, s: number, time: number): void {
  const k = s / CELL;
  const light = locked ? '#ff5a4a' : openness > 0.5 ? '#6ee68f' : '#ffc24a';
  if (dg.vertical) {
    // Gap in a side wall, seen from above: two slabs slide into the wall ends.
    const H = WALL_H * k;
    const x = dg.x0, top = dg.y0 - H, len = 2 * s;
    const slab = (len / 2) * (1 - openness);
    for (const [y, hgt] of [[top, slab], [top + len - slab, slab]] as const) {
      if (hgt <= 0.5) continue;
      ctx.fillStyle = mix(HULL.top, '#9aa3ad', 0.35);
      ctx.fillRect(x + s * 0.18, y, s * 0.64, hgt);
      ctx.fillStyle = '#e3a72f';
      ctx.fillRect(x + s * 0.18, y + (y === top ? hgt - 2 : 0), s * 0.64, 2);
    }
    ctx.fillStyle = light;
    ctx.fillRect(x + s * 0.4, top - s * 0.08, s * 0.2, s * 0.08);
    return;
  }
  const H = (dg.fullHeight ? WALL_H : LOW_WALL_H) * k;
  const x = dg.x0, w = 2 * s, rowTop = dg.y0;
  // Lintel cap over the opening (tall walls only), matching the wall cap.
  if (dg.fullHeight) {
    const cap = ctx.createLinearGradient(0, rowTop - H, 0, rowTop - H + s);
    cap.addColorStop(0, HULL.topLight);
    cap.addColorStop(0.18, HULL.top);
    cap.addColorStop(1, mix(HULL.top, '#1c1f24', 0.25));
    ctx.fillStyle = cap;
    ctx.fillRect(x, rowTop - H, w, s);
    ctx.fillStyle = HULL.panelShade;
    ctx.fillRect(x, rowTop + s - H, w, H * 0.16);
    ctx.fillStyle = light;
    ctx.fillRect(x + w * 0.4, rowTop + s - H + H * 0.04, w * 0.2, H * 0.07);
  }
  // Sliding leaves inside the opening.
  const oy = rowTop + s - H + (dg.fullHeight ? H * 0.16 : 0);
  const oh = H - (dg.fullHeight ? H * 0.16 : 0);
  const leaf = (w / 2) * (1 - openness);
  ctx.save();
  ctx.beginPath(); ctx.rect(x, oy, w, oh); ctx.clip();
  for (const lx of [x, x + w - leaf]) {
    if (leaf <= 0.5) continue;
    const g = ctx.createLinearGradient(0, oy, 0, oy + oh);
    g.addColorStop(0, '#b9c2cb');
    g.addColorStop(1, '#8c96a1');
    ctx.fillStyle = g;
    ctx.fillRect(lx, oy, leaf, oh);
    ctx.fillStyle = 'rgba(20,24,30,0.35)';
    ctx.fillRect(lx === x ? lx + leaf - 2 : lx, oy, 2, oh);
    if (dg.fullHeight && leaf > s * 0.35) {
      ctx.fillStyle = '#5d7d93';
      ctx.fillRect(lx + leaf * 0.25, oy + oh * 0.18, leaf * 0.5, oh * 0.22);
    }
    ctx.fillStyle = '#e3a72f';
    ctx.fillRect(lx, oy + oh * 0.78, leaf, Math.max(1, oh * 0.08));
  }
  ctx.restore();
  // Frame posts.
  ctx.fillStyle = '#4c525a';
  ctx.fillRect(x - 2, oy - (dg.fullHeight ? H * 0.16 : 0), 3, H);
  ctx.fillRect(x + w - 1, oy - (dg.fullHeight ? H * 0.16 : 0), 3, H);
  void time;
}
