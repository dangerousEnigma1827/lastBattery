// The crew suit, drawn in code at real scale (docs/world-scale.md): ~1.55 m tall. Feet at (0, 0);
// "up" is negative y; 1 unit = 1/16 m.
//
// An industrial hard suit, not a cartoon crewmate: a chamfered helmet shell with a tall shield
// faceplate, gold sun-visor band and temple lamps on a metal neck ring; a hard upper torso with
// shoulder bearings, a chest control module and harness; a tall life-support pack (oxygen
// cylinders, antenna, hose to the chest) whose cells show the player's real battery; segmented
// limbs with joints, gloves and magnetic boots. Crew wear light suits with coloured division plates.

import type { Dir } from '../../game/physics';
import { mix, PLAYER_SUIT, type Suit } from './palette';

export interface AstronautPose {
  readonly facing: Dir;
  /** Walk cycle phase in radians (advances with distance walked). */
  readonly walkPhase: number;
  /** 0 = standing, 1 = full walk (blended for smooth start/stop). */
  readonly walkBlend: number;
  /** Seconds, for breathing and small idle motion. */
  readonly time: number;
  /** Stranded crew signal for help (raised arm, flashing beacon). */
  readonly waving: boolean;
  /** Battery fraction shown on the life-support pack (null = plain pack). */
  readonly battery: number | null;
  /** Extra lift (world units) for the rescue beam. */
  readonly lift: number;
}

/** Overall height in world units (top of helmet). */
export const ASTRONAUT_HEIGHT = 25;
/** Half width for bounding boxes (shoulder plates included). */
export const ASTRONAUT_HALF_W = 6.6;

type Ctx = CanvasRenderingContext2D;
const INK = '#26222b';
const METAL = '#8d939b';
const METAL_LT = '#c5cad0';
const DARK = '#3a3d44';
const BOOT = '#3d3a42';
const SOLE = '#24222a';

interface Look {
  base: string; baseShade: string; plate: string; plateShade: string; stripe: string;
  visorLight: string; visorDark: string; crew: boolean;
}
function look(suit: Suit): Look {
  const crew = suit.body !== PLAYER_SUIT.body;
  return crew
    ? { base: mix(suit.body, '#e1e4e7', 0.66), baseShade: mix(suit.shade, '#a9aeb4', 0.65), plate: suit.body, plateShade: suit.shade, stripe: suit.body, visorLight: suit.visorLight, visorDark: suit.visorDark, crew }
    : { base: suit.body, baseShade: suit.shade, plate: '#9aa0a8', plateShade: '#6f757d', stripe: suit.accent, visorLight: suit.visorLight, visorDark: suit.visorDark, crew };
}

function poly(ctx: Ctx, pts: readonly (readonly [number, number])[]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}
function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number | number[]) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function fs(ctx: Ctx, fill: string | CanvasGradient, lw = 0.5) { ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = INK; ctx.stroke(); }
function vgrad(ctx: Ctx, a: string, b: string, y0: number, y1: number) { const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; }
function hgrad(ctx: Ctx, a: string, b: string, x0: number, x1: number) { const g = ctx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, a); g.addColorStop(1, b); return g; }

/** Contact shadow under a character (drawn on the floor, before anything stands on it). */
export function drawCharacterShadow(ctx: Ctx, x: number, y: number, k: number, scale = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  const g = ctx.createRadialGradient(0.8, 0.4, 0, 0.8, 0.4, 6.2 * scale);
  g.addColorStop(0, 'rgba(24,16,30,0.45)');
  g.addColorStop(1, 'rgba(24,16,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0.8, 0.4, 6.2 * scale, 2.2 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function batteryCells(ctx: Ctx, x: number, y: number, w: number, h: number, frac: number, time: number) {
  const n = 4;
  const lit = Math.ceil(frac * n - 1e-9);
  const low = frac <= 0.25;
  ctx.fillStyle = '#1b1e22';
  rr(ctx, x, y, w, h, 0.4); ctx.fill();
  const gap = 0.3, cw = (w - gap * (n + 1)) / n;
  for (let i = 0; i < n; i++) {
    const on = i < lit;
    const blink = low && on && Math.sin(time * 6) > 0;
    ctx.fillStyle = on ? (low ? (blink ? '#ff8a6b' : '#c9432e') : '#7fe08a') : '#353a41';
    ctx.fillRect(x + gap + i * (cw + gap), y + gap, cw, h - 2 * gap);
  }
}

/** A segmented limb: upper segment, joint ring, lower segment, glove/boot cap. */
function limb(ctx: Ctx, L: Look, px: number, py: number, a1: number, a2: number, len1: number, len2: number, w: number, cap: string, capLen: number, far: boolean) {
  const base = far ? L.baseShade : L.base;
  ctx.save();
  ctx.translate(px, py); ctx.rotate(a1);
  rr(ctx, -w / 2, -0.4, w, len1 + 0.6, w * 0.45); fs(ctx, hgrad(ctx, base, L.baseShade, -w / 2, w / 2));
  ctx.translate(0, len1); ctx.rotate(a2);
  rr(ctx, -w * 0.46, 0, w * 0.92, len2, w * 0.4); fs(ctx, hgrad(ctx, base, L.baseShade, -w / 2, w / 2));
  // Joint ring (elbow / knee), a darker bearing.
  ctx.fillStyle = far ? '#5f646b' : METAL; rr(ctx, -w * 0.58, -0.55, w * 1.16, 1.1, 0.5); ctx.fill();
  ctx.lineWidth = 0.35; ctx.strokeStyle = INK; ctx.stroke();
  // Cap: glove or boot.
  ctx.fillStyle = cap; rr(ctx, -w * 0.55, len2 - capLen * 0.2, w * 1.1, capLen, 0.7); ctx.fill(); ctx.lineWidth = 0.45; ctx.stroke();
  ctx.restore();
}

/** Boots are drawn flat on the floor (they don't rotate with the leg in the front view). */
function boot(ctx: Ctx, x: number, y: number, w: number) {
  rr(ctx, x - w / 2, y - 2.3, w, 2.3, [0.9, 0.9, 0.5, 0.5]); fs(ctx, BOOT, 0.45);
  ctx.fillStyle = SOLE; ctx.fillRect(x - w / 2, y - 0.7, w, 0.7);
  ctx.fillStyle = '#e3a72f'; ctx.fillRect(x - w / 2 + 0.3, y - 1.9, w - 0.6, 0.35);
}

/** The helmet: chamfered shell, shield faceplate (front/side) or rear vents (back), lamps, neck ring. */
function helmet(ctx: Ctx, L: Look, cx: number, cy: number, view: 'front' | 'back' | 'side', time: number, distress: boolean) {
  const w = 8.6, h = 5.6, top = cy - h * 0.55;
  // Neck ring first (the helmet sits on it).
  ctx.beginPath(); ctx.ellipse(cx, cy + h * 0.48, view === 'side' ? 2.6 : 3.3, 1.05, 0, 0, Math.PI * 2);
  fs(ctx, vgrad(ctx, METAL_LT, METAL, cy + h * 0.3, cy + h * 0.65), 0.45);
  const sw = view === 'side' ? 7.6 : w;
  rr(ctx, cx - sw / 2, top, sw, h, [3.4, 3.4, 1.4, 1.4]);
  fs(ctx, vgrad(ctx, '#ffffff', L.base, top, top + h * 0.7));
  // Division stripe over the crown.
  ctx.save(); rr(ctx, cx - sw / 2, top, sw, h, [3.4, 3.4, 1.4, 1.4]); ctx.clip();
  ctx.fillStyle = L.stripe; ctx.fillRect(view === 'side' ? cx - 3.6 : cx - 0.7, top - 1, view === 'side' ? 7.2 : 1.4, view === 'side' ? 1.1 : h * 0.42);
  ctx.fillStyle = 'rgba(0,0,0,0.13)'; ctx.fillRect(cx - sw / 2, top + h - 1.1, sw, 1.1);
  ctx.restore();
  // Temple lamps (warm; red when signalling distress).
  const lampOn = !distress || Math.sin(time * 5) > 0;
  const lampColor = distress ? (lampOn ? '#ff6b5b' : '#7a2a22') : '#ffe7a8';
  const lamps: [number, number][] = view === 'side' ? [[cx + 2.4, top + 1.5]] : view === 'front' ? [[cx - sw / 2 - 0.2, top + 1.8], [cx + sw / 2 + 0.2, top + 1.8]] : [];
  for (const [lx, ly] of lamps) {
    rr(ctx, lx - 0.8, ly - 0.7, 1.6, 1.4, 0.4); fs(ctx, DARK, 0.35);
    ctx.fillStyle = lampColor; ctx.beginPath(); ctx.arc(lx, ly, 0.45, 0, Math.PI * 2); ctx.fill();
    if (lampOn && distress) {
      const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 3.4);
      g.addColorStop(0, 'rgba(255,107,91,0.45)'); g.addColorStop(1, 'rgba(255,107,91,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, 3.4, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (view === 'back') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let i = 0; i < 3; i++) ctx.fillRect(cx - 2.2, top + 2.2 + i * 0.9, 4.4, 0.45);
    return;
  }
  // Faceplate: a tall shield, wider at the brow, with the gold sun-visor band and a glint.
  const fp: [number, number][] = view === 'front'
    ? [[cx - 3.3, top + 1.0], [cx + 3.3, top + 1.0], [cx + 2.6, top + h - 0.9], [cx, top + h - 0.3], [cx - 2.6, top + h - 0.9]]
    : [[cx + 0.4, top + 1.0], [cx + 3.9, top + 1.3], [cx + 3.5, top + h - 0.8], [cx + 1.3, top + h - 0.5]];
  poly(ctx, fp);
  const g = ctx.createLinearGradient(cx, top + 1, cx + 2, top + h);
  g.addColorStop(0, L.visorLight); g.addColorStop(1, L.visorDark);
  fs(ctx, g, 0.5);
  ctx.save(); poly(ctx, fp); ctx.clip();
  ctx.fillStyle = L.crew ? 'rgba(150,170,185,0.55)' : 'rgba(200,140,40,0.55)';
  ctx.fillRect(cx - 4, top + 0.8, 9, 1.35); // sun visor band
  const s = (Math.sin(time * 0.6) + 1) / 2;
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath(); ctx.moveTo(cx - 2 + s, top + 2.4); ctx.lineTo(cx - 0.9 + s, top + 2.4); ctx.lineTo(cx - 2.3 + s, top + 4.6); ctx.lineTo(cx - 3.1 + s, top + 4.6); ctx.fill();
  ctx.restore();
}

/** Life-support pack seen from the back: cylinders, vents, battery cells, antenna and its beacon. */
function packBack(ctx: Ctx, L: Look, y0: number, p: AstronautPose) {
  // Oxygen cylinder tops above the shoulders.
  for (const x of [-3.1, 3.1]) {
    rr(ctx, x - 1.25, y0 - 2.6, 2.5, 4, 1.2); fs(ctx, vgrad(ctx, METAL_LT, METAL, y0 - 2.6, y0 + 1.4), 0.45);
    ctx.fillStyle = '#d64545'; ctx.fillRect(x - 1.25, y0 - 1.1, 2.5, 0.5);
  }
  rr(ctx, -4.6, y0, 9.2, 10.2, [1.6, 1.6, 1.2, 1.2]); fs(ctx, vgrad(ctx, L.base, L.baseShade, y0, y0 + 10));
  ctx.fillStyle = L.stripe; ctx.fillRect(-4.6, y0 + 1.2, 9.2, 0.8);
  if (p.battery !== null) batteryCells(ctx, -3.4, y0 + 3, 6.8, 3, p.battery, p.time);
  else { rr(ctx, -3.4, y0 + 3, 6.8, 3, 0.4); ctx.fillStyle = '#4a4f57'; ctx.fill(); }
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let i = 0; i < 4; i++) ctx.fillRect(-3.2 + i * 1.8, y0 + 7, 1, 2.2);
  antenna(ctx, 3.8, y0 - 1.5, p);
}

function antenna(ctx: Ctx, x: number, y: number, p: AstronautPose) {
  ctx.strokeStyle = DARK; ctx.lineWidth = 0.45;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 0.4, y - 4.2); ctx.stroke();
  const on = p.waving ? Math.sin(p.time * 5) > 0 : Math.sin(p.time * 1.7) > 0.85;
  ctx.fillStyle = on ? (p.waving ? '#ff6b5b' : '#7fe08a') : '#3a3d44';
  ctx.beginPath(); ctx.arc(x + 0.4, y - 4.4, 0.6, 0, Math.PI * 2); ctx.fill();
  if (on && p.waving) {
    const g = ctx.createRadialGradient(x + 0.4, y - 4.4, 0, x + 0.4, y - 4.4, 4.5);
    g.addColorStop(0, 'rgba(255,107,91,0.5)'); g.addColorStop(1, 'rgba(255,107,91,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x + 0.4, y - 4.4, 4.5, 0, Math.PI * 2); ctx.fill();
  }
}

/** Draws the crew member with feet at screen (x, y), scaled by k (screen px per world unit). */
export function drawAstronaut(ctx: Ctx, x: number, y: number, k: number, suit: Suit, p: AstronautPose): void {
  const L = look(suit);
  const w = p.walkBlend;
  const stride = Math.sin(p.walkPhase);
  const bob = -Math.abs(Math.cos(p.walkPhase)) * 0.6 * w;
  const breathe = Math.sin(p.time * 2.1) * 0.22 * (1 - w);
  const headTurn = Math.sin(p.time * 0.45 + 1.3) * 0.05 * (1 - w);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.translate(0, -p.lift);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (p.facing === 'left') ctx.scale(-1, 1);
  const view = p.facing === 'down' ? 'front' : p.facing === 'up' ? 'back' : 'side';
  // Proportions: boots 2.3, legs 8.5 (thigh 4.3 + shin 4.2), torso 8, helmet 5.6 on a neck ring.
  const hip = -10.6 + bob;
  const sh = -18.4 + bob + breathe; // shoulder line
  const hy = sh - 3.4;              // helmet centre
  const raise = -(Math.PI - 0.55) + Math.sin(p.time * 6.5) * 0.35; // distress: arm up, waving

  if (view !== 'side') {
    const front = view === 'front';
    // Pack behind the shoulders (front view: its top shows on either side of the helmet).
    if (front) for (const s of [-1, 1]) {
      rr(ctx, s * 4.2 - 1.3, sh - 3.2, 2.6, 4.4, 1); fs(ctx, vgrad(ctx, L.baseShade, '#7d828a', sh - 3, sh + 1), 0.45);
    }
    if (front) antenna(ctx, 4.6, sh - 2.2, p);
    // Legs (alternate lift) and boots.
    for (const s of [-1, 1]) {
      const lift = Math.max(0, stride * s) * 1.6 * w;
      const knee = lift * 0.35;
      limb(ctx, L, s * 1.9, hip - lift * 0.2, 0, knee * 0.2, 4.3, 4.6 - lift * 0.6, 3.0, L.baseShade, 0.01, false);
      ctx.fillStyle = L.plate; rr(ctx, s * 1.9 - 1.3, hip + 3.6 - lift * 0.6, 2.6, 1.6, 0.6); ctx.fill(); ctx.lineWidth = 0.35; ctx.strokeStyle = INK; ctx.stroke(); // knee plate
      boot(ctx, s * 1.95, -lift, 3.5);
    }
    // Waist ring.
    rr(ctx, -4, hip - 1.1, 8, 1.6, 0.6); fs(ctx, vgrad(ctx, METAL_LT, METAL, hip - 1.1, hip + 0.5), 0.45);
    // Arms behind the torso edges.
    const swing = stride * 0.34 * w;
    limb(ctx, L, -4.9, sh + 1.0, 0.1 + swing, -0.12, 3.8, 3.6, 2.2, DARK, 1.6, false);
    limb(ctx, L, 4.9, sh + 1.0, p.waving ? raise : -0.1 - swing, p.waving ? 0.4 : 0.12, 3.8, 3.6, 2.2, DARK, 1.6, false);
    // Hard upper torso: a chamfered trapezoid.
    poly(ctx, [[-4.9, sh + 0.2], [4.9, sh + 0.2], [5.2, sh + 1.6], [3.8, hip - 0.6], [-3.8, hip - 0.6], [-5.2, sh + 1.6]]);
    fs(ctx, vgrad(ctx, L.base, L.baseShade, sh, hip));
    if (front) {
      // Harness straps, chest control module, hose to the pack.
      ctx.strokeStyle = 'rgba(40,36,46,0.45)'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(-2.9, sh + 0.4); ctx.lineTo(-2.2, hip - 0.8); ctx.moveTo(2.9, sh + 0.4); ctx.lineTo(2.2, hip - 0.8); ctx.stroke();
      rr(ctx, -2.3, sh + 2.2, 4.6, 3.1, 0.6); fs(ctx, DARK, 0.4);
      ctx.fillStyle = '#132a2f'; ctx.fillRect(-1.8, sh + 2.6, 2.4, 1.5);
      ctx.fillStyle = L.crew ? '#9fd8c6' : '#ffc766'; ctx.fillRect(-1.6, sh + 3.1, 2 * (0.6 + 0.4 * Math.sin(p.time * 1.3)), 0.4);
      const led = p.waving ? Math.sin(p.time * 5) > 0 : Math.sin(p.time * 2.6) > 0;
      ctx.fillStyle = led ? (p.waving ? '#ff6b5b' : '#7fe08a') : '#2b3a2e';
      ctx.beginPath(); ctx.arc(1.4, sh + 3.0, 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = METAL_LT; ctx.beginPath(); ctx.arc(1.4, sh + 4.4, 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#5f646b'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(-2.3, sh + 3.6); ctx.quadraticCurveTo(-4.4, sh + 4.4, -4.3, sh + 1.4); ctx.stroke();
      ctx.fillStyle = L.stripe; ctx.fillRect(-3.9, hip - 2.6, 7.8, 0.8);
    } else {
      packBack(ctx, L, sh - 1.2, p);
    }
    // Shoulder bearing plates (division colour on crew suits).
    for (const s of [-1, 1]) {
      rr(ctx, s * 4.9 - 1.7, sh - 0.6, 3.4, 2.6, 1.1); fs(ctx, vgrad(ctx, L.plate, L.plateShade, sh - 0.6, sh + 2), 0.45);
    }
    ctx.save(); ctx.translate(0, hy); ctx.rotate(headTurn); ctx.translate(0, -hy);
    helmet(ctx, L, 0, hy, view, p.time, p.waving);
    ctx.restore();
  } else {
    // Side view (facing right; left is mirrored): deep pack behind, slight lean while walking.
    const lean = 0.06 * w;
    const legA = stride * 0.38 * w;
    const kneeBend = (s: number) => Math.max(0, Math.sin(p.walkPhase + (s > 0 ? 0 : Math.PI) + 0.9)) * 0.45 * w;
    // Far leg, far arm (darker), then the pack, torso, near leg, near arm.
    limb(ctx, L, -0.3, hip, -legA, kneeBend(-1), 4.3, 4.4, 2.9, BOOT, 2.0, true);
    const armA = -stride * 0.45 * w;
    limb(ctx, L, 0.2, sh + 1.0, p.waving ? 0.25 : -armA, -0.25, 3.8, 3.6, 2.1, '#2f3238', 1.6, true);
    ctx.save(); ctx.translate(0, hip); ctx.rotate(lean); ctx.translate(0, -hip);
    // Pack: a deep box with a cylinder and the battery cells on its outer face.
    rr(ctx, -6.4, sh - 2.4, 3.8, 10.2, [1.4, 0.6, 0.6, 1.2]); fs(ctx, vgrad(ctx, L.base, L.baseShade, sh - 2.4, sh + 8));
    rr(ctx, -6.9, sh - 3.0, 2.0, 7.6, 1); fs(ctx, hgrad(ctx, METAL, METAL_LT, -6.9, -4.9), 0.45);
    ctx.fillStyle = '#d64545'; ctx.fillRect(-6.9, sh - 1.8, 2.0, 0.5);
    if (p.battery !== null) batteryCells(ctx, -6.0, sh + 3.0, 3.0, 2.0, p.battery, p.time);
    antenna(ctx, -5.6, sh - 2.4, p);
    // Torso (profile): chest bulges forward with the control module.
    poly(ctx, [[-2.8, sh], [2.4, sh], [3.4, sh + 2.8], [2.6, hip - 0.6], [-2.6, hip - 0.6], [-3.0, sh + 2]]);
    fs(ctx, vgrad(ctx, L.base, L.baseShade, sh, hip));
    rr(ctx, 2.0, sh + 2.0, 2.0, 3.0, 0.5); fs(ctx, DARK, 0.4);
    ctx.fillStyle = Math.sin(p.time * 2.6) > 0 ? '#7fe08a' : '#2b3a2e'; ctx.beginPath(); ctx.arc(3.2, sh + 2.8, 0.38, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#5f646b'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(2.2, sh + 4.6); ctx.quadraticCurveTo(-1.5, sh + 6.4, -2.9, sh + 2.6); ctx.stroke();
    ctx.fillStyle = L.stripe; ctx.fillRect(-2.6, hip - 2.6, 5.2, 0.8);
    rr(ctx, -2.8, hip - 1.1, 5.6, 1.6, 0.6); fs(ctx, vgrad(ctx, METAL_LT, METAL, hip - 1.1, hip + 0.5), 0.45);
    ctx.save(); ctx.translate(0.2, hy); ctx.rotate(headTurn); ctx.translate(-0.2, -hy);
    helmet(ctx, L, 0.2, hy, 'side', p.time, p.waving);
    ctx.restore();
    rr(ctx, -1.6, sh - 0.6, 3.4, 2.7, 1.1); fs(ctx, vgrad(ctx, L.plate, L.plateShade, sh - 0.6, sh + 2.1), 0.45);
    ctx.restore();
    limb(ctx, L, 0.3, hip, legA, kneeBend(1), 4.3, 4.4, 3.0, BOOT, 2.0, false);
    ctx.fillStyle = L.plate; ctx.save(); ctx.translate(0.3, hip); ctx.rotate(legA); rr(ctx, 0.2, 3.4, 1.7, 2, 0.6); ctx.fill(); ctx.lineWidth = 0.35; ctx.strokeStyle = INK; ctx.stroke(); ctx.restore();
    limb(ctx, L, 0.3, sh + 1.0, p.waving ? raise : armA, p.waving ? 0.4 : -0.25, 3.8, 3.6, 2.2, DARK, 1.6, false);
  }
  ctx.restore();
}
