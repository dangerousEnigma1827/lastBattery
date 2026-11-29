// Debrief overlay on the ship plan: both routes, their walkers, and who rescued whom by time t.

import type { GeneratedMap } from '../gen/generate';
import type { Point } from '../gen/geometry';
import { PLAYER_SUIT } from '../render/art/palette';
import { crewSuit } from './art';
import { positionAt, walkedBy } from './replay';
import { drawHelmet, drawRoomLabels, toChart, type ChartFrame } from './shipChart';
import { BEST, YOU } from './Timeline';

type Ctx = CanvasRenderingContext2D;

export interface DebriefRoutes {
  readonly you: readonly (readonly Point[])[];
  readonly best: readonly (readonly Point[])[];
  /** Astronaut rescued at each step of each route (null when the step isn't a rescue). */
  readonly youRescues: readonly (number | null)[];
  readonly bestRescues: readonly (number | null)[];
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
  const off = Math.max(1.5, k * 0.14); // the two routes run in offset lanes so overlaps stay readable
  const lw = Math.max(2, k * 0.2);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';

  // Whole routes, faint: what's still to come.
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = BEST; ctx.lineWidth = lw; ctx.setLineDash([lw * 2.6, lw * 1.8]);
  ctx.beginPath(); for (const leg of r.best) polyline(ctx, fr, leg, off); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = YOU;
  ctx.beginPath(); for (const leg of r.you) polyline(ctx, fr, leg, -off); ctx.stroke();
  ctx.globalAlpha = 1;

  // Walked so far, bright (with a dark casing so it reads over any floor).
  const walked = (legs: readonly (readonly Point[])[], color: string, o: number, dashed: boolean) => {
    const parts = walkedBy(legs, t);
    ctx.strokeStyle = 'rgba(8,16,18,0.75)'; ctx.lineWidth = lw + 3; ctx.setLineDash([]);
    ctx.beginPath(); for (const p of parts) polyline(ctx, fr, p, o); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash(dashed ? [lw * 2.6, lw * 1.8] : []);
    ctx.beginPath(); for (const p of parts) polyline(ctx, fr, p, o); ctx.stroke();
    ctx.setLineDash([]);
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

  // The walkers: you (your helmet), the best route (a hologram of it), each tagged.
  const start = m.geometry.spawn;
  const bp = toChart(fr, positionAt(r.best, t, start)), yp = toChart(fr, positionAt(r.you, t, start));
  const tagSize = Math.max(10, Math.min(13, k * 0.75));
  ctx.save();
  ctx.globalAlpha = 0.6 + 0.15 * Math.sin(time * 5);
  drawHelmet(ctx, bp.x + off, bp.y + off, hr * 1.2, { ...PLAYER_SUIT, body: '#bff3e8', shade: '#7fd3c3', visorDark: '#1d5f57', visorLight: '#e6fffa' }, 'rgba(42,157,143,0.55)');
  ctx.restore();
  ctx.strokeStyle = BEST; ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.arc(bp.x + off, bp.y + off, hr * 1.75, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  drawHelmet(ctx, yp.x - off, yp.y - off, hr * 1.25, PLAYER_SUIT, YOU);
  const close = Math.hypot(bp.x - yp.x, bp.y - yp.y) < tagSize * 4;
  tag(ctx, yp.x - off - (close ? tagSize * 1.6 : 0), yp.y - off - hr * 1.9, 'You', YOU, tagSize);
  tag(ctx, bp.x + off + (close ? tagSize * 1.6 : 0), bp.y + off - hr * 1.9, 'Best', '#1f7a6f', tagSize);
}
