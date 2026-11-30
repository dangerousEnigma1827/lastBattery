import { memo, useEffect, useRef, useState } from 'react';
import type { RunStep } from '../core/debrief';

/** Route colours: your route is solid orange, the optimal route (DP) dashed teal (validated as a pair). */
export const YOU = '#e2701d';
export const BEST = '#2a9d8f';
const GRID = 'rgba(143,181,171,0.18)', DROP = '#ff6b5b';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => setW(Math.max(240, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** A step-after line: holds each value until the next step; breaks at nulls. */
function stepPath(vals: readonly (number | null)[], x: (k: number) => number, y: (v: number) => number): string {
  let d = '', open = false;
  vals.forEach((v, k) => {
    if (v === null) { open = false; return; }
    d += open ? `V${y(v)}` : `M${x(k)},${y(v)}`;
    open = true;
    if (k < vals.length - 1 && vals[k + 1] !== null) d += `H${x(k + 1)}`;
  });
  return d;
}

interface Lane { title: string; hint: string; you: (number | null)[]; best: (number | null)[]; max: number; drops?: { k: number; from: number; to: number | null }[] }

const LaneChart = memo(function LaneChart({ lane, N, W, onSeek }: { lane: Lane; N: number; W: number; onSeek(k: number): void }) {
  const H = 64, padL = 8, padR = 8, top = 6, bottom = 6;
  const x = (k: number) => padL + (N ? (k / N) * (W - padL - padR) : 0);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / Math.max(1, lane.max));
  const col = (W - padL - padR) / Math.max(1, N);
  return (
    <svg width={W} height={H} className="lane-svg" aria-hidden="true">
      <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke={GRID} />
      <line x1={padL} x2={W - padR} y1={y(lane.max)} y2={y(lane.max)} stroke={GRID} strokeDasharray="2 4" />
      <path d={stepPath(lane.best, x, y)} fill="none" stroke={BEST} strokeWidth={3.5} strokeDasharray="9 6" strokeLinecap="round" />
      <path d={stepPath(lane.you, x, y)} fill="none" stroke={YOU} strokeWidth={4} strokeLinecap="round" />
      {lane.drops?.map((dr) => (
        <g key={dr.k} className="lane-drop" onClick={() => onSeek(dr.k)}>
          <line x1={x(dr.k)} x2={x(dr.k)} y1={y(dr.from)} y2={y(dr.to ?? 0)} stroke={DROP} strokeWidth={2} strokeDasharray="3 3" />
          <circle cx={x(dr.k)} cy={y(dr.to ?? 0)} r={6} fill={DROP} stroke="#0f1e20" strokeWidth={2} />
          <text x={x(dr.k) + (dr.k > N * 0.75 ? -9 : 9)} y={y(dr.to ?? 0) + (y(dr.to ?? 0) < 20 ? 14 : -6)} textAnchor={dr.k > N * 0.75 ? 'end' : 'start'} className="lane-drop-t">
            {dr.to === null ? 'pod lost' : `−${dr.from - dr.to}`}
          </text>
        </g>
      ))}
      {Array.from({ length: N + 1 }, (_, k) => <rect key={k} x={x(k) - col / 2} y={0} width={col} height={H} fill="transparent" onClick={() => onSeek(k)} style={{ cursor: 'pointer' }} />)}
    </svg>
  );
});

/**
 * Battery, rescues and "most still achievable", one lane each, on one step axis: your run (solid)
 * against the optimal route (DP, dashed), with the exact steps where the achievable result dropped.
 */
export function Progress({ you, best, t, onSeek, battery }: { you: readonly RunStep[]; best: readonly RunStep[]; t: number; onSeek(k: number): void; battery: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const N = Math.max(you.length, best.length) - 1;
  const k = Math.max(0, Math.min(N, Math.floor(t)));
  const at = (steps: readonly RunStep[]) => steps[Math.min(k, steps.length - 1)]!;
  const bestFinal = best[best.length - 1]!.state.rescues;
  const drops = you.slice(1).map((s, i) => ({ k: i + 1, from: you[i]!.outlook?.rescued ?? null, to: s.outlook?.rescued ?? null }))
    .filter((d): d is { k: number; from: number; to: number | null } => d.from !== null && (d.to === null || d.to < d.from));
  const lanes: Lane[] = [
    { title: 'Battery left', hint: 'each room entry or rescue costs 1', you: you.map((s) => s.state.battery), best: best.map((s) => s.state.battery), max: battery },
    { title: 'Crew rescued', hint: 'so far', you: you.map((s) => s.state.rescues), best: best.map((s) => s.state.rescues), max: Math.max(1, bestFinal, you.at(-1)!.state.rescues) },
    { title: 'Most rescues still achievable', hint: 'the DP solver re-solves from each state', you: you.map((s) => s.outlook?.rescued ?? null), best: best.map(() => bestFinal), max: Math.max(1, bestFinal), drops },
  ];
  const cur = (l: Lane, who: 'you' | 'best') => { const v = l[who][Math.min(k, l[who].length - 1)]; return v === null || v === undefined ? 'lost' : String(v); };
  const labelW = Math.min(230, Math.max(150, W * 0.26));
  const chartW = Math.max(120, W - labelW - 12);
  return (
    <div className="progress" ref={ref}>
      {lanes.map((l, i) => (
        <div key={l.title} className={`lane${i === 2 ? ' key' : ''}`}>
          <div className="lane-head" style={{ width: labelW }}>
            <span className="lane-title">{l.title}</span>
            <span className="lane-hint">{l.hint}</span>
            <span className="lane-vals"><span className="lv you"><i />You <b>{cur(l, 'you')}</b></span><span className="lv best"><i />Optimal (DP) <b>{cur(l, 'best')}</b></span></span>
          </div>
          <div className="lane-chart">
            <LaneChart lane={l} N={N} W={chartW} onSeek={onSeek} />
            <span className="lane-cursor" style={{ left: `${8 + (N ? (Math.min(N, t) / N) * (chartW - 16) : 0)}px` }} aria-hidden="true" />
          </div>
        </div>
      ))}
      <div className="lane-axis" style={{ marginLeft: labelW + 12, width: chartW }}><span>step 0</span><span>step {N}</span></div>
      <p className="sr-only" aria-live="polite">Step {k}: you have {at(you).state.battery} battery and {at(you).state.rescues} rescued; optimal route (DP) {at(best).state.battery} battery and {at(best).state.rescues} rescued.</p>
    </div>
  );
}
