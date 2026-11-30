import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { audio } from '../audio/engine';
import { adjacency, bfsDistances } from '../core/graph';
import { roomLabel } from '../game/hud';
import type { GameSession } from '../game/session';
import type { GeneratedMap } from '../gen/generate';
import { PLAYER_SUIT, themeFor } from '../render/art/palette';
import { Arrow, ArtCanvas, crewSuit, Helmet, Icon, Keycap } from './art';
import { Btn } from './screens';
import { saveablePerRoom } from '../core/dpTrace';
import { CHART, drawChartBase, drawChip, drawCrewMarker, drawPlayerMarker, drawPodMarker, drawRoomLabels, type CrewStatus, fitChart, roomAtChart, roomInDirection, toChart, type ChartFrame } from './shipChart';
import { useModal } from './useModal';

const MAX_ZOOM = 2.5;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A cached plan for one map at one size (the base only changes when the canvas is resized). */
export function useChartBase(m: GeneratedMap) {
  const cache = useRef<{ key: string; canvas: HTMLCanvasElement; frame: ChartFrame } | null>(null);
  /** zoom 1 = whole ship; above 1 the plan is re-rendered sharp at that scale (panning is a translate). */
  return (w: number, h: number, zoom = 1) => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const key = `${m.seedCode}|${w}x${h}|${dpr}|${zoom}`;
    if (cache.current?.key !== key) {
      const frame: ChartFrame = fitChart(m, w * zoom, h * zoom, 18 * zoom);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(frame.w * dpr)); canvas.height = Math.max(1, Math.round(frame.h * dpr));
      const c = canvas.getContext('2d')!;
      c.scale(dpr, dpr);
      drawChartBase(c, m, frame);
      cache.current = { key, canvas, frame };
    }
    return cache.current;
  };
}

const statusCache = new WeakMap<GameSession, { key: string; status: CrewStatus[] }>();
/**
 * Each crew member: rescued, aboard (can still be saved on some route that reaches the pod), or out
 * of reach. Exact per room from the DP (crew in one room are interchangeable, so what matters is how
 * many per room can still be saved; the lowest ids are shown as the saveable ones).
 */
export function crewStatus(s: GameSession): CrewStatus[] {
  const key = `${s.run.room}|${s.run.rescued}|${s.run.battery}|${s.run.escaped}`;
  const c = statusCache.get(s);
  if (c && c.key === key) return c.status;
  const m = s.map.logical;
  const saveable = saveablePerRoom(m, s.run);
  const status: CrewStatus[] = m.astronauts.map(() => 'aboard');
  m.rooms.forEach((r) => {
    const here = m.astronauts.filter((a) => a.room === r.id);
    let free = saveable[r.id]! - here.filter((a) => s.run.rescued & (1 << a.id)).length;
    for (const a of here) {
      if (s.run.rescued & (1 << a.id)) status[a.id] = 'rescued';
      else status[a.id] = free-- > 0 ? 'aboard' : 'lost';
    }
  });
  statusCache.set(s, { key, status });
  return status;
}

export interface MapFacts {
  /** The room you're in for battery purposes (last room entered). */
  readonly from: number;
  readonly inCorridor: boolean;
  /** Room entries from `from` to every room. */
  readonly dist: Int32Array;
  /** Room entries from every room to the pod. */
  readonly toPod: Int32Array;
  /** Unrescued crew per room. */
  readonly aboard: number[];
  readonly visited: Set<number>;
}

/** Everything the map shows, read from the session (rules state and geometry only). */
export function mapFacts(s: GameSession): MapFacts {
  const m = s.map.logical;
  const adj = adjacency(m);
  const aboard = m.rooms.map(() => 0);
  m.astronauts.forEach((a) => { if (!(s.run.rescued & (1 << a.id))) aboard[a.room]!++; });
  const visited = new Set<number>([m.start]);
  for (const a of s.actions) if (a.kind === 'enter') visited.add(a.to);
  return {
    from: s.run.room, inCorridor: s.zoneAt(s.pos) < 0,
    dist: bfsDistances(adj, s.run.room), toPod: bfsDistances(adj, m.pod), aboard, visited,
  };
}

const entries = (n: number) => `${n} room ${n === 1 ? 'entry' : 'entries'}`;

/** One line describing a room on the map, built from the rules' distances. */
export function roomCaption(m: GeneratedMap, f: MapFacts, room: number): { title: string; lines: string[] } {
  const title = roomLabel(m.logical.rooms[room]!.type);
  const lines: string[] = [];
  const n = f.aboard[room]!;
  lines.push(n ? `${n} ${n === 1 ? 'astronaut' : 'astronauts'} aboard` : 'No one left aboard');
  if (room === f.from) lines.push(f.inCorridor ? 'You came from here: walking back in is free' : 'You are here');
  else lines.push(`${entries(f.dist[room]!)} from you`);
  if (room === m.logical.pod) lines.push('Launch from the console here: free');
  else lines.push(`${entries(f.toPod[room]!)} to the escape pod`);
  return { title, lines };
}

export function ShipMap({ session, onClose }: { session: GameSession; onClose(): void }) {
  const ref = useModal<HTMLDivElement>(onClose);
  const titleId = useId();
  const m = session.map;
  const facts = useMemo(() => mapFacts(session), [session]);
  const [selected, setSelected] = useState(facts.from);
  const [zoom, setZoom] = useState(1);
  // Smoothed view centre (follows the selected room when zoomed in).
  const view = useRef({ cx: 0, cy: 0, init: false });
  const base = useChartBase(m);
  const frameRef = useRef<ChartFrame | null>(null);
  const caption = roomCaption(m, facts, selected);
  // Sound only on real changes (compare with the previous value: safe under StrictMode re-mounts).
  const prevSel = useRef(selected);
  useEffect(() => { if (prevSel.current !== selected) audio.play('mapTick'); prevSel.current = selected; }, [selected]);
  const prevZoom = useRef(zoom);
  useEffect(() => { if (prevZoom.current !== zoom) audio.play('toggle', { pitch: 0.8 + zoom * 0.15 }); prevZoom.current = zoom; }, [zoom]);
  const accent = themeFor(m.logical.rooms[selected]!.type).accent;

  const onKey = (e: React.KeyboardEvent) => {
    const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' } as const)[e.code as 'ArrowUp'];
    if (dir) { e.preventDefault(); setSelected((r) => roomInDirection(m, r, dir)); return; }
    if (e.code === 'KeyM' || e.code === 'Tab') {
      // Stop it here: once the map closes the game resumes, and its own key handler would reopen it.
      e.preventDefault(); e.stopPropagation(); onClose(); return;
    }
    if (e.code === 'Equal' || e.code === 'NumpadAdd' || e.code === 'KeyZ') { e.preventDefault(); setZoom((z) => Math.min(MAX_ZOOM, z + 0.5)); }
    if (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.code === 'KeyX') { e.preventDefault(); setZoom((z) => Math.max(1, z - 0.5)); }
  };
  const pick = (e: React.MouseEvent) => {
    const f = frameRef.current;
    if (!f) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const id = roomAtChart(m, f, e.clientX - r.left, e.clientY - r.top, f.s * 0.6);
    if (id !== null) setSelected(id);
  };

  return (
    <div className="screen dim" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKey}>
      <div className="plate shipmap">
        <header className="plate-head">
          <h2 id={titleId}>Ship map</h2>
          <span className="plate-meta map-close"><span className="map-hint"><Keycap>M</Keycap> close</span><Btn onClick={onClose}>Back to the ship</Btn></span>
        </header>
        <div
          className="terminal"
          tabIndex={0}
          data-autofocus
          role="application"
          aria-label="Ship map. Arrow keys select a room."
          aria-describedby={`${titleId}-cap`}
          onMouseMove={pick}
          onClick={pick}
          onWheel={(e) => setZoom((z) => Math.min(MAX_ZOOM, Math.max(1, z + (e.deltaY < 0 ? 0.5 : -0.5))))}
        >
          <ArtCanvas
            className="terminal-screen"
            animate={!reducedMotion()}
            redrawKey={`${selected}|${zoom}`}
            draw={(ctx, w, h, t, dt) => {
              // Pan toward the selected room (eased), clamped so the plan always fills the screen.
              const v = view.current;
              const b = base(w, h, zoom);
              const r = m.geometry.rooms[selected]!;
              const tx = b.frame.ox + (r.x + r.w / 2) * b.frame.s, ty = b.frame.oy + (r.y + r.h / 2) * b.frame.s;
              const k = !v.init || reducedMotion() ? 1 : 1 - Math.exp(-10 * dt);
              v.init = true;
              v.cx += (tx - v.cx) * k; v.cy += (ty - v.cy) * k;
              const px = Math.min(0, Math.max(w - b.frame.w, w / 2 - v.cx)), py = Math.min(0, Math.max(h - b.frame.h, h / 2 - v.cy));
              const fr: ChartFrame = { ...b.frame, ox: b.frame.ox + px, oy: b.frame.oy + py, w, h };
              frameRef.current = fr;
              ctx.drawImage(b.canvas, px, py, b.frame.w, b.frame.h);
              drawMapOverlay(ctx, session, facts, fr, selected, t);
            }}
          />
          <div className="scanlines" aria-hidden="true" />
        </div>
        <aside className="map-side">
          <div className="map-caption" id={`${titleId}-cap`} aria-live="polite" style={{ '--accent': accent } as CSSProperties}>
            <span className="cap-title">{caption.title}</span>
            {caption.lines.map((l) => <span key={l} className="cap-line">{l}</span>)}
          </div>
          <div className="map-zoom">
            <button className="zoom-btn" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} aria-label="Zoom out" disabled={zoom <= 1}>&minus;</button>
            <span className="zoom-level" aria-live="polite">{zoom === 1 ? 'Whole ship' : `Zoom ${zoom}x`}</span>
            <button className="zoom-btn" onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 0.5))} aria-label="Zoom in" disabled={zoom >= MAX_ZOOM}>+</button>
          </div>
          <p className="map-keys"><Keycap label="Arrow keys"><Arrow dir="right" /></Keycap> select a room &nbsp; <Keycap>Z</Keycap><Keycap>X</Keycap> zoom</p>
          <ul className="map-legend" aria-label="Legend">
          <li><LegendIcon draw={(c) => drawPlayerMarker(c, 14, 13, 6, 'right', 0, false)} /> You (arrow: facing)</li>
          <li><LegendIcon draw={(c) => drawPodMarker(c, 13, 13, 10, false, 0, false)} /> Escape pod</li>
          <li><LegendIcon draw={(c) => drawCrewMarker(c, 13, 14, 7, crewSuit(0), 'aboard')} /> Crew aboard, can still be saved</li>
          <li><LegendIcon draw={(c) => drawCrewMarker(c, 13, 14, 7, crewSuit(1), 'lost')} /> Crew out of reach</li>
          <li><LegendIcon draw={(c) => drawCrewMarker(c, 12, 15, 7, crewSuit(2), 'rescued')} /> Rescued</li>
          <li><span className="legend-chip">2</span> Room entries from you</li>
          <li><Icon name="check" className="legend-tick" /> Visited</li>
          <li><span className="legend-door" /> Doorway</li>
          </ul>
        </aside>
      </div>
    </div>
  );
}

/** Live markers over the plan: distances, visited rooms, crew, you, the selection. */
export function drawMapOverlay(ctx: CanvasRenderingContext2D, s: GameSession, f: MapFacts, fr: ChartFrame, selected: number, t: number): void {
  const m = s.map, g = m.geometry, k = fr.s;
  const X = (cx: number) => fr.ox + cx * k, Y = (cy: number) => fr.oy + cy * k;
  const chip = Math.max(9, Math.min(14, k * 0.8));

  // Pod out of reach: hatch it in alarm red.
  if (s.podLost) {
    const r = g.rooms[m.logical.pod]!;
    ctx.save();
    ctx.beginPath(); ctx.rect(X(r.x), Y(r.y), r.w * k, r.h * k); ctx.clip();
    ctx.strokeStyle = 'rgba(214,69,69,0.55)'; ctx.lineWidth = 2;
    for (let i = -r.h * k; i < r.w * k; i += 8) { ctx.beginPath(); ctx.moveTo(X(r.x) + i, Y(r.y + r.h)); ctx.lineTo(X(r.x) + i + r.h * k, Y(r.y)); ctx.stroke(); }
    ctx.restore();
  }

  // Crew at their real positions: aboard (suit colour), out of reach (struck through), rescued (ticked).
  const hr = Math.max(5, Math.min(10, k * 0.55));
  const status = crewStatus(s);
  m.logical.astronauts.forEach((a) => {
    const p = toChart(fr, g.astronauts[a.id]!);
    drawCrewMarker(ctx, p.x, p.y, hr, crewSuit(a.id), status[a.id]!);
  });

  drawRoomLabels(ctx, m, fr);
  g.rooms.forEach((r, id) => {
    // Room entries from you, top-left; a tick on rooms you've entered, top-right.
    const cx = X(r.x) + chip * 1.0, cy = Y(r.y + r.h) - chip * 0.95;
    if (id !== f.from) {
      const isPod = id === m.logical.pod;
      drawChip(ctx, cx, cy, String(f.dist[id]), isPod ? CHART.orange : '#dfeee8', isPod ? '#fff8ec' : '#17262a', chip);
    }
    if (f.visited.has(id)) {
      const tx = X(r.x + r.w) - chip * 0.9, ty = Y(r.y + r.h) - chip * 0.95;
      ctx.strokeStyle = CHART.mint; ctx.lineWidth = Math.max(2, chip * 0.2); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(tx - chip * 0.4, ty); ctx.lineTo(tx - chip * 0.1, ty + chip * 0.3); ctx.lineTo(tx + chip * 0.4, ty - chip * 0.3); ctx.stroke();
    }
  });


  // Selection: bright frame with corner brackets.
  const sr = g.rooms[selected]!;
  const sx = X(sr.x) - 2, sy = Y(sr.y) - 2, sw = sr.w * k + 4, sh = sr.h * k + 4, L = Math.min(sw, sh) * 0.22;
  ctx.strokeStyle = 'rgba(127,240,200,0.35)'; ctx.lineWidth = 2;
  ctx.strokeRect(sx, sy, sw, sh);
  ctx.strokeStyle = CHART.mint; ctx.lineWidth = 3; ctx.lineCap = 'square';
  ctx.beginPath();
  for (const [x, y, dx, dy] of [[sx, sy, 1, 1], [sx + sw, sy, -1, 1], [sx, sy + sh, 1, -1], [sx + sw, sy + sh, -1, -1]] as const) {
    ctx.moveTo(x + dx * L, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * L);
  }
  ctx.stroke();

  // The escape pod icon at the pod room's centre (never smaller than 13 px, whatever the zoom).
  const pr = g.rooms[m.logical.pod]!;
  drawPodMarker(ctx, X(pr.x + pr.w / 2), Y(pr.y + pr.h / 2) + Math.min(10, k * 0.4), Math.max(13, Math.min(22, k * 0.95)), s.podLost, t, !reducedMotion());
  // You, drawn last so you are always on top.
  const p = toChart(fr, s.pos);
  drawPlayerMarker(ctx, p.x, p.y, Math.max(8, Math.min(13, k * 0.7)), s.facing, t, !reducedMotion());
}

/**
 * The always-visible HUD map: the same plan, tiny, with you, the crew aboard, rooms you've entered
 * and the escape pod. Clicking it (or M / Tab) opens the full map.
 */
export function MiniMap({ session, onOpen }: { session: GameSession; onOpen?(): void }) {
  const base = useChartBase(session.map);
  return (
    <button className="hud-minimap" onClick={onOpen} aria-label="Ship map: open the full map (M)" tabIndex={-1}>
      <ArtCanvas
        className="minimap-screen"
        animate
        draw={(ctx, w, h, t) => {
          const b = base(w, h);
          ctx.drawImage(b.canvas, 0, 0, w, h);
          drawMiniOverlay(ctx, session, b.frame, t);
        }}
      />
      <span className="minimap-tag"><Keycap>M</Keycap> Map</span>
    </button>
  );
}

/** Mini map markers: visited rooms, crew aboard, the pod's state, you. */
export function drawMiniOverlay(ctx: CanvasRenderingContext2D, s: GameSession, fr: ChartFrame, t: number): void {
  const m = s.map, g = m.geometry, k = fr.s;
  const X = (cx: number) => fr.ox + cx * k, Y = (cy: number) => fr.oy + cy * k;
  const visited = new Set<number>([m.logical.start]);
  for (const a of s.actions) if (a.kind === 'enter') visited.add(a.to);
  g.rooms.forEach((r, id) => {
    if (!visited.has(id)) return;
    ctx.strokeStyle = 'rgba(127,240,200,0.75)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(X(r.x) + 1, Y(r.y) + 1, r.w * k - 2, r.h * k - 2);
  });
  if (s.podLost) {
    const r = g.rooms[m.logical.pod]!;
    ctx.fillStyle = 'rgba(214,69,69,0.45)'; ctx.fillRect(X(r.x), Y(r.y), r.w * k, r.h * k);
  }
  const cr = Math.max(3, Math.min(5, k * 0.45));
  const status = crewStatus(s);
  m.logical.astronauts.forEach((a) => {
    const st = status[a.id]!;
    if (st === 'rescued') return;
    const p = toChart(fr, g.astronauts[a.id]!);
    ctx.fillStyle = st === 'lost' ? '#6b7473' : crewSuit(a.id).body; ctx.strokeStyle = '#0f1e20'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(p.x, p.y, cr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (st === 'lost') { ctx.strokeStyle = CHART.red; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(p.x - cr, p.y + cr); ctx.lineTo(p.x + cr, p.y - cr); ctx.stroke(); }
  });
  const pr = g.rooms[m.logical.pod]!;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  drawPodMarker(ctx, clamp(X(pr.x + pr.w / 2), 11, fr.w - 11), clamp(Y(pr.y + pr.h / 2), 11, fr.h - 11), 8, s.podLost, t, !reducedMotion());
  const p = toChart(fr, s.pos);
  drawPlayerMarker(ctx, p.x, p.y, 5, s.facing, t, !reducedMotion());
}

/** A legend swatch drawn with the same function as the map marker it explains. */
function LegendIcon({ draw }: { draw(ctx: CanvasRenderingContext2D): void }) {
  return <ArtCanvas className="legend-icon" draw={(ctx) => draw(ctx)} />;
}
