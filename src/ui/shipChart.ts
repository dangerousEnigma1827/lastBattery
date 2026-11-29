// The ship's schematic, drawn from the real geometry as a plan on one of the ship's terminal
// screens: hull outline, walls, corridors, doorways, furniture silhouettes and room names. The
// base is cached per map and size; screens draw their own live overlays (markers, routes) on top.

import type { GeneratedMap } from '../gen/generate';
import { CELL, VOID, WALL, type Point } from '../gen/geometry';
import { DISPLAY_FONT, mix, themeFor, type Suit } from '../render/art/palette';
import { roomLabel } from '../game/hud';

type Ctx = CanvasRenderingContext2D;

/** Terminal palette: the same dark teal screens and mint traces as the monitors on the walls. */
export const CHART = {
  screen: '#0f1e20',
  screenHi: '#142a2a',
  grid: 'rgba(140, 220, 200, 0.05)',
  gridMajor: 'rgba(140, 220, 200, 0.1)',
  hull: '#1b3131',
  hullLine: '#6fb3a2',
  wall: '#2f4a47',
  wallLine: '#9fd8c6',
  corridor: '#22393a',
  label: '#eaf6f0',
  muted: '#8fb5ab',
  amber: '#e3a72f',
  orange: '#e2701d',
  red: '#d64545',
  mint: '#7ff0c8',
} as const;

/** Maps world units to chart pixels. */
export interface ChartFrame {
  /** Pixels per cell. */
  readonly s: number;
  readonly ox: number;
  readonly oy: number;
  readonly w: number;
  readonly h: number;
}

export const toChart = (f: ChartFrame, p: Point) => ({ x: f.ox + (p.x / CELL) * f.s, y: f.oy + (p.y / CELL) * f.s });

/** Fits the ship's occupied cells into a w x h box with padding. */
export function fitChart(m: GeneratedMap, w: number, h: number, pad = 18): ChartFrame {
  const g = m.geometry;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < g.cells.length; i++) {
    if (g.cells[i] === VOID) continue;
    const x = i % g.width, y = Math.floor(i / g.width);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
  }
  const s = Math.max(2, Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0)));
  return { s, ox: (w - (x1 - x0) * s) / 2 - x0 * s, oy: (h - (y1 - y0) * s) / 2 - y0 * s, w, h };
}

/** Room fill on the terminal: the room's floor material blended with its accent, dimmed into the screen. */
export const roomTint = (type: string) => { const t = themeFor(type); return mix(mix(t.floor, t.accent, 0.45), CHART.screen, 0.52); };

/** Draws the static plan (cache the result: it only depends on the map and the frame). */
export function drawChartBase(ctx: Ctx, m: GeneratedMap, f: ChartFrame): void {
  const g = m.geometry, { s } = f;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= g.width || y >= g.height ? VOID : g.cells[y * g.width + x]!);
  const X = (cx: number) => f.ox + cx * s, Y = (cy: number) => f.oy + cy * s;

  // Screen and its grid (1 m minor, 4 m major).
  const bg = ctx.createLinearGradient(0, 0, 0, f.h);
  bg.addColorStop(0, CHART.screenHi); bg.addColorStop(1, CHART.screen);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, f.w, f.h);
  if (s >= 5) {
    ctx.lineWidth = 1;
    for (let cx = Math.floor(-f.ox / s); X(cx) < f.w; cx++) { ctx.strokeStyle = cx % 4 ? CHART.grid : CHART.gridMajor; ctx.beginPath(); ctx.moveTo(Math.round(X(cx)) + 0.5, 0); ctx.lineTo(Math.round(X(cx)) + 0.5, f.h); ctx.stroke(); }
    for (let cy = Math.floor(-f.oy / s); Y(cy) < f.h; cy++) { ctx.strokeStyle = cy % 4 ? CHART.grid : CHART.gridMajor; ctx.beginPath(); ctx.moveTo(0, Math.round(Y(cy)) + 0.5); ctx.lineTo(f.w, Math.round(Y(cy)) + 0.5); ctx.stroke(); }
  }

  // Hull: everything that isn't space, then its outline (where a cell meets space).
  ctx.fillStyle = CHART.hull;
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) if (at(x, y) !== VOID) ctx.fillRect(X(x), Y(y), s + 0.5, s + 0.5);
  // Floors: rooms in their own tint, corridors in the deck colour.
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
    const k = at(x, y);
    if (k === VOID || k === WALL) continue;
    const r = g.roomOf[y * g.width + x]!;
    ctx.fillStyle = r >= 0 ? roomTint(m.logical.rooms[r]!.type) : CHART.corridor;
    ctx.fillRect(X(x), Y(y), s + 0.5, s + 0.5);
  }
  // Walls.
  ctx.fillStyle = CHART.wall;
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) if (at(x, y) === WALL) ctx.fillRect(X(x), Y(y), s + 0.5, s + 0.5);
  // Wall faces (the line where a wall meets a floor) and the hull plating line (where hull meets space).
  const edges = (test: (a: number, b: number) => boolean, color: string, width: number) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'square';
    ctx.beginPath();
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
      const k = at(x, y);
      if (test(k, at(x + 1, y))) { ctx.moveTo(X(x + 1), Y(y)); ctx.lineTo(X(x + 1), Y(y + 1)); }
      if (test(at(x + 1, y), k)) { ctx.moveTo(X(x + 1), Y(y)); ctx.lineTo(X(x + 1), Y(y + 1)); }
      if (test(k, at(x, y + 1))) { ctx.moveTo(X(x), Y(y + 1)); ctx.lineTo(X(x + 1), Y(y + 1)); }
      if (test(at(x, y + 1), k)) { ctx.moveTo(X(x), Y(y + 1)); ctx.lineTo(X(x + 1), Y(y + 1)); }
    }
    ctx.stroke();
  };
  edges((a, b) => a === WALL && b !== VOID && b !== WALL, CHART.wallLine, Math.max(1, s * 0.12));
  edges((a, b) => a !== VOID && b === VOID, CHART.hullLine, Math.max(1.5, s * 0.16));

  // Furniture silhouettes, so each room reads as itself (beds, consoles, the engine core...).
  for (const p of g.props) {
    const x = X(p.rect.x) + s * 0.12, y = Y(p.rect.y) + s * 0.12, w = p.rect.w * s - s * 0.24, h = p.rect.h * s - s * 0.24;
    ctx.fillStyle = 'rgba(234,246,240,0.13)';
    ctx.strokeStyle = 'rgba(234,246,240,0.34)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.2); ctx.fill(); ctx.stroke();
  }

  // Doorways: amber brackets either side of each opening.
  ctx.strokeStyle = CHART.amber; ctx.lineWidth = Math.max(1.5, s * 0.16); ctx.lineCap = 'round';
  for (const d of g.doors) {
    const xs = d.cells.map(([x]) => x), ys = d.cells.map(([, y]) => y);
    const cx0 = Math.min(...xs), cy0 = Math.min(...ys), cx1 = Math.max(...xs) + 1, cy1 = Math.max(...ys) + 1;
    ctx.beginPath();
    if (d.side === 'N' || d.side === 'S') { ctx.moveTo(X(cx0), Y(cy0) + s * 0.2); ctx.lineTo(X(cx0), Y(cy1) - s * 0.2); ctx.moveTo(X(cx1), Y(cy0) + s * 0.2); ctx.lineTo(X(cx1), Y(cy1) - s * 0.2); }
    else { ctx.moveTo(X(cx0) + s * 0.2, Y(cy0)); ctx.lineTo(X(cx1) - s * 0.2, Y(cy0)); ctx.moveTo(X(cx0) + s * 0.2, Y(cy1)); ctx.lineTo(X(cx1) - s * 0.2, Y(cy1)); }
    ctx.stroke();
  }

  // The escape pod: an orange frame and its launch hatch marker.
  const pod = g.rooms[m.logical.pod]!;
  ctx.strokeStyle = CHART.orange; ctx.lineWidth = Math.max(2, s * 0.22);
  ctx.setLineDash([s * 0.6, s * 0.35]);
  ctx.strokeRect(X(pod.x) + s * 0.25, Y(pod.y) + s * 0.25, pod.w * s - s * 0.5, pod.h * s - s * 0.5);
  ctx.setLineDash([]);

}

/** Room names, drawn above markers so they always stay readable: the full name when it fits at a
 *  readable size, else the room's stencil name. */
export function drawRoomLabels(ctx: Ctx, m: GeneratedMap, f: ChartFrame): void {
  const g = m.geometry, { s } = f;
  const X = (cx: number) => f.ox + cx * s, Y = (cy: number) => f.oy + cy * s;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const MIN = 11;
  g.rooms.forEach((r, id) => {
    const type = m.logical.rooms[id]!.type;
    const maxW = r.w * s - s * 0.5;
    let name = roomLabel(type);
    let size = Math.max(MIN, Math.min(s * 1.05, 20));
    ctx.font = `${size}px ${DISPLAY_FONT}`;
    while (size > MIN && ctx.measureText(name).width > maxW) { size -= 0.5; ctx.font = `${size}px ${DISPLAY_FONT}`; }
    if (ctx.measureText(name).width > maxW) {
      name = themeFor(type).sign || name;
      size = Math.max(MIN, Math.min(s * 1.05, 20));
      ctx.font = `${size}px ${DISPLAY_FONT}`;
      while (size > MIN && ctx.measureText(name).width > maxW) { size -= 0.5; ctx.font = `${size}px ${DISPLAY_FONT}`; }
    }
    const cx = X(r.x + r.w / 2), cy = Y(r.y) + Math.max(size * 1.1, s * 1.2);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,20,22,0.85)'; ctx.lineJoin = 'round';
    ctx.strokeText(name, cx, cy);
    ctx.fillStyle = id === m.logical.pod ? '#ffb27a' : CHART.label;
    ctx.fillText(name, cx, cy);
  });
}

/** A crew helmet badge (same design as the HUD's), centred at x, y. */
export function drawHelmet(ctx: Ctx, x: number, y: number, r: number, suit: Suit, ring?: string): void {
  if (ring) { ctx.fillStyle = ring; ctx.beginPath(); ctx.arc(x, y, r * 1.28, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = suit.shade;
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.95, r * 0.95, r * 0.5, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = suit.body; ctx.strokeStyle = '#2b2830'; ctx.lineWidth = Math.max(1, r * 0.16);
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = suit.visorDark;
  ctx.beginPath(); ctx.roundRect(x - r * 0.68, y - r * 0.32, r * 1.36, r * 0.68, r * 0.34); ctx.fill();
  ctx.fillStyle = suit.visorLight;
  ctx.beginPath(); ctx.roundRect(x - r * 0.52, y - r * 0.22, r * 0.56, r * 0.2, r * 0.1); ctx.fill();
}

/** A small rounded number chip (room entries). */
export function drawChip(ctx: Ctx, x: number, y: number, text: string, bg: string, fg: string, size: number): void {
  ctx.font = `${size}px ${DISPLAY_FONT}`;
  const w = Math.max(size * 1.25, ctx.measureText(text).width + size * 0.7), h = size * 1.3;
  ctx.fillStyle = 'rgba(8,16,18,0.6)';
  ctx.beginPath(); ctx.roundRect(x - w / 2 + 1, y - h / 2 + 2, w, h, h / 2); ctx.fill();
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); ctx.fill();
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + size * 0.06);
}

/** Room under a chart pixel, or the nearest room within `slack` px. */
export function roomAtChart(m: GeneratedMap, f: ChartFrame, px: number, py: number, slack = 0): number | null {
  const g = m.geometry;
  let best: number | null = null, bestD = Infinity;
  g.rooms.forEach((r, id) => {
    const x0 = f.ox + r.x * f.s, y0 = f.oy + r.y * f.s, x1 = x0 + r.w * f.s, y1 = y0 + r.h * f.s;
    const dx = Math.max(x0 - px, 0, px - x1), dy = Math.max(y0 - py, 0, py - y1);
    const d = Math.hypot(dx, dy);
    if (d <= slack && d < bestD) { best = id; bestD = d; }
  });
  return best;
}

/** The room whose centre lies most directly in `dir` from room `from` (keyboard navigation). */
export function roomInDirection(m: GeneratedMap, from: number, dir: 'up' | 'down' | 'left' | 'right'): number {
  const rs = m.geometry.rooms;
  const c = (id: number) => ({ x: rs[id]!.x + rs[id]!.w / 2, y: rs[id]!.y + rs[id]!.h / 2 });
  const o = c(from);
  const [ux, uy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
  let best = from, bestScore = Infinity;
  rs.forEach((_, id) => {
    if (id === from) return;
    const p = c(id), dx = p.x - o.x, dy = p.y - o.y;
    const along = dx * ux! + dy * uy!;
    if (along <= 0.5) return;
    const across = Math.abs(dx * uy! - dy * ux!);
    const score = along + across * 2.2; // prefer rooms straight ahead
    if (score < bestScore) { bestScore = score; best = id; }
  });
  return best;
}
