// DP Analysis overlay on the ship plan: both routes, where they split, their walkers, and who rescued whom by time t.

import type { GeneratedMap } from '../gen/generate';
import type { Point } from '../gen/geometry';
import { PLAYER_SUIT } from '../render/art/palette';
import { crewSuit } from './art';
import { positionAt, walkedBy } from './replay';
import { drawHelmet, drawRoomLabels, toChart, type ChartFrame } from './shipChart';
import { BEST, YOU } from './Progress';

type Ctx = CanvasRenderingContext2D;

export interface DebriefRoutes {
  readonly you: readonly (readonly Point[])[];
  readonly best: readonly (readonly Point[])[];
  /** Astronaut rescued at each step of each route (null when the step isn't a rescue). */
  readonly youRescues: readonly (number | null)[];
  readonly bestRescues: readonly (number | null)[];
  /** First step where the routes differ (null: never); marked on the plan where your route turned away. */
  readonly split?: number | null;
}

function polyline(ctx: Ctx, fr: ChartFrame, pts: readonly Point[], off: number): void {
  pts.forEach((p, i) => {
    const c = toChart(fr, p);
    if (i === 0) ctx.moveTo(c.x + off, c.y + off); else ctx.lineTo(c.x + off, c.y + off);
  });
}

function tag(ctx: Ctx, x: number, y: number, text: string, bg: string, size: number): void {
  ctx.font = `800 ${size}px Nunito, system-ui, sans-serif`;
  const w = ctx.measureText(text).width + size * 0.9, h = size * 1.45;
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - h, w, h, 3); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 5); ctx.fill();
  ctx.fillStyle = '#fff8ec'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y - h / 2 + 0.5);
}

export function drawDebriefOverlay(ctx: Ctx, m: GeneratedMap, fr: ChartFrame, r: DebriefRoutes, t: number, time: number): void {
  const k = fr.s;
  const off = Math.max(2.5, k * 0.2); // the two routes run in offset lanes so overlaps stay readable
  const lw = Math.max(4, k * 0.3);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';

  // Whole routes, faint: what's still to come.
  ctx.globalAlpha = 0.32;
  ctx.strokeStyle = BEST; ctx.lineWidth = lw; ctx.setLineDash([lw * 2.6, lw * 1.8]);
  ctx.beginPath(); for (const leg of r.best) polyline(ctx, fr, leg, off); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = YOU;
  ctx.beginPath(); for (const leg of r.you) polyline(ctx, fr, leg, -off); ctx.stroke();
  ctx.globalAlpha = 1;

  // Walked so far, bright (with a dark casing so it reads over any floor).
  const walked = (legs: readonly (readonly Point[])[], color: string, o: number, dashed: boolean) => {
    const parts = walkedBy(legs, t);
    ctx.strokeStyle = 'rgba(8,16,18,0.9)'; ctx.lineWidth = lw + 5; ctx.setLineDash([]);
    ctx.beginPath(); for (const p of parts) polyline(ctx, fr, p, o); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash(dashed ? [lw * 2.4, lw * 1.6] : []);
    ctx.beginPath(); for (const p of parts) polyline(ctx, fr, p, o); ctx.stroke();
    ctx.setLineDash([]);
    // Direction chevrons along the walked part of your route (shape, not just colour).
    if (!dashed) {
      ctx.strokeStyle = '#fff8ec'; ctx.lineWidth = Math.max(1.5, lw * 0.35);
      for (const part of parts) for (let i = 1; i < part.length; i++) {
        const a = toChart(fr, part[i - 1]!), b = toChart(fr, part[i]!);
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < lw * 6) continue;
        const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, mx = (a.x + b.x) / 2 + o, my = (a.y + b.y) / 2 + o, c = lw * 0.9;
        ctx.beginPath(); ctx.moveTo(mx - ux * c - uy * c, my - uy * c + ux * c); ctx.lineTo(mx, my); ctx.lineTo(mx - ux * c + uy * c, my - uy * c - ux * c); ctx.stroke();
      }
    }
  };
  walked(r.best, BEST, off, true);
  walked(r.you, YOU, -off, false);

  // Crew: who has been rescued by now, and by which route (a ring per route).
  const step = Math.floor(t);
  // Lists are indexed by step (entry 0 = the start), so steps 1..step have happened by now.
  const savedBy = (list: readonly (number | null)[]) => new Set(list.slice(0, step + 1).filter((a): a is number => a !== null));
  const youSaved = savedBy(r.youRescues), bestSaved = savedBy(r.bestRescues);
  const hr = Math.max(4.5, Math.min(9, k * 0.5));
  m.logical.astronauts.forEach((a) => {
    const p = toChart(fr, m.geometry.astronauts[a.id]!);
    const y = youSaved.has(a.id), b = bestSaved.has(a.id);
    if (b) { ctx.strokeStyle = BEST; ctx.lineWidth = 2.5; ctx.setLineDash([3, 2.5]); ctx.beginPath(); ctx.arc(p.x, p.y, hr * 1.75, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
    if (y) { ctx.strokeStyle = YOU; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(p.x, p.y, hr * 1.4, 0, Math.PI * 2); ctx.stroke(); }
    ctx.globalAlpha = y || b ? 1 : 0.55;
    drawHelmet(ctx, p.x, p.y, hr, crewSuit(a.id), 'rgba(10,20,22,0.55)');
    ctx.globalAlpha = 1;
  });

  drawRoomLabels(ctx, m, fr);

  // Where the routes split: a hazard-striped ring at the point your route left the optimal one.
  if (r.split) {
    const sp = toChart(fr, positionAt(r.you, r.split - 1, m.geometry.spawn));
    const R = Math.max(10, Math.min(18, k * 1.1));
    ctx.fillStyle = 'rgba(8,16,18,0.75)'; ctx.beginPath(); ctx.arc(sp.x, sp.y, R + 3, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = '#e3a72f'; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(sp.x, sp.y, R, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = '#ffe2a6'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(sp.x, sp.y + R * 0.45); ctx.lineTo(sp.x, sp.y); ctx.lineTo(sp.x - R * 0.4, sp.y - R * 0.45); ctx.moveTo(sp.x, sp.y); ctx.lineTo(sp.x + R * 0.4, sp.y - R * 0.45); ctx.stroke();
    tag(ctx, sp.x, sp.y + R + 22, `SPLIT · step ${r.split}`, '#8a5c0c', Math.max(10, Math.min(13, k * 0.75)));
  }

  // The walkers: you (your helmet in an orange ring) and the optimal route (a teal diamond), each tagged.
  const start = m.geometry.spawn;
  const bp = toChart(fr, positionAt(r.best, t, start)), yp = toChart(fr, positionAt(r.you, t, start));
  const tagSize = Math.max(11, Math.min(14, k * 0.8));
  const W = Math.max(9, Math.min(15, k * 0.85));
  const bx = bp.x + off, by = bp.y + off;
  ctx.save();
  ctx.translate(bx, by); ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#0f1e20'; ctx.fillRect(-W * 0.82, -W * 0.82, W * 1.64, W * 1.64);
  ctx.fillStyle = BEST; ctx.fillRect(-W * 0.62, -W * 0.62, W * 1.24, W * 1.24);
  ctx.strokeStyle = '#d9fff5'; ctx.lineWidth = 2; ctx.setLineDash([3, 2]); ctx.strokeRect(-W * 0.62, -W * 0.62, W * 1.24, W * 1.24); ctx.setLineDash([]);
  ctx.restore();
  ctx.fillStyle = '#0f1e20'; ctx.beginPath(); ctx.arc(yp.x - off, yp.y - off, W * 1.05, 0, Math.PI * 2); ctx.fill();
  drawHelmet(ctx, yp.x - off, yp.y - off, W * 0.78, PLAYER_SUIT, YOU);
  void time;
  const close = Math.hypot(bp.x - yp.x, bp.y - yp.y) < tagSize * 4;
  tag(ctx, yp.x - off - (close ? tagSize * 1.7 : 0), yp.y - off - W * 1.3, 'YOU', YOU, tagSize);
  tag(ctx, bx + (close ? tagSize * 1.7 : 0), by - W * 1.3, 'DP', '#1f7a6f', tagSize);
  // Step badge (top-right of the plan).
  const label = `Step ${Math.floor(t)} / ${Math.max(r.you.length, r.best.length)}`;
  ctx.font = `400 ${Math.round(tagSize * 1.15)}px "Lilita One", sans-serif`;
  const tw = ctx.measureText(label).width + 18;
  ctx.fillStyle = 'rgba(8,16,18,0.85)'; ctx.beginPath(); ctx.roundRect(fr.w - tw - 10, 10, tw, tagSize * 2, 4); ctx.fill();
  ctx.fillStyle = '#e3a72f'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, fr.w - tw / 2 - 10, 10 + tagSize);
}
