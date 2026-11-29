import { useEffect, useMemo, useRef, useState } from 'react';
import type { RunStep } from '../core/debrief';
import type { LogicalMap } from '../core/types';
import { describeAction } from './replay';

/** Route colours (validated as a pair on the terminal surface with the dataviz palette checker). */
export const YOU = '#e2701d';
export const BEST = '#2a9d8f';
const INK = '#d7ebe3', GRID = 'rgba(143,181,171,0.16)', DANGER = '#d64545';

/** The element's content size, kept current (the chart is drawn at real pixels, not scaled). */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 640, h: 290 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(280, Math.round(el.clientWidth)), h: Math.max(200, Math.round(el.clientHeight)) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Step-after path through (k, v) points: holds each value until the next step. */
function stepPath(vals: readonly (number | null)[], x: (k: number) => number, y: (v: number) => number): string {
  let d = '', open = false;
  vals.forEach((v, k) => {
    if (v === null) { open = false; return; }
    if (!open) { d += `M${x(k)},${y(v)}`; open = true; }
    else d += `V${y(v)}`;
    if (k < vals.length - 1 && vals[k + 1] !== null) d += `H${x(k + 1)}`;
  });
  return d;
}

export interface TimelineProps {
  map: LogicalMap;
  you: readonly RunStep[];
  best: readonly RunStep[];
  t: number;
  onSeek(k: number): void;
}

/**
 * Two small multiples on one step axis: battery (you vs the best route, over the battery you need to
 * reach the pod), and rescues (what you've rescued vs the most still possible, from the DP).
 */
export function Timeline({ map, you, best, t, onSeek }: TimelineProps) {
  const [ref, { w: W, h: avail }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const N = Math.max(you.length, best.length) - 1;
  const maxB = map.battery;
  const R = Math.max(1, best[best.length - 1]!.state.rescues, you[0]!.outlook?.rescued ?? 0);
  // Two panels sized to the space available: battery a little taller than rescues.
  // Narrow charts put each legend on its own line under the panel title.
  const narrow = W < 560;
  const legendDrop = narrow ? 22 : 0;
  const padL = 30, padR = narrow ? 62 : 78, top1 = 28 + legendDrop, gap = 46 + legendDrop, bottom = 22;
  const room = Math.max(120, avail - top1 - gap - bottom);
  const h1 = Math.round(room * 0.56), h2 = room - h1, top2 = top1 + h1 + gap, H = top2 + h2 + bottom;
  const x = (k: number) => padL + (N ? (k / N) * (W - padL - padR) : 0);
  const yb = (b: number) => top1 + h1 - (b / maxB) * h1;
  const yr = (n: number) => top2 + h2 - (n / R) * h2;
  const col = (W - padL - padR) / Math.max(1, N);

  const youB = you.map((s) => s.state.battery), bestB = best.map((s) => s.state.battery);
  // Battery you need to reach the pod from where you stand (0 once escaped): falling under it loses the pod.
  const reserve = you.map((s) => (s.state.escaped ? 0 : s.toPod));
  const done = you.map((s) => s.state.rescues);
  const possible = you.map((s) => s.outlook?.rescued ?? null);
  const lostAt = possible.findIndex((p) => p === null);
  const end = (arr: readonly (number | null)[]) => arr[arr.length - 1] ?? null;
  const ticks = Math.max(1, Math.ceil(N / 12));
  const cursor = x(Math.min(N, t));
  const roomBefore = (steps: readonly RunStep[], k: number) => steps[Math.max(0, k - 1)]!.state.room;

  // Only the cursor moves while the replay plays: memoise everything else (it is the heavy part).
  const plot = useMemo(() => (
    <>
        <defs>
          <pattern id="tl-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="rgba(214,69,69,0.14)" /><line x1="0" y1="0" x2="0" y2="6" stroke="rgba(214,69,69,0.45)" strokeWidth="2" />
          </pattern>
        </defs>
        {/* Panel titles */}
        <text x={padL - 26} y={top1 - (narrow ? 34 : 10)} className="tl-title">Battery</text>
        <g transform={`translate(${narrow ? padL - 26 : padL + 44},${top1 - 14})`} className="tl-legend">
          <line x1={0} x2={16} y1={0} y2={0} stroke={YOU} strokeWidth={3} /><text x={21} y={4}>You</text>
          <line x1={58} x2={74} y1={0} y2={0} stroke={BEST} strokeWidth={3} strokeDasharray="5 3" /><text x={79} y={4}>Best route</text>
          <rect x={152} y={-5} width={14} height={10} fill="url(#tl-hatch)" /><text x={171} y={4}>{narrow ? 'To reach pod' : 'Needed to reach the pod'}</text>
        </g>
        <text x={padL - 26} y={top2 - (narrow ? 34 : 10)} className="tl-title">Rescues</text>
        <g transform={`translate(${narrow ? padL - 26 : padL + 50},${top2 - 14})`} className="tl-legend">
          <line x1={0} x2={16} y1={0} y2={0} stroke={YOU} strokeWidth={3} /><text x={21} y={4}>You rescued</text>
          <line x1={98} x2={114} y1={0} y2={0} stroke={BEST} strokeWidth={3} strokeDasharray="5 3" /><text x={119} y={4}>{narrow ? 'Still possible' : "Most still possible (ship's computer)"}</text>
        </g>
        {/* Grid */}
        {[0, Math.round(maxB / 2), maxB].map((v) => (
          <g key={`b${v}`}><line x1={padL} x2={W - padR} y1={yb(v)} y2={yb(v)} stroke={GRID} /><text x={padL - 6} y={yb(v) + 4} className="tl-axis" textAnchor="end">{v}</text></g>
        ))}
        {[...new Set([0, Math.round(R / 2), R])].map((n) => (
          <g key={`r${n}`}><line x1={padL} x2={W - padR} y1={yr(n)} y2={yr(n)} stroke={GRID} /><text x={padL - 6} y={yr(n) + 4} className="tl-axis" textAnchor="end">{n}</text></g>
        ))}
        {Array.from({ length: N + 1 }, (_, k) => k).filter((k) => k === N || (k % ticks === 0 && N - k >= ticks * 0.6)).map((k) => (
          <text key={`x${k}`} x={x(k)} y={H - 6} className="tl-axis" textAnchor="middle">{k}</text>
        ))}

        {/* Battery panel: the reserve you need to reach the pod, then both routes. */}
        <path d={`${stepPath(reserve, x, yb)}V${yb(0)}H${x(0)}Z`} fill="url(#tl-hatch)" />
        <path d={stepPath(bestB, x, yb)} fill="none" stroke={BEST} strokeWidth={2.5} strokeDasharray="7 5" />
        <path d={stepPath(youB, x, yb)} fill="none" stroke={YOU} strokeWidth={2.5} />
        {you.map((s, k) => s.action?.kind === 'rescue' && <circle key={`yr${k}`} cx={x(k)} cy={yb(s.state.battery)} r={4} fill={YOU} stroke="#0f1e20" strokeWidth={1.5} />)}
        {best.map((s, k) => s.action?.kind === 'rescue' && <circle key={`br${k}`} cx={x(k)} cy={yb(s.state.battery)} r={4} fill="#0f1e20" stroke={BEST} strokeWidth={2} />)}
        {you.map((s, k) => s.action?.kind === 'activatePod' && <path key="yl" d={`M${x(k)},${yb(s.state.battery) - 9}l5,8h-10z`} fill={YOU} />)}
        {best.map((s, k) => s.action?.kind === 'activatePod' && <path key="bl" d={`M${x(k)},${yb(s.state.battery) - 9}l5,8h-10z`} fill={BEST} />)}
        <text x={x(you.length - 1) + 8} y={yb(end(youB)!) + 4} className="tl-label" fill={INK}>You {end(youB)}</text>
        <text x={x(best.length - 1) + 8} y={yb(end(bestB)!) + (Math.abs(yb(end(bestB)!) - yb(end(youB)!)) < 14 && Math.abs(x(best.length - 1) - x(you.length - 1)) < 70 ? 18 : 4)} className="tl-label" fill={INK}>Best {end(bestB)}</text>

        {/* Rescues panel: most still possible (DP from your state at each step) vs what you've done. */}
        <path d={stepPath(possible, x, yr)} fill="none" stroke={BEST} strokeWidth={2.5} strokeDasharray="7 5" />
        <path d={stepPath(done, x, yr)} fill="none" stroke={YOU} strokeWidth={2.5} />
        {you.map((s, k) => {
          if (k === 0) return null;
          const a = possible[k - 1], b = possible[k];
          if (a === null || (b !== null && b >= a!)) return null;
          return (
            <g key={`c${k}`} className="tl-costly" onClick={() => onSeek(k)}>
              <path d={`M${x(k)},${yr(b ?? 0) + 6}l-5,-8h10z`} fill={DANGER} />
              <text x={k > N * 0.7 ? x(k) - 7 : x(k) + 7} y={yr(b ?? a!) - 6} textAnchor={k > N * 0.7 ? 'end' : 'start'} className="tl-drop">{b === null ? 'pod lost' : `−${a! - b}`}</text>
            </g>
          );
        })}
        {lostAt > 0 && <text x={x(lostAt)} y={yr(R) + 2} className="tl-drop" textAnchor="middle">✕</text>}
        <text x={x(you.length - 1) + 8} y={yr(end(done)!) + 4} className="tl-label" fill={INK}>{end(done)} rescued</text>
        {end(possible) !== null && end(possible) !== end(done) && (
          <text x={x(you.length - 1) + 8} y={yr(end(possible)!) + 4} className="tl-label" fill={INK}>{end(possible)} possible</text>
        )}

    </>
  ), [W, avail, you, best, map, onSeek]); // eslint-disable-line react-hooks/exhaustive-deps
  const hoverCols = useMemo(() => (
    <>
        {Array.from({ length: N + 1 }, (_, k) => (
          <rect key={`h${k}`} x={x(k) - col / 2} y={top1 - 8} width={col} height={top2 + h2 - top1 + 16} fill={hover === k ? 'rgba(227,167,47,0.08)' : 'transparent'}
            onMouseEnter={() => setHover(k)} onClick={() => onSeek(k)} style={{ cursor: 'pointer' }} />
        ))}
    </>
  ), [W, avail, N, hover, onSeek]); // eslint-disable-line react-hooks/exhaustive-deps
  const stepTable = useMemo(() => (
      <table className="sr-only">
        <caption>Step by step: battery and rescues for your run and the best route</caption>
        <thead><tr><th>Step</th><th>Your action</th><th>Your battery</th><th>Rescued</th><th>Still possible</th><th>Best route action</th><th>Best battery</th></tr></thead>
        <tbody>
          {Array.from({ length: N + 1 }, (_, k) => (
            <tr key={k}>
              <td>{k}</td>
              <td>{k < you.length ? describeAction(map, you[k]!.action, roomBefore(you, k)) : ''}</td>
              <td>{k < you.length ? you[k]!.state.battery : ''}</td>
              <td>{k < you.length ? you[k]!.state.rescues : ''}</td>
              <td>{k < you.length ? (you[k]!.outlook?.rescued ?? 'pod out of reach') : ''}</td>
              <td>{k < best.length ? describeAction(map, best[k]!.action, roomBefore(best, k)) : ''}</td>
              <td>{k < best.length ? best[k]!.state.battery : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
  ), [you, best, map, N]); // eslint-disable-line react-hooks/exhaustive-deps

  const tip = hover !== null && (
    <div className="tl-tip" style={{ left: Math.min(W - 230, Math.max(0, x(hover) - 110)) }} role="status">
      <b>Step {hover}</b>
      {hover < you.length && <span><i style={{ background: YOU }} />You: {describeAction(map, you[hover]!.action, roomBefore(you, hover))}, battery {you[hover]!.state.battery}</span>}
      {hover < best.length && <span><i className="dash" style={{ borderColor: BEST }} />Best: {describeAction(map, best[hover]!.action, roomBefore(best, hover))}, battery {best[hover]!.state.battery}</span>}
      {hover < you.length && <span className="tip-possible">{you[hover]!.outlook ? `Still possible from here: ${you[hover]!.outlook!.rescued} rescued` : 'Escape pod out of reach'}</span>}
    </div>
  );

  return (
    <div className="timeline" ref={ref}>
      <svg width={W} height={H} role="img" aria-label={`Battery and rescues over ${N} steps for your run and the best route. Details in the table below.`} onMouseLeave={() => setHover(null)}>
        {plot}
        {/* Replay cursor and hover columns. */}
        <line x1={cursor} x2={cursor} y1={top1 - 4} y2={top2 + h2 + 4} stroke="#e3a72f" strokeWidth={2} />
        <circle cx={cursor} cy={top1 - 4} r={4} fill="#e3a72f" />
        {hoverCols}
      </svg>
      {tip}
      {stepTable}
    </div>
  );
}
