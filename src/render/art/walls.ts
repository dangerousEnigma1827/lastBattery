// Walls in 3/4 (1 cell = 1 m; docs/world-scale.md). Every wall cell has a steel cap lifted by its height
// and, where the cell to the south is open, a face below it. Back and side walls are tall (2.4 m);
// front walls with a room or corridor to their north are cut away low so the interior stays visible.
//
// Interior faces are designed surfaces: cornice, cove light, panels, mid-rail, wainscot, baseboard,
// room-aligned pilasters, and fixtures placed by what stands in front (bed -> vitals monitor, ...).

import type { LogicalMap } from '../../core/types';
import { CELL, CORRIDOR, DOOR, FLOOR, OBSTACLE, WALL, type Door, type WorldGeometry } from '../../gen/geometry';
import { CORRIDOR_THEME, HULL, LOW_WALL_H, WALL_H, hash2, mix, themeFor, type RoomTheme } from './palette';

type Ctx = CanvasRenderingContext2D;

export type FixtureKind = 'vitals' | 'equipment' | 'display' | 'sconce' | 'placard' | 'conduit' | 'hatch' | 'vent';

export interface Fixture {
  readonly kind: FixtureKind;
  /** Width in cells, drawn from this cell eastwards. */
  readonly span: number;
}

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
  /** x of the room's west edge (rhythm origin for pilasters); absolute 0 for corridors. */
  readonly originX: number;
  /** Fixture starting at each cell of the run (null = none). */
  readonly fixtures: readonly (Fixture | null)[];
}

export interface WallDecor {
  readonly kind: 'monitor' | 'fan' | 'blink';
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

/** Fixtures on back walls, chosen by what stands in front of them (composition, not random decor). */
export function fixturePlan(g: WorldGeometry, map: LogicalMap): Map<number, Fixture> {
  const plan = new Map<number, Fixture>();
  const W = g.width;
  const set = (x: number, y: number, f: Fixture) => { if (!plan.has(y * W + x)) plan.set(y * W + x, f); };
  const kindFor = (prop: string): FixtureKind | null => {
    switch (prop) {
      case 'medBed': case 'cryoPod': return 'vitals';
      case 'scanner': case 'chartTable': case 'workbench': case 'generator': case 'reactorCore': case 'fumeHood': return 'equipment';
      case 'terminal': case 'desk': case 'monitor': case 'console': case 'controlPanel': case 'consoleBank': case 'commsConsole': return 'display';
      case 'nightstand': case 'plant': case 'table': case 'bunk': return 'sconce';
      case 'seatRow': return 'placard';
      case 'cabinet': case 'locker': case 'shelf': case 'serverRack': case 'antennaRack': case 'toolRack': case 'container': case 'crateStack': return null;
      default: return 'conduit';
    }
  };
  for (const p of g.props) {
    const room = g.rooms[p.room]!;
    if (p.rect.y !== room.y) continue; // only props backed against the north wall
    const kind = kindFor(p.kind);
    if (!kind) continue;
    const span = kind === 'equipment' || kind === 'display' ? Math.min(p.rect.w, 3) : 1;
    const x0 = p.rect.x + Math.floor((p.rect.w - span) / 2);
    set(x0, room.y - 1, { kind, span });
    for (let i = 1; i < span; i++) plan.set((room.y - 1) * W + x0 + i, { kind: 'sconce', span: 0 }); // covered
  }
  // Escape pod: a large airlock hatch in the middle of the back wall (the room's landmark).
  g.rooms.forEach((r, id) => {
    if (map.rooms[id]!.type !== 'escapePod') return;
    const cx = r.x + Math.floor((r.w - 2) / 2);
    const row = r.y - 1;
    if (g.cells[row * W + cx] !== WALL || g.cells[row * W + cx + 1] !== WALL) return;
    plan.set(row * W + cx, { kind: 'hatch', span: 2 });
    plan.set(row * W + cx + 1, { kind: 'sconce', span: 0 });
  });
  return plan;
}

type RunAcc = { x0: number; h: number; faceH: number; face: WallRun['face']; theme: RoomTheme; place: string; originX: number; north: boolean[]; fixtures: (Fixture | null)[] };

export function wallRuns(g: WorldGeometry, map: LogicalMap): WallRun[] {
  const { width, height, cells, roomOf } = g;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : cells[y * width + x]!);
  const hs = wallHeights(g);
  const hAt = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : hs[y * width + x]!);
  const plan = fixturePlan(g, map);
  const runs: WallRun[] = [];
  for (let y = 0; y < height; y++) {
    let cur: RunAcc | null = null;
    const flush = (x: number) => {
      const c = cur as RunAcc | null;
      if (c) runs.push({
        row: y, x0: c.x0, x1: x, h: c.h, faceH: c.faceH, face: c.face, theme: c.theme, place: c.place, northEdge: c.north,
        westEdge: at(c.x0 - 1, y) !== WALL || hAt(c.x0 - 1, y) !== c.h, eastEdge: at(x, y) !== WALL || hAt(x, y) !== c.h,
        originX: c.originX, fixtures: c.fixtures,
      });
      cur = null;
    };
    for (let x = 0; x < width; x++) {
      if (at(x, y) !== WALL) { flush(x); continue; }
      const h = hAt(x, y);
      const south = at(x, y + 1);
      let faceH = 0;
      let face: WallRun['face'] = null;
      if (open(south)) { faceH = h; face = 'interior'; }
      else if (south !== WALL) { faceH = h; face = 'exterior'; }
      else if (hAt(x, y + 1) < h) { faceH = h - hAt(x, y + 1); face = 'exterior'; }
      let place = 'void', theme = CORRIDOR_THEME, originX = 0;
      if (face === 'interior') {
        if (roomish(south)) {
          const id = roomOf[(y + 1) * width + x]!;
          place = map.rooms[id]!.type; theme = themeFor(place); originX = g.rooms[id]!.x;
        } else place = 'corridor';
      }
      const c = cur as RunAcc | null;
      if (!c || c.h !== h || c.faceH !== faceH || c.face !== face || c.place !== place || c.originX !== originX) {
        flush(x);
        cur = { x0: x, h, faceH, face, theme, place, originX, north: [], fixtures: [] };
      }
      const acc = cur as RunAcc | null;
      acc!.north.push(at(x, y - 1) !== WALL || hAt(x, y - 1) !== h);
      acc!.fixtures.push(face === 'interior' ? plan.get(y * width + x) ?? null : null);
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

/** Wainscot material per place. */
function wainscot(place: string, t: RoomTheme): string {
  switch (place) {
    case 'medbay': return '#cfe2dd';
    case 'escapePod': return '#f1f2f4';
    case 'corridor': return '#9ca2aa';
    case 'engine': case 'reactor': return '#7f858d';
    case 'crewQuarters': return '#b58a62';
    case 'control': return '#6f5546';
    default: return mix(HULL.panelShade, t.accent, 0.18);
  }
}

/** Paints a run with its top-left at (0, 0). Returns animated decorations in sprite space. */
export function paintRun(ctx: Ctx, r: WallRun, s: number): WallDecor[] {
  const k = s / CELL;
  const W = (r.x1 - r.x0) * s;
  const H = r.faceH * k;
  const decor: WallDecor[] = [];

  // Cap: steel top. Bevel highlight only on edges that are really exposed.
  const cap = ctx.createLinearGradient(0, 0, W, s);
  cap.addColorStop(0, mix(HULL.top, '#ffffff', 0.08));
  cap.addColorStop(1, HULL.top);
  ctx.fillStyle = cap;
  ctx.fillRect(0, 0, W, s);
  const edge = Math.max(1, s * 0.05);
  ctx.fillStyle = 'rgba(255,255,255,0.26)';
  r.northEdge.forEach((on, i) => { if (on) ctx.fillRect(i * s, 0, s, edge); });
  if (r.westEdge) ctx.fillRect(0, 0, edge, s);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  if (r.eastEdge) ctx.fillRect(W - edge, 0, edge, s);
  if (r.faceH) ctx.fillRect(0, s - edge, W, edge);
  // Cap panel seams every 2 m, aligned to the grid, so long caps read as built sections.
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let x = r.x0 + 1; x < r.x1; x++) if (x % 2 === 0) ctx.fillRect((x - r.x0) * s, s * 0.12, 1, s * 0.76);
  if (r.face === 'interior') {
    ctx.fillStyle = HULL.trim;
    ctx.fillRect(0, s - edge * 2.2, W, Math.max(1, edge * 0.7));
  }
  if (!r.face) return decor;

  const fy = s; // face top
  if (r.face === 'exterior') {
    const g = ctx.createLinearGradient(0, fy, 0, fy + H);
    g.addColorStop(0, HULL.exterior);
    g.addColorStop(1, HULL.exteriorShade);
    ctx.fillStyle = g;
    ctx.fillRect(0, fy, W, H);
    ctx.fillStyle = 'rgba(30,30,36,0.3)';
    for (let x = r.x0; x <= r.x1; x += 2) ctx.fillRect((x - r.x0) * s, fy, 1, H);
    ctx.fillRect(0, fy + H * 0.5, W, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, fy, W, Math.max(1, s * 0.05));
    return decor;
  }

  if (r.faceH < WALL_H) {
    // Low front wall: a finished lip with the room's accent edge.
    const g = ctx.createLinearGradient(0, fy, 0, fy + H);
    g.addColorStop(0, HULL.panel); g.addColorStop(1, HULL.panelShade);
    ctx.fillStyle = g; ctx.fillRect(0, fy, W, H);
    ctx.fillStyle = r.theme.accent;
    ctx.fillRect(0, fy + H * 0.15, W, Math.max(1, H * 0.22));
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, fy, W, Math.max(1, H * 0.12));
    return decor;
  }

  // ---------- Tall interior face: architectural layers ----------
  const Y = (f: number) => fy + H * f;
  const corridor = r.place === 'corridor';
  const panel = corridor ? '#e4ddd0' : HULL.panel;
  // Upper panels.
  const pg = ctx.createLinearGradient(0, Y(0.07), 0, Y(0.58));
  pg.addColorStop(0, mix(panel, '#ffffff', 0.15));
  pg.addColorStop(1, mix(panel, HULL.panelShade, 0.6));
  ctx.fillStyle = pg;
  ctx.fillRect(0, Y(0.07), W, H * 0.51);
  // Panel seams every 2 m, aligned to the room so they frame its content symmetrically.
  ctx.fillStyle = HULL.seam;
  for (let x = r.x0; x <= r.x1; x++) if ((x - r.originX) % 2 === 0) ctx.fillRect((x - r.x0) * s, Y(0.12), 1, H * 0.44);
  // Cornice + warm cove light with a soft spill down the wall.
  ctx.fillStyle = '#3b3840';
  ctx.fillRect(0, fy, W, H * 0.07);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(0, Y(0.07) - 1, W, 1);
  ctx.fillStyle = '#fff0cf';
  ctx.fillRect(0, Y(0.075), W, Math.max(1, H * 0.022));
  const spill = ctx.createLinearGradient(0, Y(0.09), 0, Y(0.38));
  spill.addColorStop(0, 'rgba(255,232,190,0.32)');
  spill.addColorStop(1, 'rgba(255,232,190,0)');
  ctx.fillStyle = spill;
  ctx.fillRect(0, Y(0.09), W, H * 0.29);
  // Mid-rail in the room accent.
  ctx.fillStyle = mix(r.theme.accent, '#ffffff', 0.25);
  ctx.fillRect(0, Y(0.56), W, Math.max(1, H * 0.012));
  ctx.fillStyle = r.theme.accent;
  ctx.fillRect(0, Y(0.57), W, H * 0.035);
  // Wainscot (room material) with grooves.
  const wc = wainscot(r.place, r.theme);
  const wg = ctx.createLinearGradient(0, Y(0.605), 0, Y(0.9));
  wg.addColorStop(0, wc); wg.addColorStop(1, mix(wc, '#1a1520', 0.15));
  ctx.fillStyle = wg;
  ctx.fillRect(0, Y(0.605), W, H * 0.295);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let x = r.x0; x <= r.x1; x++) ctx.fillRect((x - r.x0) * s + s * 0.5, Y(0.62), 1, H * 0.27);
  if (corridor) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let x = r.x0; x < r.x1; x++) for (const yy of [0.65, 0.85]) {
      ctx.beginPath(); ctx.arc((x - r.x0 + 0.2) * s, Y(yy), Math.max(0.8, s * 0.02), 0, Math.PI * 2); ctx.fill();
    }
  }
  // Baseboard.
  ctx.fillStyle = '#4a4550';
  ctx.fillRect(0, Y(0.9), W, H * 0.1);
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(0, Y(0.9), W, 1);

  // Corridor: pipe bundle along the upper wall; bulkhead ribs every 3 m.
  if (corridor) {
    for (const [i, col] of [[0, '#a3814f'], [1, '#6f8d9c']] as const) {
      const py = Y(0.22 + i * 0.075);
      const g2 = ctx.createLinearGradient(0, py, 0, py + H * 0.05);
      g2.addColorStop(0, mix(col, '#ffffff', 0.35));
      g2.addColorStop(1, mix(col, '#1a1520', 0.3));
      ctx.fillStyle = g2;
      ctx.fillRect(0, py, W, H * 0.05);
    }
  }
  const ribEvery = corridor ? 3 : 3;
  for (let x = r.x0; x <= r.x1; x++) {
    if ((x - r.originX) % ribEvery !== 0 || x === r.originX) continue;
    const i = x - r.x0;
    if (r.fixtures[i] || r.fixtures[i - 1]?.span === 2 || (i > 0 && r.fixtures[i - 1] && r.fixtures[i - 1]!.span > 1)) continue;
    pilaster(ctx, i * s, fy, H, s, corridor);
  }

  // Fixtures.
  r.fixtures.forEach((fx, i) => {
    if (!fx || fx.span === 0) return;
    const x = i * s, w = fx.span * s;
    switch (fx.kind) {
      case 'vitals': {
        // Bed-head unit: monitor, gas outlets, reading light.
        ctx.fillStyle = '#dfe6e6';
        ctx.beginPath(); ctx.roundRect(x + s * 0.1, Y(0.2), w - s * 0.2, H * 0.34, s * 0.05); ctx.fill();
        ctx.strokeStyle = 'rgba(30,24,34,0.3)'; ctx.lineWidth = 1; ctx.stroke();
        wallScreen(ctx, x + s * 0.18, Y(0.23), w - s * 0.36, H * 0.17);
        decor.push({ kind: 'monitor', x: x + s * 0.22, y: Y(0.245), w: w - s * 0.44, h: H * 0.14, seed: r.row * 97 + i });
        for (const [dx, col] of [[0.32, '#2fb36a'], [0.5, '#3a7bd5'], [0.68, '#f2f2f2']] as const) {
          ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + w * dx, Y(0.47), Math.max(1.5, s * 0.04), 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#4b5058'; ctx.fillRect(x + w * 0.8, Y(0.12), s * 0.03, H * 0.08);
        ctx.fillStyle = '#ffe6b0'; ctx.beginPath(); ctx.ellipse(x + w * 0.8, Y(0.2), s * 0.08, s * 0.035, 0, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'equipment': {
        ctx.fillStyle = '#d5dce1';
        ctx.beginPath(); ctx.roundRect(x + s * 0.1, Y(0.16), w - s * 0.2, H * 0.4, s * 0.06); ctx.fill();
        ctx.strokeStyle = 'rgba(30,24,34,0.3)'; ctx.lineWidth = 1; ctx.stroke();
        wallScreen(ctx, x + s * 0.2, Y(0.2), w * 0.55, H * 0.2);
        decor.push({ kind: 'monitor', x: x + s * 0.24, y: Y(0.215), w: w * 0.55 - s * 0.08, h: H * 0.17, seed: r.row * 31 + i });
        for (let b = 0; b < 6; b++) {
          ctx.fillStyle = b % 3 === 0 ? r.theme.accent : '#7c858e';
          ctx.fillRect(x + w * 0.72 + (b % 2) * s * 0.16, Y(0.22 + Math.floor(b / 2) * 0.07), s * 0.1, H * 0.04);
        }
        ctx.fillStyle = '#9aa3ad';
        ctx.fillRect(x + w * 0.5 - s * 0.04, fy, s * 0.08, H * 0.16);
        decor.push({ kind: 'blink', x: x + w * 0.86, y: Y(0.44), w: s * 0.06, h: s * 0.06, seed: i });
        break;
      }
      case 'display': {
        wallScreen(ctx, x + s * 0.08, Y(0.16), w - s * 0.16, H * 0.3);
        decor.push({ kind: 'monitor', x: x + s * 0.13, y: Y(0.18), w: w - s * 0.26, h: H * 0.26, seed: r.row * 13 + i });
        break;
      }
      case 'sconce': {
        ctx.fillStyle = '#4b5058'; ctx.fillRect(x + s * 0.47, Y(0.3), s * 0.06, H * 0.08);
        ctx.fillStyle = '#fff2d2';
        ctx.beginPath(); ctx.roundRect(x + s * 0.32, Y(0.26), s * 0.36, H * 0.05, s * 0.04); ctx.fill();
        const gl = ctx.createRadialGradient(x + s * 0.5, Y(0.28), 0, x + s * 0.5, Y(0.28), s * 0.7);
        gl.addColorStop(0, 'rgba(255,236,190,0.35)'); gl.addColorStop(1, 'rgba(255,236,190,0)');
        ctx.fillStyle = gl; ctx.fillRect(x - s * 0.2, Y(0.28) - s * 0.7, s * 1.4, s * 1.4);
        break;
      }
      case 'placard': {
        ctx.fillStyle = '#e3a72f';
        ctx.fillRect(x + s * 0.2, Y(0.18), s * 0.6, H * 0.22);
        ctx.fillStyle = '#fbf3e0';
        ctx.fillRect(x + s * 0.24, Y(0.19), s * 0.52, H * 0.2);
        ctx.fillStyle = 'rgba(40,36,44,0.6)';
        for (let l = 0; l < 4; l++) ctx.fillRect(x + s * 0.3, Y(0.22 + l * 0.04), s * (0.4 - (l % 2) * 0.12), 1.2);
        break;
      }
      case 'conduit': {
        for (const dx of [0.3, 0.55]) {
          const g2 = ctx.createLinearGradient(x + s * dx, 0, x + s * (dx + 0.1), 0);
          g2.addColorStop(0, '#c9ced4'); g2.addColorStop(1, '#7d848c');
          ctx.fillStyle = g2; ctx.fillRect(x + s * dx, fy, s * 0.1, H * 0.6);
        }
        break;
      }
      case 'hatch': {
        hatch(ctx, x, fy, w, H, s);
        decor.push({ kind: 'blink', x: x - s * 0.18, y: Y(0.3), w: s * 0.1, h: s * 0.1, seed: 1 });
        decor.push({ kind: 'blink', x: x + w + s * 0.08, y: Y(0.3), w: s * 0.1, h: s * 0.1, seed: 2 });
        break;
      }
      case 'vent': break;
    }
  });

  // Corridors: a vent fan every 6 m.
  if (corridor) {
    for (let x = r.x0; x < r.x1 - 1; x++) {
      if (x % 6 !== 4) continue;
      const px = (x - r.x0) * s;
      grille(ctx, px + s * 0.15, Y(0.38), s * 1.7, H * 0.15);
      decor.push({ kind: 'fan', x: px + s * 0.15, y: Y(0.38), w: s * 1.7, h: H * 0.15, seed: x });
    }
  }
  void hash2;
  return decor;
}

function pilaster(ctx: Ctx, x: number, fy: number, H: number, s: number, corridor: boolean) {
  const w = s * (corridor ? 0.26 : 0.2);
  const px = x - w / 2;
  const g = ctx.createLinearGradient(px, 0, px + w, 0);
  g.addColorStop(0, corridor ? '#c3c8ce' : '#f6f1e6');
  g.addColorStop(0.5, corridor ? '#a8aeb6' : '#e2dacb');
  g.addColorStop(1, corridor ? '#7d848c' : '#b9af9c');
  ctx.fillStyle = g;
  ctx.fillRect(px, fy + H * 0.07, w, H * 0.83);
  ctx.fillStyle = '#3b3840';
  ctx.fillRect(px - w * 0.15, fy + H * 0.07, w * 1.3, H * 0.03);
  ctx.fillRect(px - w * 0.15, fy + H * 0.88, w * 1.3, H * 0.03);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(px + w, fy + H * 0.1, Math.max(1, s * 0.04), H * 0.78);
}

function hatch(ctx: Ctx, x: number, fy: number, w: number, H: number, s: number) {
  const cx = x + w / 2, cy = fy + H * 0.5, R = Math.min(w * 0.5, H * 0.46);
  ctx.fillStyle = '#3b3840';
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2); ctx.fill();
  // Hazard ring.
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 ? '#2b2a2e' : '#e3a72f';
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, (i / 16) * Math.PI * 2, ((i + 1) / 16) * Math.PI * 2); ctx.closePath(); ctx.fill();
  }
  const g = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R * 0.85);
  g.addColorStop(0, '#dfe3e8'); g.addColorStop(1, '#8b939c');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(30,24,34,0.45)'; ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.25, cy + Math.sin(a) * R * 0.25); ctx.lineTo(cx + Math.cos(a) * R * 0.8, cy + Math.sin(a) * R * 0.8); ctx.stroke();
  }
  // Viewport onto the pod.
  const vg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.26);
  vg.addColorStop(0, '#ffd59a'); vg.addColorStop(1, '#8a4a16');
  ctx.fillStyle = vg;
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.24, 0, Math.PI * 2); ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f5f2ea';
  ctx.font = `800 ${Math.round(s * 0.16)}px "Arial Narrow", system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('POD 1', cx, cy + R * 1.18);
}

function grille(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = '#4a4f57';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, h * 0.15); ctx.fill();
  ctx.fillStyle = '#2a2d33';
  ctx.fillRect(x + w * 0.05, y + h * 0.12, w * 0.9, h * 0.76);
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
    ctx.lineWidth = Math.max(1, s * 0.025);
    ctx.beginPath();
    for (let i = 0; i <= 28; i++) {
      const u = i / 28, ph = (u * 6 + time * 1.2 + d.seed) % 6;
      const spike = ph > 2.6 && ph < 3.1 ? -Math.sin((ph - 2.6) * Math.PI * 2) * 0.32 : 0;
      const yy = d.y + d.h * (0.58 + spike + 0.03 * Math.sin(u * 23 - time * 3));
      if (i === 0) ctx.moveTo(d.x + u * d.w, yy); else ctx.lineTo(d.x + u * d.w, yy);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(214,255,246,0.55)';
    ctx.fillRect(d.x + d.w * 0.06, d.y + d.h * 0.14, d.w * 0.22, Math.max(1, d.h * 0.08));
    ctx.restore();
  } else if (d.kind === 'fan') {
    for (let i = 0; i < 3; i++) {
      const cx = d.x + (d.w * (i + 0.5)) / 3, cy = d.y + d.h / 2, r = Math.min(d.w / 3, d.h) * 0.38;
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
  } else if (d.kind === 'blink') {
    const on = Math.sin(time * 3 + d.seed * 1.9) > 0;
    ctx.fillStyle = on ? '#ffb347' : '#5a3a1a';
    ctx.beginPath(); ctx.arc(d.x + d.w / 2, d.y + d.h / 2, d.w / 2, 0, Math.PI * 2); ctx.fill();
    if (on) {
      const g = ctx.createRadialGradient(d.x + d.w / 2, d.y + d.h / 2, 0, d.x + d.w / 2, d.y + d.h / 2, d.w * 2.5);
      g.addColorStop(0, 'rgba(255,179,71,0.4)'); g.addColorStop(1, 'rgba(255,179,71,0)');
      ctx.fillStyle = g;
      ctx.fillRect(d.x - d.w * 2, d.y - d.h * 2, d.w * 5, d.h * 5);
    }
  }
}

// ---------- Doors ----------

export interface DoorGeom {
  readonly door: Door;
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
  const fullHeight = d.side !== 'S';
  void g;
  return { door: d, vertical, x0: x0 * s, y0: y0 * s, base: (Math.max(...ys) + 1) * s, fullHeight };
}

/** Draws a door with `openness` 0 (closed) .. 1 (open), inside a portal frame. */
export function drawDoor(ctx: Ctx, dg: DoorGeom, openness: number, locked: boolean, s: number, time: number): void {
  const k = s / CELL;
  const light = locked ? '#ff5a4a' : openness > 0.5 ? '#6ee68f' : '#ffc24a';
  if (dg.vertical) {
    // One door in a side wall. Side walls show only their cap in 3/4, so the doorway is the cap
    // carried across the opening as a frame: a dark well with one leaf that slides north into a
    // wall pocket, an amber leading edge, and one status light. It reads as part of the wall.
    const H = WALL_H * k, x = dg.x0, y0 = dg.y0, len = 2 * s;
    const cap = ctx.createLinearGradient(x, 0, x + s, 0);
    cap.addColorStop(0, HULL.topLight); cap.addColorStop(0.25, HULL.top); cap.addColorStop(1, mix(HULL.top, '#1c1f24', 0.25));
    ctx.fillStyle = cap;
    ctx.fillRect(x, y0 - H, s, len);
    const ix = x + s * 0.16, iy = y0 - H + s * 0.14, iw = s * 0.68, ih = len - s * 0.28;
    ctx.fillStyle = '#17151b'; // the opening, seen from above
    ctx.fillRect(ix, iy, iw, ih);
    const leaf = ih * (1 - openness);
    if (leaf > 0.5) {
      const g = ctx.createLinearGradient(ix, 0, ix + iw, 0);
      g.addColorStop(0, '#d3d9df'); g.addColorStop(1, '#8d97a2');
      ctx.fillStyle = g;
      ctx.fillRect(ix, iy, iw, leaf);
      ctx.fillStyle = 'rgba(20,24,30,0.25)';
      for (let i = 1; i < 4; i++) ctx.fillRect(ix, iy + (leaf * i) / 4, iw, 1);
      ctx.fillStyle = locked ? '#c0392b' : '#e3a72f';
      ctx.fillRect(ix, iy + leaf - Math.max(2, s * 0.07), iw, Math.max(2, s * 0.07));
    }
    // Frame: bevelled jambs at both ends give the doorway depth.
    ctx.strokeStyle = '#6b6773'; ctx.lineWidth = Math.max(1.5, s * 0.05);
    ctx.strokeRect(ix - 1, iy - 1, iw + 2, ih + 2);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(x, y0 - H, s, 1);
    ctx.fillStyle = light;
    ctx.fillRect(x + s * 0.3, y0 - H + len - s * 0.11, s * 0.4, Math.max(2, s * 0.07));
    return;
  }
  const H = (dg.fullHeight ? WALL_H : LOW_WALL_H) * k;
  const x = dg.x0, w = 2 * s, rowTop = dg.y0;
  const lintel = dg.fullHeight ? H * 0.13 : 0;
  if (dg.fullHeight) {
    const cap = ctx.createLinearGradient(0, rowTop - H, 0, rowTop - H + s);
    cap.addColorStop(0, HULL.topLight);
    cap.addColorStop(0.2, HULL.top);
    cap.addColorStop(1, mix(HULL.top, '#1c1f24', 0.25));
    ctx.fillStyle = cap;
    ctx.fillRect(x, rowTop - H, w, s);
    ctx.fillStyle = '#4b4752';
    ctx.fillRect(x, rowTop + s - H, w, lintel);
    ctx.fillStyle = light;
    ctx.fillRect(x + w * 0.35, rowTop + s - H + lintel * 0.35, w * 0.3, lintel * 0.3);
  }
  const oy = rowTop + s - H + lintel;
  const oh = H - lintel;
  const leaf = (w / 2) * (1 - openness);
  ctx.save();
  ctx.beginPath(); ctx.rect(x, oy, w, oh); ctx.clip();
  for (const lx of [x, x + w - leaf]) {
    if (leaf <= 0.5) continue;
    const g = ctx.createLinearGradient(0, oy, 0, oy + oh);
    g.addColorStop(0, '#c3cbd3');
    g.addColorStop(1, '#8c96a1');
    ctx.fillStyle = g;
    ctx.fillRect(lx, oy, leaf, oh);
    ctx.fillStyle = 'rgba(20,24,30,0.35)';
    ctx.fillRect(lx === x ? lx + leaf - 2 : lx, oy, 2, oh);
    if (dg.fullHeight && leaf > s * 0.35) {
      ctx.fillStyle = '#5d7d93';
      ctx.fillRect(lx + leaf * 0.25, oy + oh * 0.15, leaf * 0.5, oh * 0.2);
    }
    ctx.fillStyle = '#e3a72f';
    ctx.fillRect(lx, oy + oh * 0.8, leaf, Math.max(1, oh * 0.06));
  }
  ctx.restore();
  // Portal jambs: thick framed posts either side of the opening.
  if (dg.fullHeight) {
    for (const jx of [x - s * 0.2, x + w]) {
      const g = ctx.createLinearGradient(jx, 0, jx + s * 0.2, 0);
      g.addColorStop(0, '#6b6773'); g.addColorStop(1, '#45414c');
      ctx.fillStyle = g;
      ctx.fillRect(jx, rowTop + s - H, s * 0.2, H);
      ctx.fillStyle = light;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(jx === x + w ? jx + 1 : jx + s * 0.2 - 2, oy + oh * 0.1, 1, oh * 0.6);
      ctx.globalAlpha = 1;
    }
  } else {
    ctx.fillStyle = '#4c525a';
    ctx.fillRect(x - 2, oy, 3, H);
    ctx.fillRect(x + w - 1, oy, 3, H);
  }
  void time;
}
