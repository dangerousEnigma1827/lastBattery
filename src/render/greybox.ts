// Greybox renderer (Canvas 2D). Placeholder visuals only: flat shapes with a hint of wall height.
// Reads game state; never changes it.

import type { RoomId } from '../core/types';
import type { GameSession } from '../game/session';
import type { Camera } from '../game/camera';
import { CELL, CORRIDOR, DOOR, FLOOR, OBSTACLE, WALL } from '../gen/geometry';

export const ROOM_LABEL: Readonly<Record<string, string>> = {
  cryoBay: 'Cryo Bay (start)', escapePod: 'ESCAPE POD', medbay: 'Medbay', engine: 'Engine Room', reactor: 'Reactor',
  control: 'Control', comms: 'Comms', lab: 'Laboratory', storage: 'Storage', cargo: 'Cargo Hold', crewQuarters: 'Crew Quarters',
};

const ROOM_TINT: Readonly<Record<string, string>> = {
  cryoBay: '#3b4a5e', escapePod: '#2f5a55', medbay: '#4a5560', engine: '#4d4a44', reactor: '#55443f',
  control: '#3f4a5a', comms: '#454a58', lab: '#3f5450', storage: '#4a4a4a', cargo: '#4c473f', crewQuarters: '#4d4656',
};

export interface Floater {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
}

export interface RenderOptions {
  /** CSS pixels per cell. */
  readonly cellPx: number;
  readonly debug: boolean;
  readonly floaters: readonly Floater[];
  /** Seconds since start (for idle bobbing). */
  readonly time: number;
  /** Interpolation factor between the previous and current tick. */
  readonly alpha: number;
}

type Ctx = CanvasRenderingContext2D;

/** Static layer (floors, walls, props, labels) drawn once per map at a given scale. */
export function drawStatic(ctx: Ctx, s: GameSession, cellPx: number): void {
  const g = s.map.geometry;
  const types = s.map.logical.rooms;
  ctx.fillStyle = '#070a10';
  ctx.fillRect(0, 0, g.width * cellPx, g.height * cellPx);
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      const k = g.cells[y * g.width + x]!;
      const px = x * cellPx, py = y * cellPx;
      if (k === FLOOR || k === OBSTACLE) {
        const r = g.roomOf[y * g.width + x]!;
        ctx.fillStyle = ROOM_TINT[types[r]!.type] ?? '#4a4a4a';
        ctx.fillRect(px, py, cellPx, cellPx);
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.strokeRect(px + 0.5, py + 0.5, cellPx - 1, cellPx - 1);
      } else if (k === CORRIDOR || k === DOOR) {
        ctx.fillStyle = k === DOOR ? '#2c3440' : '#262c35';
        ctx.fillRect(px, py, cellPx, cellPx);
        if (k === CORRIDOR && (x + y) % 2 === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.025)';
          ctx.fillRect(px, py, cellPx, cellPx);
        }
      } else if (k === WALL) {
        ctx.fillStyle = '#7d8796';
        ctx.fillRect(px, py, cellPx, cellPx);
        // Hint of wall height: a darker front face when floor lies to the south.
        const south = g.cells[(y + 1) * g.width + x];
        if (south === FLOOR || south === CORRIDOR || south === DOOR || south === OBSTACLE) {
          ctx.fillStyle = '#4f5765';
          ctx.fillRect(px, py + cellPx * 0.45, cellPx, cellPx * 0.55);
        }
      }
    }
  }
  // Props: boxes with a lit top edge and a short shadow.
  for (const p of g.props) {
    const x = p.rect.x * cellPx, y = p.rect.y * cellPx, w = p.rect.w * cellPx, h = p.rect.h * cellPx;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x + cellPx * 0.15, y + cellPx * 0.2, w, h);
    ctx.fillStyle = '#6b7280';
    ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
    ctx.fillStyle = '#8b93a0';
    ctx.fillRect(x + 2, y + 2, w - 4, Math.max(3, (h - 4) * 0.3));
    if (cellPx >= 28) {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = `${Math.round(cellPx * 0.26)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.kind.replace(/([A-Z])/g, ' $1').toLowerCase(), x + w / 2, y + h * 0.62, w - 4);
    }
  }
  // Room names.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  g.rooms.forEach((r, id) => {
    const text = ROOM_LABEL[types[id]!.type] ?? types[id]!.type;
    const size = Math.round(cellPx * 0.4);
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    const w = ctx.measureText(text).width + size;
    const x = (r.x + r.w / 2) * cellPx, y = (r.y + 0.12) * cellPx;
    ctx.fillStyle = 'rgba(7,10,16,0.7)';
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - size * 0.15, w, size * 1.35, size * 0.4);
    ctx.fill();
    ctx.fillStyle = id === s.map.logical.pod ? '#7fffd4' : 'rgba(235,240,250,0.9)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(text, x, y);
  });
}

/** Dynamic layer: doors, pod console, astronauts, player, prompts and floaters, in world space. */
export function drawDynamic(ctx: Ctx, s: GameSession, o: RenderOptions): void {
  const g = s.map.geometry;
  const k = o.cellPx / CELL; // css px per world unit
  const locked = new Set(s.lockedDoors());

  for (const d of g.doors) {
    const isLocked = locked.has(d.id);
    for (const [x, y] of d.cells) {
      ctx.fillStyle = isLocked ? '#b3263a' : 'rgba(80,220,140,0.55)';
      const horizontal = d.side === 'N' || d.side === 'S';
      const px = x * o.cellPx, py = y * o.cellPx;
      if (horizontal) ctx.fillRect(px, py + o.cellPx * 0.35, o.cellPx, o.cellPx * 0.3);
      else ctx.fillRect(px + o.cellPx * 0.35, py, o.cellPx * 0.3, o.cellPx);
    }
    if (isLocked) {
      const [x, y] = d.cells[0]!;
      const [x2, y2] = d.cells[1]!;
      label(ctx, '🔒', ((x + x2) / 2 + 0.5) * o.cellPx, ((y + y2) / 2 + 0.5) * o.cellPx, o.cellPx * 0.45, '#fff');
    }
  }

  // Pod console.
  const c = g.podConsole;
  ctx.fillStyle = '#1fb8a8';
  ctx.fillRect(c.x * k - o.cellPx * 0.4, c.y * k - o.cellPx * 0.4, o.cellPx * 0.8, o.cellPx * 0.8);
  label(ctx, 'POD', c.x * k, c.y * k, o.cellPx * 0.3, '#06201d');

  // Astronauts waiting for rescue.
  g.astronauts.forEach((a, id) => {
    if (s.run.rescued & (1 << id)) return;
    const bob = Math.sin(o.time * 3 + id) * o.cellPx * 0.04;
    const x = a.x * k, y = a.y * k;
    ellipse(ctx, x, y, o.cellPx * 0.32, o.cellPx * 0.12, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(x, y - o.cellPx * 0.3 + bob, o.cellPx * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b2405';
    ctx.lineWidth = 2;
    ctx.stroke();
    label(ctx, 'SOS', x, y - o.cellPx * 0.9 + bob, o.cellPx * 0.26, '#fde68a');
  });

  // Player (interpolated between ticks), feet at the position, body drawn above.
  const px = (s.prevPos.x + (s.pos.x - s.prevPos.x) * o.alpha) * k;
  const py = (s.prevPos.y + (s.pos.y - s.prevPos.y) * o.alpha) * k;
  const bob = s.moving ? Math.abs(Math.sin(o.time * 12)) * o.cellPx * 0.05 : Math.sin(o.time * 2.5) * o.cellPx * 0.02;
  ellipse(ctx, px, py, o.cellPx * 0.34, o.cellPx * 0.13, 'rgba(0,0,0,0.4)');
  ctx.fillStyle = '#e5edf7';
  ctx.beginPath();
  ctx.arc(px, py - o.cellPx * 0.32 - bob, o.cellPx * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Visor shows facing.
  const [fx, fy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[s.facing];
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(px + fx * o.cellPx * 0.15, py - o.cellPx * 0.32 - bob + fy * o.cellPx * 0.12, o.cellPx * 0.12, 0, Math.PI * 2);
  ctx.fill();
  if (o.debug) {
    ctx.strokeStyle = '#f0f';
    ctx.strokeRect(px - 5 * k, py - 3 * k, 10 * k, 6 * k);
  }

  // Interaction prompt.
  if (s.prompt && s.status === 'playing') {
    const text = s.prompt.kind === 'pod' ? '[E] Launch escape pod'
      : s.prompt.affordable ? '[E] Rescue astronaut  (−1 battery)' : 'Not enough battery to rescue';
    const anchor = s.prompt.kind === 'pod' ? g.podConsole : g.astronauts[s.prompt.astronaut]!;
    pill(ctx, text, anchor.x * k, anchor.y * k - o.cellPx * 1.35, o.cellPx * 0.3, s.prompt.kind === 'rescue' && !s.prompt.affordable ? '#7f1d1d' : '#0f172a');
  }

  for (const f of o.floaters) {
    ctx.globalAlpha = Math.max(0, 1 - f.age / 1.2);
    label(ctx, f.text, f.x * k, f.y * k - o.cellPx * (1 + f.age * 0.8), o.cellPx * 0.34, f.color);
    ctx.globalAlpha = 1;
  }

  if (o.debug) drawDebug(ctx, s, o.cellPx);
}

function drawDebug(ctx: Ctx, s: GameSession, cellPx: number): void {
  const g = s.map.geometry;
  const center = (r: RoomId) => [(g.rooms[r]!.x + g.rooms[r]!.w / 2) * cellPx, (g.rooms[r]!.y + g.rooms[r]!.h / 2) * cellPx] as const;
  ctx.strokeStyle = 'rgba(255,0,255,0.6)';
  ctx.lineWidth = 2;
  for (const [a, b] of s.map.logical.edges) {
    const [ax, ay] = center(a), [bx, by] = center(b);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  g.rooms.forEach((_, id) => {
    const [x, y] = center(id);
    pill(ctx, `room ${id}`, x, y, cellPx * 0.3, '#581c87');
  });
}

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function label(ctx: Ctx, text: string, x: number, y: number, size: number, color: string): void {
  ctx.font = `700 ${Math.round(size)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function pill(ctx: Ctx, text: string, x: number, y: number, size: number, bg: string): void {
  ctx.font = `600 ${Math.round(size)}px system-ui, sans-serif`;
  const w = ctx.measureText(text).width + size * 1.4;
  const h = size * 1.8;
  ctx.fillStyle = bg;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

/** Screen-space HUD for the greybox (the real HUD comes with the UI phase). */
export function drawHud(ctx: Ctx, s: GameSession, w: number, h: number, extra: { notice: string | null; difficulty: string }): void {
  const B = s.map.logical.battery;
  const K = s.map.logical.astronauts.length;
  const zone = s.zoneAt(s.pos);
  const roomName = zone >= 0 ? ROOM_LABEL[s.map.logical.rooms[zone]!.type] ?? '' : `Corridor (last: ${ROOM_LABEL[s.map.logical.rooms[s.tracker.lastRoom]!.type]})`;
  const low = s.run.battery <= Math.max(2, Math.ceil(B * 0.25));
  ctx.fillStyle = 'rgba(8,12,20,0.82)';
  ctx.beginPath();
  ctx.roundRect(12, 12, 450, 150, 10);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = low ? '#fca5a5' : '#e2e8f0';
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText(`${low ? '⚠ ' : ''}Battery ${s.run.battery} / ${B}`, 24, 22);
  // Segmented bar (shape + number, not colour alone).
  const seg = Math.min(14, (300 - 2 * B) / B);
  for (let i = 0; i < B; i++) {
    ctx.fillStyle = i < s.run.battery ? (low ? '#ef4444' : '#22c55e') : '#334155';
    ctx.fillRect(24 + i * (seg + 2), 50, seg, 10);
  }
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(`Rescued ${s.run.rescues} / ${K}   ·   moves ${s.run.transitions}`, 24, 70);
  ctx.fillText(roomName, 24, 92);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText(`Seed ${s.map.seedCode} · ${extra.difficulty}`, 24, 116);
  ctx.fillText('WASD/arrows move · E/Space rescue or launch · R restart · N new map · G debug', 24, 136, 430);

  const banner = s.status === 'escaped' ? `ESCAPED with ${s.run.rescues} / ${K} rescued (best possible: ${s.map.solution.rescued}) — R retry · N new map`
    : s.status === 'stranded' ? `BATTERY TOO LOW TO REACH THE POD — R retry · N new map`
    : extra.notice;
  if (banner) pill(ctx, banner, w / 2, h - 48, 17, s.status === 'stranded' ? '#7f1d1d' : s.status === 'escaped' ? '#065f46' : '#0f172a');
}
