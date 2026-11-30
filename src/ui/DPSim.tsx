import { useEffect, useMemo, useRef, useState } from 'react';
import { maskBits, maskInWords, type DPState, type DPTrace } from '../core/dpTrace';
import { INF, popcount } from '../core/solver';
import type { LogicalMap, RoomId } from '../core/types';
import { ArtCanvas } from './art';

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Animation timeline (seconds): fill the table wave by wave, then the answer, then the path. */
function timeline(trace: DPTrace) {
  const fill = Math.min(4.2, 1.4 + trace.waves * 0.16);
  return { fill, pod: fill + 0.35, answer: fill + 0.9, path: fill + 1.4, end: fill + 1.4 + Math.min(1.8, 0.12 * trace.path.length + 0.6) };
}

export type SimPhase = 'start' | 'fill' | 'pod' | 'answer' | 'path' | 'done';

const PHASE_TEXT: Record<SimPhase, (t: DPTrace, n: (r: RoomId) => string, wave: number) => string> = {
  start: (t, n) => `Start: dp[${n(t.order[0]!.room)}][${t.order[0]!.mask ? 'your rescues' : '∅'}] = 0. Every other state is ∞ (not reached yet).`,
  fill: (_t, _n, w) => `Wave ${w}: filling every state that costs ${w} battery, each one move or one rescue from a state of wave ${Math.max(0, w - 1)}.`,
  pod: (t, n) => `The ${n(t.exp.map.pod)} column: every rescued set R that can reach the pod, and its cost dp[pod][R]. Budget B = ${t.budget}.`,
  answer: (t) => t.answer ? `Answer: the largest R with dp[pod][R] ≤ ${t.budget} rescues ${popcount(t.answer.mask)} (cost ${t.answer.value}, ${t.budget - t.answer.value} battery left).` : 'No state at the pod fits the budget: the pod is out of reach.',
  path: () => 'Tracing back through the parent of each state gives one optimal route, step by step.',
  done: (t) => t.answer ? `One optimal route: ${t.path.length - 1} actions to rescue ${popcount(t.answer.mask)}. Other optimal routes may tie; the solver keeps the first it found.` : 'Nothing fits the budget from here.',
};

/** Short room labels for column headers. */
function shortName(name: string): string {
  const words = name.split(' ');
  return words.length > 1 ? words.map((w) => w[0]).join('').toUpperCase() : name.slice(0, 4);
}

/**
 * The DP simulation: the real table dp[room][R], filled in the exact order the search settled it,
 * with the answer and the optimal path. Plays by itself; hover or use the arrow keys to inspect a state.
 */
export function DPSim({ trace, map, name, compact = false, label }: { trace: DPTrace; map: LogicalMap; name: (r: RoomId) => string; compact?: boolean; label: string }) {
  const tl = useMemo(() => timeline(trace), [trace]);
  const reduced = reducedMotion();
  const [t, setT] = useState(reduced ? tl.end : 0);
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    if (reduced) { setT(tl.end); return; }
    setT(0);
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = Math.max(last, now);
      const next = tRef.current + dt;
      setT(Math.min(tl.end, next));
      if (next < tl.end) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [trace, tl, reduced]);

  const V = trace.exp.V, rows = trace.rows;
  const rowIndex = useMemo(() => new Map(rows.map((m, i) => [m, i])), [rows]);
  const pod = map.pod;
  const phase: SimPhase = t >= tl.end ? 'done' : t >= tl.path ? 'path' : t >= tl.answer ? 'answer' : t >= tl.pod ? 'pod' : t > 0.25 ? 'fill' : 'start';
  const wave = Math.min(trace.waves, Math.floor((Math.max(0, t - 0.25) / (tl.fill - 0.25)) * (trace.waves + 1)));
  const revealedWave = phase === 'start' ? 0 : phase === 'fill' ? wave : trace.waves;
  const pathShown = phase === 'path' ? Math.ceil(((t - tl.path) / (tl.end - tl.path)) * trace.path.length) : phase === 'done' ? trace.path.length : 0;
  const settled = useMemo(() => trace.order.filter((s) => s.value <= revealedWave).length, [trace, revealedWave]);

  const [sel, setSel] = useState<{ row: number; col: number } | null>(null);
  const focusCell: DPState | null = (() => {
    if (sel) { const mask = rows[sel.row]!; const v = trace.exp.dp[mask * V + sel.col]!; return { room: sel.col, mask, value: v }; }
    if ((phase === 'answer' || phase === 'path' || phase === 'done') && trace.answer) return trace.answer;
    return trace.order[0] ?? null;
  })();
  const parentOf = (s: DPState) => {
    const p = trace.exp.parent[s.mask * V + s.room]!;
    if (p < 0) return null;
    const pm = Math.floor(p / V);
    return { room: p - pm * V, mask: pm };
  };

  const onKey = (e: React.KeyboardEvent) => {
    const d = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as const)[e.key as 'ArrowUp'];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    setSel((c) => {
      const base = c ?? (focusCell ? { row: rowIndex.get(focusCell.mask) ?? 0, col: focusCell.room } : { row: 0, col: 0 });
      return { row: Math.max(0, Math.min(rows.length - 1, base.row + d[0])), col: Math.max(0, Math.min(V - 1, base.col + d[1])) };
    });
  };
  const geom = useRef<{ x0: number; y0: number; cw: number; ch: number } | null>(null);
  const pick = (e: React.MouseEvent) => {
    const g = geom.current; if (!g) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const col = Math.floor((e.clientX - r.left - g.x0) / g.cw), row = Math.floor((e.clientY - r.top - g.y0) / g.ch);
    if (col >= 0 && col < V && row >= 0 && row < rows.length) setSel({ row, col });
  };

  const inBudget = (v: number) => v !== INF && v <= trace.budget;
  const par = focusCell ? parentOf(focusCell) : null;
  const how = !focusCell || !par ? 'The starting state.' : par.mask === focusCell.mask
    ? `Reached by moving from ${name(par.room)} with the same rescued set (+1).`
    : `Reached by rescuing someone in ${name(focusCell.room)} (+1, R gains one crew member).`;

  return (
    <div className={`dpsim${compact ? ' compact' : ''}`}>
      <p className="sim-caption" aria-live="polite"><span className={`sim-phase ${phase}`}>{phase === 'done' ? 'Done' : phase === 'fill' ? `Wave ${wave}` : phase === 'start' ? 'Start' : phase === 'pod' ? 'Pod column' : phase === 'answer' ? 'Answer' : 'Optimal route'}</span>{PHASE_TEXT[phase](trace, name, wave)}</p>
      <div className="sim-body">
        <div className="sim-grid" tabIndex={0} role="grid" aria-label={label} aria-describedby={undefined} onKeyDown={onKey} onMouseMove={pick} onMouseLeave={() => setSel(null)}>
          <ArtCanvas
            className="sim-canvas"
            animate={phase !== 'done' && !reduced}
            redrawKey={`${phase}|${revealedWave}|${pathShown}|${sel?.row}|${sel?.col}`}
            draw={(ctx, w, h, time) => {
              const top = 34, left = compact ? 8 : 64, bottom = 4;
              const cw = (w - left - 6) / V, ch = Math.max(1.5, Math.min(compact ? 26 : 22, (h - top - bottom) / rows.length));
              geom.current = { x0: left, y0: top, cw, ch };
              ctx.fillStyle = '#0f1e20'; ctx.fillRect(0, 0, w, h);
              // Column headers (rooms); the pod column stands out.
              ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
              for (let c = 0; c < V; c++) {
                const x = left + c * cw;
                if (c === pod) { ctx.fillStyle = 'rgba(226,112,29,0.16)'; ctx.fillRect(x, top - 30, cw, rows.length * ch + 30); }
                ctx.fillStyle = c === pod ? '#ffb27a' : '#9fc7bc';
                ctx.font = `800 ${Math.max(9, Math.min(12, cw * 0.32))}px Nunito, system-ui, sans-serif`;
                ctx.save(); ctx.translate(x + cw / 2, top - 14);
                if (cw < 46) ctx.rotate(-0.5);
                ctx.fillText(cw < 30 ? shortName(name(c)) : name(c), 0, 0, cw * 1.6);
                ctx.restore();
              }
              // Cells: colour by dp value once their wave has been settled.
              const maxV = Math.max(1, trace.budget);
              for (let r = 0; r < rows.length; r++) {
                const mask = rows[r]!;
                for (let c = 0; c < V; c++) {
                  const v = trace.exp.dp[mask * V + c]!;
                  const x = left + c * cw, y = top + r * ch;
                  if (v === INF || v > revealedWave) { ctx.fillStyle = 'rgba(143,181,171,0.06)'; ctx.fillRect(x + 0.5, y + 0.5, cw - 1, ch - 1); continue; }
                  if (inBudget(v)) {
                    const k = v / maxV; // cheap = bright, expensive = deep
                    ctx.fillStyle = `rgb(${Math.round(127 - 90 * k)},${Math.round(240 - 130 * k)},${Math.round(200 - 100 * k)})`;
                  } else ctx.fillStyle = '#6b3a3f';
                  ctx.fillRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
                  // Fresh cells of the current wave glow briefly.
                  if (phase === 'fill' && v === wave) { ctx.fillStyle = 'rgba(255,240,200,0.45)'; ctx.fillRect(x + 0.5, y + 0.5, cw - 1, ch - 1); }
                  if (ch >= 13 && cw >= 22) {
                    ctx.fillStyle = inBudget(v) && v / maxV < 0.55 ? '#0f1e20' : '#f1ebdf';
                    ctx.font = `400 ${Math.min(13, ch * 0.72)}px "Lilita One", sans-serif`;
                    ctx.fillText(String(v), x + cw / 2, y + ch / 2 + 0.5);
                  }
                }
              }
              // Row groups: |R| = number of crew rescued.
              ctx.textAlign = 'left';
              // (labels only where the group is tall enough to hold one, so they never overlap)
              for (let r = 0; r < rows.length;) {
                const n = popcount(rows[r]!);
                let e = r; while (e < rows.length && popcount(rows[e]!) === n) e++;
                const y = top + r * ch, gh = (e - r) * ch;
                ctx.strokeStyle = 'rgba(143,181,171,0.35)'; ctx.lineWidth = 1;
                ctx.beginPath(); ctx.moveTo(left - (compact ? 0 : 56), y + 0.5); ctx.lineTo(w - 6, y + 0.5); ctx.stroke();
                if (!compact && gh >= 12) { ctx.fillStyle = '#b9d6cc'; ctx.font = '800 11px Nunito, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText(`|R| = ${n}`, 4, y + Math.min(gh, 22) / 2); }
                r = e;
              }
              // Pod column cells within budget get an outline once the pod phase starts.
              if (phase !== 'start' && phase !== 'fill') {
                ctx.strokeStyle = '#e2701d'; ctx.lineWidth = 1.5;
                for (let r = 0; r < rows.length; r++) { const v = trace.exp.dp[rows[r]! * V + pod]!; if (inBudget(v)) ctx.strokeRect(left + pod * cw + 1, top + r * ch + 1, cw - 2, ch - 2); }
              }
              // The answer cell.
              if (trace.answer && (phase === 'answer' || phase === 'path' || phase === 'done')) {
                const r = rowIndex.get(trace.answer.mask)!;
                const pulse = reduced ? 0 : 2 * Math.sin(time * 6);
                ctx.strokeStyle = '#e3a72f'; ctx.lineWidth = 3;
                ctx.strokeRect(left + pod * cw - 2 - pulse, top + r * ch - 2 - pulse, cw + 4 + pulse * 2, ch + 4 + pulse * 2);
              }
              // The optimal path through the table (parent pointers), drawn step by step.
              if (pathShown > 1) {
                ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
                ctx.beginPath();
                trace.path.slice(0, pathShown).forEach((s, i) => {
                  const x = left + s.room * cw + cw / 2, y = top + rowIndex.get(s.mask)! * ch + ch / 2;
                  if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                });
                ctx.stroke();
                for (const s of trace.path.slice(0, pathShown)) {
                  ctx.fillStyle = '#ffd98a';
                  ctx.beginPath(); ctx.arc(left + s.room * cw + cw / 2, top + rowIndex.get(s.mask)! * ch + ch / 2, Math.max(2, Math.min(4, ch * 0.3)), 0, Math.PI * 2); ctx.fill();
                }
              }
              // Selection.
              if (focusCell && sel) {
                const r = rowIndex.get(focusCell.mask) ?? 0;
                ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
                ctx.strokeRect(left + focusCell.room * cw, top + r * ch, cw, ch);
              }
            }}
          />
        </div>
        {focusCell && (
          <aside className="sim-inspect" aria-live="polite">
            <span className="si-title">State</span>
            <code className="si-state">({name(focusCell.room)}, R)</code>
            <dl>
              <div><dt>R (rescued)</dt><dd>{maskInWords(map, focusCell.mask, name)}</dd></div>
              <div><dt>R as bits</dt><dd><code>{maskBits(focusCell.mask, map.astronauts.length)}</code></dd></div>
              <div><dt>dp[{name(focusCell.room)}][R]</dt><dd className="si-value">{focusCell.value === INF ? '∞ (never reached)' : focusCell.value}</dd></div>
              <div><dt>Within budget {trace.budget}?</dt><dd>{focusCell.value === INF ? 'No: not reachable' : focusCell.value <= trace.budget ? 'Yes' : 'No: costs too much'}</dd></div>
            </dl>
            <p className="si-how">{focusCell.value === INF ? 'No sequence of moves and rescues reaches this state.' : how}</p>
          </aside>
        )}
      </div>
      <p className="sim-stats">
        <b>{settled.toLocaleString('en-US')}</b> of {trace.order.length.toLocaleString('en-US')} states settled · {rows.length} rescued sets × {V} rooms
      </p>
      {!compact && trace.answer && phase !== 'start' && phase !== 'fill' && (
        <ol className="sim-path" aria-label="The optimal path, state by state">
          {trace.path.slice(0, Math.max(1, pathShown)).map((s, i) => (
            <li key={i}><span className="sp-k">{s.value}</span><code>({name(s.room)}, {maskBits(s.mask, map.astronauts.length)})</code><span className="sp-a">{!s.action ? 'start' : s.action.kind === 'enter' ? 'move' : 'rescue'}</span></li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The formulation, with this map's live names and numbers: concept, notation, and what it means in plain words. */
export function Formulation({ trace, map, name }: { trace: DPTrace; map: LogicalMap; name: (r: RoomId) => string }) {
  const rows: [string, string, string][] = [
    ['State', '(room, R)', "where you are, and the set R of crew you've rescued"],
    ['Value', 'dp[room][R]', 'the least battery spent to reach that state'],
    ['Start', `dp[${name(map.start)}][∅] = 0`, `you begin in the ${name(map.start)} with nobody rescued; every other state starts at ∞`],
    ['Move', '(u, R) → (v, R)', 'enter a connected room: +1 battery'],
    ['Rescue', '(u, R) → (u, R ∪ {a})', 'rescue crew member a in the room you are in: +1 battery'],
    ['Search', 'BFS', 'every action costs 1, so the first time a state is reached is its cheapest'],
    ['Answer', `max |R| with dp[${name(map.pod)}][R] ≤ B`, 'the most crew you can be carrying when you reach the escape pod within your battery B'],
  ];
  return (
    <div className="formula" aria-label="The Dynamic Programming formulation">
      <dl className="f-table">
        {rows.map(([k, code, say]) => (
          <div key={k} className={`f-row${k === 'Answer' ? ' f-answer' : ''}`}><dt className="f-k">{k}</dt><dd className="f-code"><code>{k === 'Answer' ? <><span>{code.slice(0, code.indexOf(' dp'))}</span> <span>{code.slice(code.indexOf(' dp') + 1)}</span></> : code}</code></dd><dd className="f-say">{say}</dd></div>
        ))}
      </dl>
      <p className="f-result" data-testid="f-result">
        {trace.answer
          ? <>For this ship, <b>B = {trace.budget}</b>: <b>{popcount(trace.answer.mask)} rescued</b> with <b>{trace.budget - trace.answer.value}</b> battery remaining.</>
          : <>For this ship, B = {trace.budget}: the escape pod is out of reach.</>}
      </p>
      <p className="f-symbols"><span><code>∅</code> nobody rescued yet</span><span><code>∞</code> not reached yet</span><span><code>|R|</code> how many crew are in R</span><span><code>B</code> your battery</span></p>
    </div>
  );
}

/** Size of the problem for this map: secondary technical detail, computed, never hardcoded. */
export function Complexity({ map, reached }: { map: LogicalMap; reached?: number }) {
  const V = map.rooms.length, K = map.astronauts.length;
  const perRoom = map.rooms.map((r) => map.astronauts.filter((a) => a.room === r.id).length);
  const counted = perRoom.reduce((p, c) => p * (c + 1), 1) * V;
  const named = V * 2 ** K;
  const fmt = (n: number) => n.toLocaleString('en-US');
  return (
    <div className="f-size" aria-label="Technical detail: how big the problem is">
      <span className="f-size-h">Technical detail</span>
      <span>Maximum states with every crew member named: <code>V × 2<sup>K</sup></code> = {V} × 2<sup>{K}</sup> = <b data-testid="states-named">{fmt(named)}</b></span>
      <span>Crew in the same room are interchangeable, so counting them per room: <code>V × ∏(cᵣ + 1)</code> = <b data-testid="states-counted">{fmt(counted)}</b>{reached !== undefined && <> (the search reached <b>{fmt(reached)}</b>)</>}</span>
      <span>Time: <code>O(V × 2<sup>K</sup> × (degree + 1))</code></span>
    </div>
  );
}
