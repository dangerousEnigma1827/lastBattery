// The ship is damaged but still running: a layer of environmental life drawn over the cached art.
// Every effect is a pure function of (time, map) - no particle state, no allocation per frame - so
// it costs little, freezes when the game clock stops (pause), and is identical for the same map.
// Visible rooms only. Under reduced motion it becomes static lighting (no flicker, sparks or sweeps).

import type { LogicalMap } from '../../core/types';
import type { Prop, WorldGeometry } from '../../gen/geometry';
import { hash2, themeFor, WALL_H } from './palette';

type Ctx = CanvasRenderingContext2D;
type View = { x0: number; y0: number; x1: number; y1: number };

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
/** Reduced motion: read live (the media query object is cached; reading .matches is cheap). */
export const calmMotion = () => mq?.matches ?? false;

/** Rooms with failing power (deterministic per map): their lights brown out now and then. */
export const isDamaged = (seed: number, room: number) => hash2(room, seed, 41) > 0.62;

function propOf(props: readonly Prop[], room: number, kind: string): Prop | undefined {
  return props.find((p) => p.room === room && p.kind === kind);
}

/**
 * Radial gradients cached per canvas and key (they are fixed in world space for a given scale), so
 * steady frames allocate none; brightness is varied with globalAlpha instead of new colour stops.
 */
const gradients = new WeakMap<Ctx, Map<string, CanvasGradient>>();
function radial(ctx: Ctx, key: string, x: number, y: number, r: number, inner: string, outer: string): CanvasGradient {
  let m = gradients.get(ctx);
  if (!m) gradients.set(ctx, (m = new Map()));
  let g = m.get(key);
  if (!g) {
    if (m.size > 256) m.clear(); // zoom changes the scale: drop stale entries
    g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, inner); g.addColorStop(1, outer);
    m.set(key, g);
  }
  return g;
}

const roomVisible = (x0: number, y0: number, x1: number, y1: number, v: View) => x1 >= v.x0 && x0 <= v.x1 && y1 >= v.y0 && y0 <= v.y1;

/**
 * Floor-level life (drawn on the floor, under furniture and characters): room light breathing,
 * brown-outs, the reactor's glow, the engine beacon sweep, the lab scanner, the cargo gantry's
 * shadow, the comms radar ping, and air moving through corridor vents.
 */
export function drawAmbientFloor(ctx: Ctx, g: WorldGeometry, map: LogicalMap, s: number, time: number, view: View, seed: number): void {
  const calm = calmMotion();
  const t = calm ? 0 : time;
  g.rooms.forEach((r, id) => {
    const x = r.x * s, y = r.y * s, w = r.w * s, h = r.h * s;
    if (!roomVisible(x, y - WALL_H * 2, x + w, y + h, view)) return;
    const type = map.rooms[id]!.type;
    const theme = themeFor(type);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    // Ceiling light breathing: a slow swell of the room's own light colour.
    const breath = 0.05 + 0.035 * Math.sin(t * 0.55 + id * 1.9);
    ctx.globalAlpha = breath;
    ctx.fillStyle = radial(ctx, `pool${id}@${s}`, x + w / 2, y + h * 0.45, Math.max(w, h) * 0.65, hexA(theme.light, 1), hexA(theme.light, 0));
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;

    if (type === 'reactor') {
      const core = propOf(g.props, id, 'reactorCore');
      const cx = core ? (core.rect.x + core.rect.w / 2) * s : x + w / 2, cy = core ? (core.rect.y + core.rect.h / 2) * s : y + h / 2;
      const pulse = calm ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.2);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.16 + 0.1 * pulse;
      ctx.fillStyle = radial(ctx, `core${id}@${s}`, cx, cy, Math.max(w, h) * 0.6, 'rgb(255,140,60)', 'rgba(255,110,40,0)');
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    } else if (type === 'engine') {
      // A rotating amber work-light sweep from the engine core, and heat shimmer bands.
      const core = propOf(g.props, id, 'engineCore');
      const cx = core ? (core.rect.x + core.rect.w / 2) * s : x + w / 2, cy = core ? (core.rect.y + core.rect.h / 2) * s : y + h / 2;
      if (!calm) {
        const a = t * 1.1;
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = radial(ctx, `cone${id}@${s}`, cx, cy, Math.max(w, h) * 0.7, 'rgba(255,190,80,0.2)', 'rgba(255,190,80,0)');
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, Math.max(w, h) * 0.7, a, a + 0.5); ctx.closePath(); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = 'rgba(255,235,200,0.07)'; ctx.lineWidth = Math.max(1, s * 0.05);
        for (let i = 0; i < 4; i++) {
          const yy = cy - s * (0.6 + i * 0.35) - ((t * s * 0.5) % (s * 0.35));
          ctx.beginPath();
          for (let k = -6; k <= 6; k++) { const xx = cx + k * s * 0.2; const off = Math.sin(t * 6 + k * 1.3 + i) * s * 0.05; if (k === -6) ctx.moveTo(xx, yy + off); else ctx.lineTo(xx, yy + off); }
          ctx.stroke();
        }
      }
    } else if (type === 'lab') {
      // Scanner: a violet line sweeping slowly down the room and back.
      const ph = calm ? 0.5 : (Math.sin(t * 0.6) + 1) / 2;
      const yy = y + h * (0.1 + 0.8 * ph);
      const sg = ctx.createLinearGradient(0, yy - s * 0.5, 0, yy + s * 0.1);
      sg.addColorStop(0, 'rgba(160,120,230,0)'); sg.addColorStop(1, 'rgba(180,140,255,0.22)');
      ctx.fillStyle = sg; ctx.fillRect(x, yy - s * 0.5, w, s * 0.6);
      ctx.fillStyle = 'rgba(210,180,255,0.45)'; ctx.fillRect(x, yy, w, Math.max(1, s * 0.04));
    } else if (type === 'cargo' || type === 'storage') {
      // The overhead gantry crane crossing the hold: its shadow and an amber edge light.
      const period = type === 'cargo' ? 16 : 24;
      const ph = calm ? 0.35 : ((t + id * 3.1) % period) / period;
      const gx = x - s + (w + 2 * s) * (ph < 0.5 ? ph * 2 : 2 - ph * 2);
      ctx.fillStyle = 'rgba(12,10,20,0.16)'; ctx.fillRect(gx - s * 0.7, y, s * 1.4, h);
      ctx.fillStyle = 'rgba(255,200,100,0.18)'; ctx.fillRect(gx + s * 0.7, y, Math.max(1, s * 0.06), h);
    } else if (type === 'comms') {
      const dish = propOf(g.props, id, 'dishArray');
      const cx = dish ? (dish.rect.x + dish.rect.w / 2) * s : x + w / 2, cy = dish ? (dish.rect.y + dish.rect.h / 2) * s : y + h / 2;
      if (!calm) for (const off of [0, 0.5]) {
        const ph = (t * 0.33 + off) % 1;
        ctx.strokeStyle = `rgba(120,230,210,${0.35 * (1 - ph)})`; ctx.lineWidth = Math.max(1, s * 0.05);
        ctx.beginPath(); ctx.ellipse(cx, cy, s * (0.6 + ph * 3.4), s * (0.3 + ph * 1.7), 0, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (type === 'medbay' || type === 'cryoBay') {
      // A slow monitoring pulse across the floor, like a heartbeat line in the light.
      const beat = calm ? 0 : Math.max(0, Math.sin(t * 2.4)) ** 12;
      ctx.fillStyle = `rgba(140,240,220,${0.07 * beat})`; ctx.fillRect(x, y, w, h);
    }

    // Brown-outs in damaged rooms: a short dip in the lights now and then (never more than ~2/s).
    if (!calm && isDamaged(seed, id)) {
      const win = Math.floor(time * 4);
      const hit = hash2(win, id, 77) > 0.96 || (hash2(Math.floor(time * 0.25), id, 78) > 0.85 && hash2(win, id, 79) > 0.6);
      if (hit) { ctx.fillStyle = 'rgba(8,6,18,0.2)'; ctx.fillRect(x, y, w, h); }
    }
    ctx.restore();
  });

  // Corridors: air from the vents drifting along the corridor.
  if (!calm) {
    ctx.strokeStyle = 'rgba(235,240,245,0.12)'; ctx.lineWidth = Math.max(1, s * 0.04); ctx.lineCap = 'round';
    for (const c of g.corridors) {
      const x = c.rect.x * s, y = c.rect.y * s, w = c.rect.w * s, h = c.rect.h * s;
      if (!roomVisible(x, y, x + w, y + h, view)) continue;
      const len = c.vertical ? h : w;
      for (let i = 0; i < 3; i++) {
        const lane = 0.25 + 0.25 * i;
        const pos = ((time * s * (0.8 + 0.3 * hash2(c.id, i, 5)) + hash2(c.id, i, 6) * len) % (len + s)) - s * 0.5;
        if (c.vertical) { ctx.beginPath(); ctx.moveTo(x + w * lane, y + pos); ctx.lineTo(x + w * lane, y + pos + s * 0.5); ctx.stroke(); }
        else { ctx.beginPath(); ctx.moveTo(x + pos, y + h * lane); ctx.lineTo(x + pos + s * 0.5, y + h * lane); ctx.stroke(); }
      }
    }
  }
}

/**
 * Above everything: rotating warning beacons over the doors of the dangerous rooms, a status-light
 * strip along control room walls, and electrical sparks from damaged wall conduits.
 */
export function drawAmbientOver(ctx: Ctx, g: WorldGeometry, map: LogicalMap, s: number, time: number, view: View, seed: number): void {
  const calm = calmMotion();
  const k = s / 16;
  // Warning beacons above doorways into the reactor, the engines, the cargo hold and the pod.
  for (const d of g.doors) {
    const type = map.rooms[d.room]!.type;
    if (type !== 'reactor' && type !== 'engine' && type !== 'cargo' && type !== 'escapePod') continue;
    const xs = d.cells.map(([cx]) => cx), ys = d.cells.map(([, cy]) => cy);
    const bx = (Math.min(...xs) + Math.max(...xs) + 1) / 2 * s;
    const by = Math.min(...ys) * s - (d.side === 'S' ? 7 : WALL_H) * k - s * 0.1;
    if (!roomVisible(bx - s * 2, by - s * 2, bx + s * 2, by + s * 2, view)) continue;
    const color = type === 'escapePod' ? '255,170,80' : '255,190,60';
    ctx.fillStyle = '#3a3740'; ctx.fillRect(bx - s * 0.12, by - s * 0.02, s * 0.24, s * 0.1);
    const lit = calm ? 0.7 : 0.55 + 0.45 * Math.max(0, Math.cos(time * 3 + d.id));
    ctx.fillStyle = `rgba(${color},${lit})`;
    ctx.beginPath(); ctx.arc(bx, by - s * 0.05, s * 0.09, Math.PI, 0); ctx.fill();
    if (!calm) {
      const a = time * 3 + d.id;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = radial(ctx, `beacon${d.id}@${s}`, bx, by, s * 1.4, `rgba(${color},0.32)`, `rgba(${color},0)`);
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.ellipse(bx, by, s * 1.4, s * 0.7, 0, a, a + 0.9); ctx.closePath(); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  // Control rooms: a status strip along the back wall, lights chasing slowly.
  g.rooms.forEach((r, id) => {
    if (map.rooms[id]!.type !== 'control') return;
    const x = r.x * s, y = r.y * s - WALL_H * k * 0.18;
    if (!roomVisible(x, y - s, x + r.w * s, y + s, view)) return;
    const n = Math.floor(r.w * 2.5);
    for (let i = 0; i < n; i++) {
      const on = calm ? i % 3 === 0 : Math.sin(time * 2.2 - i * 0.7) > 0.4;
      ctx.fillStyle = on ? (i % 5 === 0 ? '#ffb347' : '#7fe08a') : 'rgba(30,40,34,0.8)';
      ctx.fillRect(x + (i + 0.5) * (r.w * s / n) - s * 0.03, y, s * 0.06, s * 0.06);
    }
  });
  if (calm) return;
  // Sparks: a damaged room's wall conduit shorts out now and then (a short arc and falling sparks).
  g.rooms.forEach((r, id) => {
    if (!isDamaged(seed, id)) return;
    const period = 2.6 + hash2(id, seed, 3) * 2;
    const win = Math.floor((time + id) / period);
    if (hash2(win, id, 91) < 0.45) return;
    const ph = ((time + id) % period) / 0.55;
    if (ph > 1) return;
    const sx = (r.x + 0.8 + hash2(win, id, 92) * (r.w - 1.6)) * s, sy = r.y * s - WALL_H * k * (0.35 + 0.3 * hash2(win, id, 93));
    if (!roomVisible(sx - s, sy - s, sx + s, sy + s * 2, view)) return;
    ctx.globalCompositeOperation = 'lighter';
    if (ph < 0.25) {
      const fg = ctx.createRadialGradient(sx, sy, 0, sx, sy, s * 0.6);
      fg.addColorStop(0, 'rgba(200,230,255,0.55)'); fg.addColorStop(1, 'rgba(200,230,255,0)');
      ctx.fillStyle = fg; ctx.fillRect(sx - s * 0.6, sy - s * 0.6, s * 1.2, s * 1.2);
    }
    ctx.strokeStyle = `rgba(255,220,140,${1 - ph})`; ctx.lineWidth = Math.max(1, s * 0.03); ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const vx = (hash2(win, i, 94) - 0.5) * s * 1.6, vy = -hash2(win, i, 95) * s * 0.9;
      const px = sx + vx * ph, py = sy + vy * ph + s * 2.2 * ph * ph;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - vx * 0.08, py - (vy + s * 4.4 * ph) * 0.08); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  });
}

/** Distant background for the space around the hull: a deep star layer and slow drifting debris. */
export function drawSpaceDepth(ctx: Ctx, view: View, time: number): void {
  const calm = calmMotion();
  const w = view.x1 - view.x0, h = view.y1 - view.y0;
  // Far stars: smaller, dimmer, barely move with the camera (deeper than the existing layer).
  ctx.fillStyle = 'rgba(200,210,255,0.35)';
  for (let i = 0; i < 140; i++) {
    const sx = view.x0 + ((hash2(i, 11, 5) * 2400 - view.x0 * 0.05) % w + w) % w;
    const sy = view.y0 + ((hash2(i, 12, 5) * 1800 - view.y0 * 0.05) % h + h) % h;
    ctx.fillRect(sx, sy, 1, 1);
  }
  // Debris: a few hull fragments tumbling slowly past (between the stars and the ship).
  const t = calm ? 0 : time;
  for (let i = 0; i < 7; i++) {
    const span = w + 400;
    const sx = view.x0 + (((hash2(i, 21, 5) * span + t * (6 + 10 * hash2(i, 22, 5)) - view.x0 * 0.35) % span + span) % span) - 200;
    const sy = view.y0 + ((hash2(i, 23, 5) * h * 1.6 - view.y0 * 0.35) % h + h) % h;
    const r = 4 + hash2(i, 24, 5) * 9;
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(t * (0.1 + 0.2 * hash2(i, 25, 5)) + i);
    ctx.fillStyle = 'rgba(70,64,80,0.55)';
    ctx.beginPath(); ctx.moveTo(-r, -r * 0.4); ctx.lineTo(r * 0.6, -r * 0.7); ctx.lineTo(r, r * 0.3); ctx.lineTo(-r * 0.3, r * 0.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(140,130,150,0.35)'; ctx.fillRect(-r * 0.6, -r * 0.3, r * 0.9, r * 0.12);
    ctx.restore();
  }
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, a)})`;
}
