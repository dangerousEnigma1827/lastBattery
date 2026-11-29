import { Component, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { audio } from '../audio/engine';
import { debrief, insights, type Insight } from '../core/debrief';
import { roomLabel } from '../game/hud';
import type { GameSession } from '../game/session';
import { routeLegs } from '../gen/paths';
import { ArtCanvas, Icon, Keycap } from './art';
import { drawDebriefOverlay, type DebriefRoutes } from './debriefMap';
import { describeAction, legPoints, trailLegs } from './replay';
import { Btn } from './screens';
import { useChartBase } from './ShipMap';
import type { ChartFrame } from './shipChart';
import { BEST, Timeline, YOU } from './Timeline';
import { useModal } from './useModal';

/** Seconds per step when the replay plays. */
const STEP_SECONDS = 0.8;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Stars({ n }: { n: 0 | 1 | 2 | 3 }) {
  return (
    <span className="stars" role="img" aria-label={`${n} of 3 stars`} title="1 star: escaped. 2: within one rescue of the best. 3: the best possible result.">
      {[1, 2, 3].map((i) => <span key={i} className={i <= n ? 'star-slot on' : 'star-slot'} style={{ '--i': i - 1 } as React.CSSProperties}><Icon name="star" className={i <= n ? 'star on' : 'star'} /></span>)}
    </span>
  );
}

export function Debrief(props: { session: GameSession; onBack(): void; onRestart(): void; onNewGame(): void; onMainMenu(): void; onComputer?(): void }) {
  const { session } = props;
  const m = session.map;
  const ref = useModal<HTMLDivElement>(props.onBack);
  const titleId = useId();

  // Everything shown is derived here from the rules (replays) and the DP (outlook per step).
  const d = useMemo(() => debrief(m.logical, m.solution, session.actions), [m, session.actions]);
  const ins = useMemo(() => insights(d, (r) => roomLabel(m.logical.rooms[r]!.type)), [d, m]);
  const routes = useMemo<DebriefRoutes>(() => {
    const best = routeLegs(m.geometry, m.logical, m.solution.actions);
    return {
      you: trailLegs(session.trail, session.actions.length),
      best: legPoints(best),
      youRescues: [null, ...session.actions.map((a) => (a.kind === 'rescue' ? a.astronaut : null))],
      bestRescues: [null, ...best.map((l) => l.astronaut ?? null)],
    };
  }, [m, session]);
  const N = Math.max(d.you.steps.length, d.best.steps.length) - 1;

  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const tRef = useRef(0);
  tRef.current = t;

  // One orchestrated moment: the replay starts by itself shortly after the debrief opens.
  // ...unless the player has already taken control of the replay.
  const touched = useRef(false);
  useEffect(() => {
    if (reducedMotion()) return;
    const id = setTimeout(() => { if (!touched.current) setPlaying(true); }, 700);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const reduced = reducedMotion();
    let raf = 0, last = performance.now(), acc = 0;
    const tick = (stamp: number) => {
      // A frame's timestamp can precede the loop's start: never step backwards.
      const dt = Math.max(0, Math.min(0.1, (stamp - last) / 1000)); last = Math.max(last, stamp);
      let next = tRef.current;
      if (reduced) { acc += dt; if (acc >= STEP_SECONDS) { acc = 0; next = Math.floor(next) + 1; } }
      else next += dt / STEP_SECONDS;
      if (next >= N) { setT(N); setPlaying(false); return; }
      setT(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, N]);

  const seek = useCallback((k: number) => { touched.current = true; setPlaying(false); setT(Math.max(0, Math.min(N, k))); }, [N]);
  const toggle = () => { touched.current = true; if (tRef.current >= N) setT(0); setPlaying((p) => !p); };
  const onKey = (e: React.KeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (e.code === 'ArrowRight') { e.preventDefault(); seek(Math.floor(t) + 1); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); seek(Math.ceil(t) - 1); }
    else if (e.code === 'Home') { e.preventDefault(); seek(0); }
    else if (e.code === 'End') { e.preventDefault(); seek(N); }
    else if (e.code === 'Space' && tag !== 'BUTTON') { e.preventDefault(); toggle(); }
  };

  // Stars are awarded one by one as the debrief opens (sound and a small pop each).
  useEffect(() => {
    const ids = Array.from({ length: d.stars }, (_, i) => window.setTimeout(() => audio.play('star', { pitch: 1 + i * 0.12 }), 950 + i * 280));
    return () => ids.forEach(clearTimeout);
  }, [d.stars]);
  // Each replay step ticks, higher with more battery left; a decision that cost rescues sounds low.
  const costlySteps = useMemo(() => new Set(d.costly.map((c) => c.index)), [d]);
  const lastStep = useRef(0);
  const kNow = Math.max(0, Math.min(N, Math.floor(t)));
  useEffect(() => {
    if (kNow === lastStep.current) return;
    lastStep.current = kNow;
    if (costlySteps.has(kNow)) audio.play('costly');
    else {
      const st = d.you.steps[Math.min(kNow, d.you.steps.length - 1)]!.state;
      audio.play('replayStep', { pitch: 0.8 + 0.6 * (st.battery / m.logical.battery) });
    }
  }, [kNow]); // eslint-disable-line react-hooks/exhaustive-deps

  const base = useChartBase(m);
  const frameRef = useRef<ChartFrame | null>(null);
  const k = Math.max(0, Math.min(N, Math.floor(t)));
  const youStep = d.you.steps[Math.min(k, d.you.steps.length - 1)]!;
  const bestStep = d.best.steps[Math.min(k, d.best.steps.length - 1)]!;
  const roomBefore = (steps: typeof d.you.steps, i: number) => steps[Math.max(0, i - 1)]!.state.room;
  const now = (steps: typeof d.you.steps) => (k >= steps.length ? 'Done' : describeAction(m.logical, steps[k]!.action, roomBefore(steps, k)));
  const won = d.you.escaped;

  return (
    <div className="screen dim" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKey}>
      <div className="plate debrief">
        <header className="plate-head">
          <h2 id={titleId}>Debrief</h2>
          <span className="plate-meta db-meta"><Stars n={d.stars} /><span className="db-verdict">{d.optimal ? 'Optimal' : won ? 'Escaped' : 'Stranded'}</span></span>
        </header>

          <div className="terminal db-map" aria-label="Replay of both routes on the ship plan">
            <ArtCanvas
              className="terminal-screen"
              animate={playing && !reducedMotion()}
              redrawKey={playing ? "playing" : `${t}`}
              draw={(ctx, w, h, time) => {
                const b = base(w, h);
                frameRef.current = b.frame;
                ctx.drawImage(b.canvas, 0, 0, w, h);
                drawDebriefOverlay(ctx, m, b.frame, routes, t, time);
              }}
            />
            <div className="scanlines" aria-hidden="true" />
            <div className="db-key" aria-hidden="true">
              <span><i className="key-you" />You</span>
              <span><i className="key-best" />Best route</span>
            </div>
          </div>
          <div className="terminal db-chart">
            <Timeline map={m.logical} you={d.you.steps} best={d.best.steps} t={t} onSeek={seek} />
          </div>

        <div className="db-transport" role="group" aria-label="Replay">
          <button className="tp-btn" onClick={() => seek(0)} aria-label="Back to the start">⏮</button>
          <button className="tp-btn" onClick={() => seek(Math.ceil(t) - 1)} aria-label="Previous step">◀</button>
          <button className="tp-btn play" data-autofocus onClick={toggle} title="Space: play or pause. Arrow keys: step. Home/End: start or end." aria-label={playing ? 'Pause the replay' : 'Play the replay'}>{playing ? '❚❚' : '▶'}</button>
          <button className="tp-btn" onClick={() => seek(Math.floor(t) + 1)} aria-label="Next step">▶▶</button>
          <span className="tp-step" aria-live="polite">Step <b>{k}</b>/{N}</span>
          <span className="tp-now you" title={now(d.you.steps)}><i style={{ background: YOU }} /><span>{now(d.you.steps)}</span> <b>{youStep.state.battery}</b></span>
          <span className="tp-now best" title={now(d.best.steps)}><i className="dash" style={{ borderColor: BEST }} /><span>{now(d.best.steps)}</span> <b>{bestStep.state.battery}</b></span>
          <span className="tp-keys" aria-hidden="true"><Keycap wide>Space</Keycap><Keycap>←</Keycap><Keycap>→</Keycap></span>
        </div>

        <table className="db-score">
          <caption className="sr-only">Your run compared with the best route</caption>
          <thead><tr><th /><th scope="col">Rescued</th><th scope="col">Battery left</th><th scope="col">Room entries</th><th scope="col">Re-entries</th></tr></thead>
          <tbody>
            <tr className="you"><th scope="row"><i style={{ background: YOU }} />You</th><td data-testid="db-you-rescued">{d.you.rescued}</td><td>{d.you.remaining}</td><td>{d.you.transitions}</td><td>{d.you.revisits}</td></tr>
            <tr className="best"><th scope="row"><i className="dash" style={{ borderColor: BEST }} />Best route</th><td data-testid="db-best-rescued">{d.best.rescued}</td><td>{d.best.remaining}</td><td>{d.best.transitions}</td><td>{d.best.revisits}</td></tr>
          </tbody>
        </table>
        {ins.filter((i) => i.kind === 'dp').map((i) => (
          <p key={i.text} className="db-dp"><Icon name="bolt" /><span>{i.text}{props.onComputer && <> <button className="ins-link dp-link" onClick={props.onComputer}>How does it know?</button></>}</span></p>
        ))}
        <div className="db-bottom">
          <ol className="db-insights" aria-label="What the ship's computer found">
            {ins.filter((i) => i.kind !== 'dp').map((i: Insight) => (
              <li key={i.text} className={`ins ${i.kind}`}>
                <Icon name={i.kind === 'costly' ? 'warning' : i.kind === 'dp' ? 'bolt' : i.kind === 'summary' ? (d.optimal ? 'star' : 'rescue') : i.kind === 'rooms' ? 'door' : 'corridor'} />
                {i.step !== null ? <button className="ins-link" onClick={() => seek(i.step!)}>{i.text}<span className="ins-go">Show step {i.step}</span></button> : <span>{i.text}</span>}
              </li>
            ))}
          </ol>
        </div>

        <div className="end-actions db-actions">
          <Btn kind="primary" onClick={props.onRestart}>Retry this map</Btn>
          <Btn onClick={props.onNewGame}>New map</Btn>
          <Btn onClick={props.onBack}>Back</Btn>
        </div>
      </div>
    </div>
  );
}

/**
 * If a run's action log can't be replayed (it never happens in normal play), show a clear message
 * instead of a blank screen: the result screen and the rest of the game stay usable.
 */
export class DebriefBoundary extends Component<{ children: ReactNode; onBack(): void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="screen dim" role="alertdialog" aria-modal="true" aria-labelledby="db-fail">
        <div className="plate confirm">
          <header className="plate-head"><h2 id="db-fail"><Icon name="warning" className="confirm-icon" />Debrief unavailable</h2></header>
          <p className="confirm-body">The ship's computer couldn't replay this run, so it won't show an analysis it can't stand behind.</p>
          <div className="confirm-actions"><Btn kind="primary" data-autofocus onClick={this.props.onBack}>Back</Btn></div>
        </div>
      </div>
    );
  }
}
