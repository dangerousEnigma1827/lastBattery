// Illustrated 3/4 renderer. Static work (floor, wall runs, props) is cached per map and scale;
// each frame only on-screen drawables are depth-sorted by their base y and drawn.

import type { GameSession } from '../../game/session';
import { CELL } from '../../gen/geometry';
import type { Floater } from '../greybox';
import { ASTRONAUT_HALF_W, drawAstronaut, drawCharacterShadow } from './astronaut';
import { paintFloor } from './floor';
import { drawAmbientFloor, drawAmbientOver, drawSpaceDepth } from './ambient';
import { CHAR_H, CREW_SUITS, CORRIDOR_THEME, DISPLAY_FONT, PLAYER_SUIT, SPACE, WALL_H, hash2, themeFor, type RoomTheme } from './palette';
import { drawPropAnimated, drawPropStatic, frameOf, propHeight, type PropFrame } from './props';
import { doorGeom, drawDecor, drawDoor, paintRun, runSize, wallRuns, type DoorGeom, type WallDecor, type WallRun } from './walls';

type Ctx = CanvasRenderingContext2D;

interface Drawable {
  base: number; // sort key (px, map space)
  order: number; // tie-break: walls < doors < props < characters
  bbox: [number, number, number, number]; // x0, y0, x1, y1 in map px
  draw(ctx: Ctx): void;
  /** True for things that hide what is behind them (used for silhouettes). */
  occluder: boolean;
}

/** Floor is painted lazily in square chunks so no huge canvas is ever rasterised at once. */
const CHUNK = 16; // cells
const MAX_CHUNKS = 48; // least-recently-used chunks beyond this are dropped
const CHUNKS_PER_FRAME = 3;

interface Cached {
  key: string;
  chunks: Map<string, { canvas: HTMLCanvasElement; used: number }>;
  runs: { run: WallRun; canvas: HTMLCanvasElement; x: number; y: number; decor: WallDecor[] }[];
  props: { frame: PropFrame; canvas: HTMLCanvasElement; ox: number; oy: number; kind: string; theme: RoomTheme; seed: number }[];
  doors: DoorGeom[];
}

export interface IllustratedOptions {
  readonly cellPx: number;
  readonly time: number;
  readonly dt: number;
  readonly alpha: number;
  readonly floaters: readonly Floater[];
  /** Visible map-space rectangle (px) for culling. */
  readonly view: { x0: number; y0: number; x1: number; y1: number };
  /** Called when a door starts opening (true) or closing (false) as the player comes and goes. */
  readonly onDoor?: (opening: boolean) => void;
}

const RESCUE_ANIM = 0.9; // seconds

export class IllustratedRenderer {
  private cache: Cached | null = null;
  private readonly doorOpen = new Map<number, number>();
  private readonly doorTarget = new Map<number, number>();
  private walkPhase = 0;
  private walkBlend = 0;
  private readonly rescuedAt = new Map<number, number>();
  private lastRescued = 0;
  private readonly stars: { x: number; y: number; r: number; tw: number }[] = [];
  private readonly motes: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
  private readonly puffs: { x: number; y: number; age: number }[] = [];

  constructor(private readonly session: GameSession) {
    for (let i = 0; i < 220; i++) this.stars.push({ x: hash2(i, 1, 3), y: hash2(i, 2, 3), r: 0.4 + hash2(i, 3, 3) * 1.3, tw: hash2(i, 4, 3) * 6 });
    this.lastRescued = session.run.rescued;
  }

  private build(s: number): Cached {
    const key = `${this.session.map.seedCode}|${s}`;
    if (this.cache?.key === key) return this.cache;
    const { geometry: g, logical } = this.session.map;

    const runs = wallRuns(g, logical).map((run) => {
      const sz = runSize(run, s);
      const c = document.createElement('canvas');
      c.width = Math.ceil(sz.w);
      c.height = Math.ceil(sz.h);
      const decor = paintRun(c.getContext('2d')!, run, s);
      return { run, canvas: c, x: run.x0 * s, y: sz.top, decor };
    });

    const props = g.props.map((p) => {
      const theme = themeFor(logical.rooms[p.room]!.type);
      const f = frameOf(p, s);
      const pad = s * 0.3;
      const c = document.createElement('canvas');
      c.width = Math.ceil(f.w + pad * 2);
      c.height = Math.ceil(f.d + f.h + pad * 2);
      const local: PropFrame = { ...f, x: pad, y: pad + f.h };
      drawPropStatic(c.getContext('2d')!, p.kind, local, theme, p.id);
      return { frame: f, canvas: c, ox: f.x - pad, oy: f.y - f.h - pad, kind: p.kind, theme, seed: p.id };
    });

    this.cache = { key, chunks: new Map(), runs, props, doors: g.doors.map((d) => doorGeom(d, g, s)) };
    return this.cache;
  }

  /** Draws the world. ctx must already be translated so map px (0, 0) is in place. */
  draw(ctx: Ctx, o: IllustratedOptions): void {
    const s = o.cellPx;
    const k = s / CELL;
    const sess = this.session;
    const c = this.build(s);
    this.updateAnimation(o, s);

    this.drawSpace(ctx, o);
    this.drawFloor(ctx, c, o, s);
    const { geometry: geo, logical: lmap } = sess.map;
    const seedNum = Number(sess.map.seed % 100_000n);
    drawAmbientFloor(ctx, geo, lmap, s, o.time, o.view, seedNum);
    this.drawPuffs(ctx, s);

    const items: Drawable[] = [];
    const { x0, y0, x1, y1 } = o.view;
    const visible = (bx0: number, by0: number, bx1: number, by1: number) => bx1 >= x0 && bx0 <= x1 && by1 >= y0 && by0 <= y1;

    for (const r of c.runs) {
      const bx1 = r.x + r.canvas.width, by1 = r.y + r.canvas.height;
      if (!visible(r.x, r.y, bx1, by1)) continue;
      items.push({
        base: (r.run.row + 1) * s, order: 0, bbox: [r.x, r.y, bx1, by1], occluder: true,
        draw: (cx) => {
          cx.drawImage(r.canvas, r.x, r.y);
          for (const d of r.decor) drawDecor(cx, { ...d, x: d.x + r.x, y: d.y + r.y }, r.run.theme.accent, o.time, s);
        },
      });
    }
    const locked = new Set(sess.lockedDoors());
    for (const dg of c.doors) {
      const isLocked = locked.has(dg.door.id);
      const cx = dg.x0 + (dg.vertical ? s / 2 : s), cy = dg.vertical ? dg.y0 + s : dg.y0 + s / 2;
      const near = Math.hypot(sess.pos.x * k - cx, sess.pos.y * k - cy) < 2.6 * s;
      const target = near && !isLocked ? 1 : 0;
      if (o.onDoor && this.doorTarget.get(dg.door.id) !== undefined && this.doorTarget.get(dg.door.id) !== target && o.dt > 0) o.onDoor(target === 1);
      this.doorTarget.set(dg.door.id, target);
      const cur = this.doorOpen.get(dg.door.id) ?? 0;
      const next = cur + (target - cur) * (1 - Math.exp(-10 * o.dt));
      this.doorOpen.set(dg.door.id, next);
      const top = dg.y0 - WALL_H * k - s * 0.2;
      if (!visible(dg.x0 - s, top, dg.x0 + 3 * s, dg.base)) continue;
      items.push({ base: dg.base, order: 1, bbox: [dg.x0, top, dg.x0 + 2 * s, dg.base], occluder: true, draw: (cx2) => drawDoor(cx2, dg, next, isLocked, s, o.time) });
    }
    for (const p of c.props) {
      const bx1 = p.ox + p.canvas.width, by1 = p.oy + p.canvas.height;
      if (!visible(p.ox, p.oy, bx1, by1)) continue;
      items.push({
        base: p.frame.y + p.frame.d, order: 2, bbox: [p.frame.x, p.frame.y - p.frame.h, p.frame.x + p.frame.w, p.frame.y + p.frame.d], occluder: true,
        draw: (cx) => {
          cx.drawImage(p.canvas, p.ox, p.oy);
          drawPropAnimated(cx, p.kind, p.frame, p.theme, o.time, p.seed);
        },
      });
    }

    // Pod console: a launch pedestal just north of the interaction point.
    const pc = sess.map.geometry.podConsole;
    const pcx = pc.x * k, pcy = pc.y * k;
    const cBase = pcy - s * 0.55;
    items.push({ base: cBase, order: 2, bbox: [pcx - s * 0.8, cBase - s * 1.8, pcx + s * 0.8, cBase], occluder: true, draw: (cx) => this.drawConsole(cx, pcx, cBase, s, o.time) });

    // Characters.
    const chars: { x: number; y: number; draw: (cx: Ctx) => void }[] = [];
    const overlays: ((cx: Ctx) => void)[] = [];
    sess.map.geometry.astronauts.forEach((a, id) => {
      const t0 = this.rescuedAt.get(id);
      const gone = sess.run.rescued & (1 << id);
      if (gone && (t0 === undefined || o.time - t0 > RESCUE_ANIM)) return;
      const ax = a.x * k, ay = a.y * k;
      const suit = CREW_SUITS[id % CREW_SUITS.length]!;
      const progress = gone && t0 !== undefined ? (o.time - t0) / RESCUE_ANIM : 0;
      const facing = (['down', 'left', 'right', 'down'] as const)[id % 4];
      if (progress > 0) overlays.push((cx) => this.drawBeam(cx, ax, ay, s, progress, o.time, 'sparks'));
      const drawIt = (cx: Ctx) => {
        if (progress > 0) this.drawBeam(cx, ax, ay, s, progress, o.time, 'column');
        cx.globalAlpha = 1 - Math.max(0, progress - 0.35) / 0.65;
        if (progress < 0.5) drawCharacterShadow(cx, ax, ay, k, 1 - progress);
        drawAstronaut(cx, ax, ay, k, suit, { facing, walkPhase: 0, walkBlend: 0, time: o.time + id * 1.7, waving: !gone, battery: null, lift: progress * 14 });
        cx.globalAlpha = 1;
      };
      chars.push({ x: ax, y: ay, draw: drawIt });
      items.push({ base: ay, order: 3, bbox: [ax - ASTRONAUT_HALF_W * k, ay - CHAR_H * k - 14 * k, ax + ASTRONAUT_HALF_W * k, ay + 2 * k], occluder: false, draw: drawIt });
    });
    const px = (sess.prevPos.x + (sess.pos.x - sess.prevPos.x) * o.alpha) * k;
    const py = (sess.prevPos.y + (sess.pos.y - sess.prevPos.y) * o.alpha) * k;
    const battery = sess.map.logical.battery > 0 ? sess.run.battery / sess.map.logical.battery : 0;
    const drawPlayer = (cx: Ctx) => {
      drawCharacterShadow(cx, px, py, k);
      drawAstronaut(cx, px, py, k, PLAYER_SUIT, { facing: sess.facing, walkPhase: this.walkPhase, walkBlend: this.walkBlend, time: o.time, waving: false, battery, lift: 0 });
    };
    items.push({ base: py, order: 3, bbox: [px - ASTRONAUT_HALF_W * k, py - CHAR_H * k, px + ASTRONAUT_HALF_W * k, py + 2 * k], occluder: false, draw: drawPlayer });
    chars.push({ x: px, y: py, draw: drawPlayer });

    items.sort((a, b) => a.base - b.base || a.order - b.order);
    for (const it of items) it.draw(ctx);

    // Silhouettes: characters hidden behind walls or props show through faintly.
    for (const ch of chars) {
      const cb: [number, number, number, number] = [ch.x - ASTRONAUT_HALF_W * k, ch.y - CHAR_H * k, ch.x + ASTRONAUT_HALF_W * k, ch.y];
      const front = items.filter((it) => it.occluder && it.base > ch.y && it.bbox[0] < cb[2] && it.bbox[2] > cb[0] && it.bbox[1] < cb[3] && it.bbox[3] > cb[1]);
      if (!front.length) continue;
      ctx.save();
      ctx.beginPath();
      for (const f of front) ctx.rect(f.bbox[0], f.bbox[1], f.bbox[2] - f.bbox[0], f.bbox[3] - f.bbox[1]);
      ctx.clip();
      ctx.globalAlpha = 0.32;
      ch.draw(ctx);
      ctx.restore();
    }

    for (const ov of overlays) ov(ctx);
    drawAmbientOver(ctx, geo, lmap, s, o.time, o.view, seedNum);
    this.drawMotes(ctx, o, s);
    this.drawPrompt(ctx, s, k, o.time);
    for (const f of o.floaters) {
      ctx.globalAlpha = Math.max(0, 1 - f.age / 1.2);
      ctx.font = `${Math.round(s * 0.36)}px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = Math.max(3, s * 0.09);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#2b2830';
      const fy = f.y * k - CHAR_H * k - s * (0.3 + f.age * 0.8);
      ctx.strokeText(f.text, f.x * k, fy);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x * k, fy);
      ctx.globalAlpha = 1;
    }
  }

  /** Draws visible floor chunks, building at most a few new ones per frame (plus one ring ahead of the view). */
  private drawFloor(ctx: Ctx, c: Cached, o: IllustratedOptions, s: number): void {
    const { geometry: g, logical } = this.session.map;
    const span = CHUNK * s;
    const cx0 = Math.max(0, Math.floor(o.view.x0 / span)), cy0 = Math.max(0, Math.floor(o.view.y0 / span));
    const cx1 = Math.min(Math.ceil(g.width / CHUNK) - 1, Math.floor(o.view.x1 / span));
    const cy1 = Math.min(Math.ceil(g.height / CHUNK) - 1, Math.floor(o.view.y1 / span));
    let budget = CHUNKS_PER_FRAME;
    const build = (x: number, y: number) => {
      const key = `${x},${y}`;
      let ch = c.chunks.get(key);
      if (!ch && budget > 0) {
        budget--;
        const canvas = document.createElement('canvas');
        const region = { x0: x * CHUNK, y0: y * CHUNK, x1: Math.min(g.width, (x + 1) * CHUNK), y1: Math.min(g.height, (y + 1) * CHUNK) };
        canvas.width = (region.x1 - region.x0) * s;
        canvas.height = (region.y1 - region.y0) * s;
        const cc = canvas.getContext('2d')!;
        cc.translate(-region.x0 * s, -region.y0 * s);
        paintFloor(cc, g, logical, s, region);
        ch = { canvas, used: o.time };
        c.chunks.set(key, ch);
      }
      return ch;
    };
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) {
      const ch = build(x, y);
      if (!ch) continue; // not built yet: space shows through for a frame or two
      ch.used = o.time;
      ctx.drawImage(ch.canvas, x * span, y * span);
    }
    // Spare budget: prepare the ring of chunks just outside the view so walking never reveals a gap.
    for (let y = cy0 - 1; y <= cy1 + 1 && budget > 0; y++) for (let x = cx0 - 1; x <= cx1 + 1 && budget > 0; x++) {
      if (x >= 0 && y >= 0 && x * CHUNK < g.width && y * CHUNK < g.height) build(x, y);
    }
    if (c.chunks.size > MAX_CHUNKS) {
      const oldest = [...c.chunks].sort((a, b) => a[1].used - b[1].used).slice(0, c.chunks.size - MAX_CHUNKS);
      for (const [key] of oldest) c.chunks.delete(key);
    }
  }

  private updateAnimation(o: IllustratedOptions, s: number): void {
    const sess = this.session;
    const k = s / CELL;
    const target = sess.moving ? 1 : 0;
    this.walkBlend += (target - this.walkBlend) * (1 - Math.exp(-12 * o.dt));
    if (sess.moving) this.walkPhase += o.dt * 9.5; // ~1.5 strides per second at walking speed
    // Rescue animations start when a new bit appears in the rescue mask.
    const newly = sess.run.rescued & ~this.lastRescued;
    for (let id = 0; newly >> id; id++) if (newly & (1 << id)) this.rescuedAt.set(id, o.time);
    this.lastRescued = sess.run.rescued;
    // Steam puffs from corridor vents, now and then.
    if (hash2(Math.floor(o.time * 2), 9, 1) > 0.93 && this.puffs.length < 12) {
      const g = sess.map.geometry;
      const i = Math.floor(hash2(Math.floor(o.time * 2), 7, 2) * g.corridors.length);
      const corr = g.corridors[i];
      if (corr) this.puffs.push({ x: (corr.rect.x + corr.rect.w * 0.5) * s, y: (corr.rect.y + corr.rect.h * 0.5) * s, age: 0 });
    }
    for (const p of this.puffs) p.age += o.dt;
    while (this.puffs.length && this.puffs[0]!.age > 2.4) this.puffs.shift();
    // Dust motes drifting in the light around the player.
    while (this.motes.length < 26) {
      const n = this.motes.length + Math.floor(o.time * 10);
      this.motes.push({
        x: sess.pos.x * k + (hash2(n, 1, 8) - 0.5) * s * 12, y: sess.pos.y * k + (hash2(n, 2, 8) - 0.5) * s * 8,
        vx: (hash2(n, 3, 8) - 0.5) * s * 0.12, vy: -s * (0.03 + hash2(n, 4, 8) * 0.06), life: 3 + hash2(n, 5, 8) * 4,
      });
    }
    for (const m of this.motes) { m.x += m.vx * o.dt; m.y += m.vy * o.dt; m.life -= o.dt; }
    for (let i = this.motes.length - 1; i >= 0; i--) if (this.motes[i]!.life <= 0) this.motes.splice(i, 1);
  }

  private drawSpace(ctx: Ctx, o: IllustratedOptions): void {
    const { x0, y0, x1, y1 } = o.view;
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, SPACE.top);
    g.addColorStop(1, SPACE.bottom);
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    drawSpaceDepth(ctx, o.view, o.time);
    const w = x1 - x0, h = y1 - y0;
    for (const st of this.stars) {
      // Gentle parallax: stars scroll at a fraction of the camera.
      const sx = x0 + ((st.x * 1600 - x0 * 0.15) % w + w) % w;
      const sy = y0 + ((st.y * 1200 - y0 * 0.15) % h + h) % h;
      ctx.globalAlpha = 0.45 + 0.4 * Math.sin(o.time * 0.8 + st.tw);
      ctx.fillStyle = SPACE.star;
      ctx.fillRect(sx, sy, st.r, st.r);
    }
    ctx.globalAlpha = 1;
  }

  private drawPuffs(ctx: Ctx, s: number): void {
    for (const p of this.puffs) {
      const a = Math.sin(Math.min(1, p.age / 2.4) * Math.PI) * 0.22;
      const r = s * (0.3 + p.age * 0.35);
      const g = ctx.createRadialGradient(p.x, p.y - p.age * s * 0.4, 0, p.x, p.y - p.age * s * 0.4, r);
      g.addColorStop(0, `rgba(235,240,245,${a})`);
      g.addColorStop(1, 'rgba(235,240,245,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y - p.age * s * 0.4, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  private drawMotes(ctx: Ctx, o: IllustratedOptions, s: number): void {
    ctx.fillStyle = '#fff6e0';
    for (const m of this.motes) {
      ctx.globalAlpha = Math.min(1, m.life) * 0.35 * (0.6 + 0.4 * Math.sin(o.time * 2 + m.x));
      ctx.fillRect(m.x, m.y, Math.max(1, s * 0.04), Math.max(1, s * 0.04));
    }
    ctx.globalAlpha = 1;
  }

  /** Rescue: a warm light column, an expanding ring at the feet and sparks rising with the astronaut. */
  private drawBeam(ctx: Ctx, x: number, y: number, s: number, t: number, time: number, part: 'column' | 'sparks'): void {
    const a = Math.sin(Math.min(1, t) * Math.PI);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (part === 'sparks') { this.drawSparks(ctx, x, y, s, t, a); ctx.restore(); return; }
    const w = s * (0.55 + 0.08 * Math.sin(time * 30));
    const col = ctx.createLinearGradient(x - w, 0, x + w, 0);
    col.addColorStop(0, 'rgba(255,190,110,0)');
    col.addColorStop(0.5, `rgba(255,214,150,${0.45 * a})`);
    col.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = col;
    ctx.fillRect(x - w, y - s * 4.2, w * 2, s * 4.4);
    const core = ctx.createLinearGradient(0, y - s * 4.2, 0, y);
    core.addColorStop(0, 'rgba(255,250,235,0)');
    core.addColorStop(1, `rgba(255,250,235,${0.5 * a})`);
    ctx.fillStyle = core;
    ctx.fillRect(x - w * 0.18, y - s * 4.2, w * 0.36, s * 4.2);
    ctx.restore();
  }

  private drawSparks(ctx: Ctx, x: number, y: number, s: number, t: number, a: number): void {
    // Ring on the floor.
    const rr = s * (0.3 + t * 1.2);
    ctx.strokeStyle = `rgba(255,214,150,${0.6 * (1 - t)})`;
    ctx.lineWidth = Math.max(1.5, s * 0.07 * (1 - t));
    ctx.beginPath(); ctx.ellipse(x, y, rr, rr * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 16; i++) {
      const ph = (t * 1.6 + hash2(i, 2, 5)) % 1;
      const sx = x + (hash2(i, 1, 5) - 0.5) * s * 1.1 * (1 - ph * 0.5);
      const sy = y - ph * s * 3.6;
      const r = s * (0.025 + 0.035 * hash2(i, 3, 5));
      ctx.fillStyle = `rgba(255,236,190,${0.8 * a * (1 - ph)})`;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  /** Pod launch console: pedestal with a sloped screen, a lever and a rotating amber beacon. */
  private drawConsole(ctx: Ctx, x: number, base: number, s: number, time: number): void {
    const w = s * 1.5, h = s * 0.9, d = s * 0.55;
    ctx.fillStyle = 'rgba(28,20,36,0.32)';
    ctx.beginPath(); ctx.ellipse(x + s * 0.15, base, w * 0.6, s * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    const g = ctx.createLinearGradient(0, base - h, 0, base);
    g.addColorStop(0, '#f4f5f7'); g.addColorStop(1, '#c3c9d1');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x - w / 2, base - h, w, h, s * 0.1); ctx.fill();
    ctx.strokeStyle = 'rgba(30,24,34,0.55)'; ctx.lineWidth = 1; ctx.stroke();
    // Hazard band and vents on the front.
    ctx.save();
    ctx.beginPath(); ctx.rect(x - w / 2, base - h * 0.3, w, h * 0.12); ctx.clip();
    ctx.fillStyle = '#2b2a2e'; ctx.fillRect(x - w / 2, base - h * 0.3, w, h * 0.12);
    ctx.fillStyle = '#e3a72f';
    for (let i = -2; i < 12; i++) ctx.fillRect(x - w / 2 + i * s * 0.18, base - h * 0.3, s * 0.08, h * 0.12);
    ctx.restore();
    ctx.fillStyle = 'rgba(30,30,36,0.35)';
    for (let i = 0; i < 3; i++) ctx.fillRect(x - w * 0.35, base - h * 0.75 + i * h * 0.12, w * 0.3, h * 0.05);
    // Sloped top: screen + lever.
    ctx.fillStyle = '#dde1e6';
    ctx.beginPath(); ctx.roundRect(x - w / 2, base - h - d, w, d + s * 0.05, s * 0.1); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#16262a';
    ctx.beginPath(); ctx.roundRect(x - w * 0.44, base - h - d * 0.86, w * 0.56, d * 0.72, s * 0.06); ctx.fill();
    const pulse = (Math.sin(time * 3) + 1) / 2;
    ctx.fillStyle = `rgba(255,170,80,${0.65 + 0.35 * pulse})`;
    ctx.font = `${Math.round(s * 0.17)}px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('LAUNCH', x - w * 0.16, base - h - d * 0.5);
    ctx.fillStyle = '#3a3f46';
    ctx.fillRect(x + w * 0.24, base - h - d * 0.75, s * 0.08, d * 0.55);
    ctx.fillStyle = `rgb(${210 + 45 * pulse}, ${70 + 30 * pulse}, 40)`;
    ctx.beginPath(); ctx.arc(x + w * 0.28, base - h - d * 0.8, s * 0.12, 0, Math.PI * 2); ctx.fill();
    // Rotating amber beacon on a short mast.
    const bx = x - w * 0.4, by = base - h - d - s * 0.25;
    ctx.fillStyle = '#4a4f57'; ctx.fillRect(bx - s * 0.04, by, s * 0.08, s * 0.25);
    ctx.fillStyle = '#e3a72f'; ctx.beginPath(); ctx.arc(bx, by, s * 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const ang = time * 4;
    const beam = ctx.createRadialGradient(bx, by, 0, bx, by, s * 1.2);
    beam.addColorStop(0, 'rgba(255,190,80,0.35)'); beam.addColorStop(1, 'rgba(255,190,80,0)');
    ctx.fillStyle = beam;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.arc(bx, by, s * 1.2, ang, ang + 0.6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  private drawPrompt(ctx: Ctx, s: number, k: number, time: number): void {
    const sess = this.session;
    if (!sess.prompt || sess.status !== 'playing') return;
    const g = sess.map.geometry;
    const pr = sess.prompt;
    const pod = pr.kind === 'pod';
    const a = pr.kind === 'pod' ? g.podConsole : g.astronauts[pr.astronaut]!;
    const ok = pr.kind === 'pod' || pr.affordable;
    // Target ring on the floor under whoever (or whatever) E acts on.
    const ringR = s * (pod ? 0.75 : 0.5) * (1 + 0.06 * Math.sin(time * 5));
    ctx.save();
    ctx.strokeStyle = ok ? 'rgba(227,167,47,0.9)' : 'rgba(214,69,69,0.9)';
    ctx.lineWidth = Math.max(2, s * 0.05);
    ctx.setLineDash([s * 0.16, s * 0.1]);
    ctx.lineDashOffset = -time * s * 0.4;
    ctx.beginPath(); ctx.ellipse(a.x * k, a.y * k + s * 0.05, ringR, ringR * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    // A keycap above the target, styled like the HUD's keys.
    const x = a.x * k, y = a.y * k - CHAR_H * k - s * (pod ? 1.05 : 0.42) + Math.sin(time * 4) * s * 0.04;
    const r = s * 0.25, lip = r * 0.28;
    const hw = ok ? r * 2.3 : r; // the Enter key is wide; the warning is a square key
    ctx.fillStyle = 'rgba(20,16,30,0.35)';
    ctx.beginPath(); ctx.roundRect(x - hw, y - r + lip * 1.6, hw * 2, r * 2, r * 0.3); ctx.fill();
    ctx.fillStyle = ok ? '#a54d10' : '#5a1f1f';
    ctx.beginPath(); ctx.roundRect(x - hw, y - r + lip, hw * 2, r * 2, r * 0.3); ctx.fill();
    ctx.fillStyle = ok ? '#e2701d' : '#d64545';
    ctx.beginPath(); ctx.roundRect(x - hw, y - r, hw * 2, r * 2, r * 0.3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x - hw * 0.8, y - r * 0.82, hw * 1.6, r * 0.18);
    ctx.fillStyle = '#fff8ec';
    ctx.font = `${Math.round(r * (ok ? 1.05 : 1.3))}px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ok ? 'Enter' : '!', x, y + r * 0.08);
  }
}

export { propHeight, CORRIDOR_THEME };
