// UI artwork drawn with the game's own painters, so menus and the HUD are made of the same
// world: real astronauts, the real ship as the menu backdrop, keycaps and a small icon set.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Dir } from '../game/physics';
import { GameSession } from '../game/session';
import { generateMap } from '../gen/generate';
import { drawAstronaut } from '../render/art/astronaut';
import { CREW_SUITS, PLAYER_SUIT, type Suit } from '../render/art/palette';
import { IllustratedRenderer } from '../render/art/scene';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, dt: number) => void;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A canvas that fills its CSS box at device resolution and draws once, or every frame if animated. */
/** `redrawKey`: when not animating, a change of this value repaints the canvas (e.g. a new selection). */
export function ArtCanvas({ draw, animate = false, className, label, redrawKey }: { draw: Draw; animate?: boolean; className?: string; label?: string; redrawKey?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    let raf = 0, last = performance.now(), t = 0, w = 0, h = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now; t += dt;
      const dpr = Math.min(2, devicePixelRatio || 1);
      const bw = c.clientWidth, bh = c.clientHeight;
      if (bw !== w || bh !== h) { w = bw; h = bh; c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * dpr)); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      drawRef.current(ctx, w, h, t, dt);
      if (animate && !reducedMotion()) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (!animate || reducedMotion()) raf = requestAnimationFrame(frame); }) : null;
    ro?.observe(c);
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); };
  }, [animate, redrawKey]);
  return <canvas ref={ref} className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

export const crewSuit = (id: number): Suit => CREW_SUITS[id % CREW_SUITS.length]!;

export interface AstronautArtProps {
  suit?: Suit;
  facing?: Dir;
  waving?: boolean;
  walking?: boolean;
  battery?: number | null;
  /** Astronaut height as a fraction of the canvas height. */
  scale?: number;
  animate?: boolean;
  className?: string;
  label?: string;
}

/** One astronaut, standing on the bottom of its box (the same painter the game uses). */
export function AstronautArt({ suit = PLAYER_SUIT, facing = 'down', waving = false, walking = false, battery = null, scale = 0.86, animate = true, className, label }: AstronautArtProps) {
  return (
    <ArtCanvas
      className={className}
      label={label}
      animate={animate}
      draw={(ctx, w, h, t) => {
        const k = (h * scale) / 27; // the astronaut is about 27 world units tall
        ctx.fillStyle = 'rgba(28,20,36,0.28)';
        ctx.beginPath(); ctx.ellipse(w / 2, h * 0.94, 6.5 * k, 2.2 * k, 0, 0, Math.PI * 2); ctx.fill();
        drawAstronaut(ctx, w / 2, h * 0.94, k, suit, { facing, walkPhase: t * 9, walkBlend: walking ? 1 : 0, time: t, waving, battery, lift: 0 });
      }}
    />
  );
}

/** The menu backdrop: a slow camera drift over a real generated ship, plus a floating astronaut. */
export function ShipBackdrop() {
  const scene = useRef<{ r: IllustratedRenderer; s: GameSession } | null>(null);
  return (
    <ArtCanvas
      className="ship-backdrop"
      animate
      draw={(ctx, w, h, t, dt) => {
        if (!scene.current) {
          const s = new GameSession(generateMap(424242n, 'normal'));
          scene.current = { r: new IllustratedRenderer(s), s };
        }
        const { r, s } = scene.current;
        const g = s.map.geometry;
        const cell = Math.max(34, Math.min(60, Math.round(Math.min(w / 22, h / 13))));
        // Drift over the rooms' bounding box on a slow Lissajous path.
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const rm of g.rooms) { x0 = Math.min(x0, rm.x); y0 = Math.min(y0, rm.y); x1 = Math.max(x1, rm.x + rm.w); y1 = Math.max(y1, rm.y + rm.h); }
        const cx = ((x0 + x1) / 2 + Math.sin(t * 0.035) * (x1 - x0) * 0.32) * cell;
        const cy = ((y0 + y1) / 2 + Math.sin(t * 0.05 + 1) * (y1 - y0) * 0.3) * cell;
        const ox = Math.round(w * 0.62 - cx), oy = Math.round(h / 2 - cy);
        ctx.save();
        ctx.translate(ox, oy);
        r.draw(ctx, { cellPx: cell, time: t, dt, alpha: 1, floaters: [], view: { x0: -ox, y0: -oy, x1: w - ox, y1: h - oy } });
        ctx.restore();
        // A floating astronaut hugging the last battery, lit by it.
        const fx = w * 0.74, fy = h * 0.56 + Math.sin(t * 0.9) * h * 0.015, fk = Math.min(h / 120, w / 110);
        ctx.save();
        ctx.translate(fx, fy); ctx.rotate(Math.sin(t * 0.5) * 0.08 - 0.12); ctx.translate(-fx, -fy);
        const glow = ctx.createRadialGradient(fx, fy - 14 * fk, 0, fx, fy - 14 * fk, 34 * fk);
        glow.addColorStop(0, 'rgba(255,199,102,0.32)'); glow.addColorStop(1, 'rgba(255,199,102,0)');
        ctx.fillStyle = glow; ctx.fillRect(fx - 40 * fk, fy - 50 * fk, 80 * fk, 80 * fk);
        drawAstronaut(ctx, fx, fy, fk, PLAYER_SUIT, { facing: 'down', walkPhase: 0, walkBlend: 0, time: t, waving: false, battery: 0.12 + 0.05 * Math.sin(t * 3), lift: 0 });
        ctx.restore();
      }}
    />
  );
}

/** A keyboard key, drawn like the ship's console buttons. */
export function Keycap({ children, wide = false, tone = 'ivory', label }: { children: ReactNode; wide?: boolean; tone?: 'ivory' | 'orange' | 'dark'; label?: string }) {
  return <kbd className={`keycap ${tone}${wide ? ' wide' : ''}`} aria-label={label}>{children}</kbd>;
}

/** Arrow glyphs for keycaps (text arrows render inconsistently across fonts). */
export function Arrow({ dir }: { dir: Dir }) {
  const rot = { up: 0, right: 90, down: 180, left: 270 }[dir];
  return (
    <svg className="arrow-glyph" viewBox="0 0 10 10" aria-hidden="true" style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M5 1.5 L8.6 6.4 H6.2 V8.6 H3.8 V6.4 H1.4 Z" fill="currentColor" />
    </svg>
  );
}

export type IconName = 'door' | 'corridor' | 'rescue' | 'pod' | 'bolt' | 'warning' | 'check' | 'star' | 'battery' | 'sound' | 'muted' | 'restart' | 'play' | 'pause' | 'prev' | 'next' | 'first' | 'route' | 'chart' | 'split';

/** A small, consistent icon set: 24-unit grid, 2-unit strokes, rounded joins. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const body: Record<IconName, ReactNode> = {
    door: <><path {...p} d="M5 21V5.5L12 3l7 2.5V21" /><path {...p} d="M9 21V9h6v12" /><path {...p} d="M3 21h18" /></>,
    corridor: <><path {...p} d="M3 8h18M3 16h18" /><path {...p} d="M7 12h2M11 12h2M15 12h2" /></>,
    rescue: <><circle {...p} cx="12" cy="9" r="5.5" /><path {...p} d="M9.2 8.6h5.6" /><path {...p} d="M6 21c.8-3 3.2-5 6-5s5.2 2 6 5" /></>,
    pod: <><path {...p} d="M12 2.5c3.6 2.6 5 6.4 5 10.5v4H7v-4c0-4.1 1.4-7.9 5-10.5z" /><circle {...p} cx="12" cy="10" r="2" /><path {...p} d="M9.5 20.5L12 18l2.5 2.5" /></>,
    bolt: <path d="M13.5 2 5 13.5h6L9.8 22 19 10h-6.2z" fill="currentColor" />,
    warning: <><path {...p} d="M12 3 2.5 20h19z" /><path {...p} d="M12 9.5v5" /><circle cx="12" cy="17.4" r="1.2" fill="currentColor" /></>,
    check: <path {...p} strokeWidth={3} d="M5 12.5l4.5 4.5L19 7" />,
    star: <path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="currentColor" />,
    battery: <><rect {...p} x="2.5" y="7" width="17" height="10" rx="1.5" /><path {...p} d="M21.5 10.5v3" /></>,
    sound: <><path {...p} d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path {...p} d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.4a8 8 0 0 1 0 11.2" /></>,
    muted: <><path {...p} d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path {...p} d="M16 9.5l5 5M21 9.5l-5 5" /></>,
    // Circular arrow: three-quarter ring with its arrowhead at the top (restart / replay from the start).
    restart: <><path {...p} d="M19.6 13.4A7.8 7.8 0 1 1 16.6 5.6" /><path {...p} d="M17.4 2.2l-.5 3.7-3.7-.4" /></>,
    play: <path d="M7.5 4.6v14.8L19.6 12z" fill="currentColor" stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" />,
    pause: <><rect x="6" y="4.8" width="4.2" height="14.4" rx="1.1" fill="currentColor" /><rect x="13.8" y="4.8" width="4.2" height="14.4" rx="1.1" fill="currentColor" /></>,
    prev: <><path d="M16.8 5.2v13.6L7.2 12z" fill="currentColor" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" /></>,
    next: <><path d="M7.2 5.2v13.6L16.8 12z" fill="currentColor" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" /></>,
    first: <><path {...p} d="M5.5 5v14" /><path d="M18.5 5.2v13.6L8.8 12z" fill="currentColor" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" /></>,
    route: <><circle {...p} cx="5.5" cy="18.5" r="2.3" /><circle {...p} cx="18.5" cy="5.5" r="2.3" /><path {...p} d="M7.8 18.5H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7.2" /></>,
    chart: <><path {...p} d="M3.5 3.5v17h17" /><path {...p} d="M7 15l4-5 3.5 3L20 6.5" /></>,
    split: <><path {...p} d="M12 21v-7M12 14 6 6.5M12 14l6-7.5" /><path {...p} d="M6 10.5V6.5h4M18 10.5V6.5h-4" /></>,
  };
  return <svg className={`icon ${className ?? ''}`} viewBox="0 0 24 24" aria-hidden="true">{body[name]}</svg>;
}

/** A crew helmet badge in an astronaut's suit colour (used by the HUD and result screens). */
export function Helmet({ suit, saved, className }: { suit: Suit; saved: boolean; className?: string }) {
  return (
    <svg className={`helmet ${saved ? 'saved' : 'aboard'} ${className ?? ''}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2.5 23.5 4 18.6h16l1.5 4.9z" fill={saved ? suit.body : '#5a5560'} stroke="#2b2830" strokeWidth="1.2" strokeLinejoin="round" />
      <rect x="7" y="15.6" width="10" height="3" rx="1.4" fill={saved ? '#c5cad0' : '#77737d'} stroke="#2b2830" strokeWidth="1" />
      <path d="M3.6 16.2V8.4C3.6 4.5 7.2 2.2 12 2.2s8.4 2.3 8.4 6.2v7.8z" fill={saved ? '#f1eee8' : '#6d6971'} stroke="#2b2830" strokeWidth="1.3" strokeLinejoin="round" />
      <rect x="10.9" y="2.4" width="2.2" height="4.4" fill={saved ? suit.body : '#5a5560'} />
      <path d="M6.2 6.6h11.6l-1.3 6.6L12 15.4l-4.5-2.2z" fill={saved ? suit.visorDark : '#3a3740'} stroke="#2b2830" strokeWidth="1" strokeLinejoin="round" />
      <path d="M6.4 6.8h11.2l-.35 1.8H6.75z" fill={saved ? suit.visorLight : '#4b4752'} />
    </svg>
  );
}

/** Run start: the airlock doors part to reveal the ship (one orchestrated moment, then gone). */
export function Airlock() {
  const [done, setDone] = useState(false);
  if (done) return null;
  return (
    <div className="airlock" aria-hidden="true" onAnimationEnd={(e) => { if (e.target === e.currentTarget.lastElementChild) setDone(true); }}>
      <div className="airlock-door left" />
      <div className="airlock-door right" />
    </div>
  );
}
