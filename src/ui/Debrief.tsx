import { Component, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { audio } from '../audio/engine';
import { debrief, insights } from '../core/debrief';
import { explainDecision, mapTrace, maskBits, maskInWords } from '../core/dpTrace';
import type { Action } from '../core/rules';
import { canonicalMask, popcount } from '../core/solver';
import { roomLabel } from '../game/hud';
import type { GameSession } from '../game/session';
import { routeLegs } from '../gen/paths';
import { ArtCanvas, Icon, Keycap } from './art';
import { drawDebriefOverlay, type DebriefRoutes } from './debriefMap';
import { DPSim } from './DPSim';
import { BEST, Progress, YOU } from './Progress';
import { describeAction, legPoints, trailLegs } from './replay';
import { Btn } from './screens';
import { useChartBase } from './ShipMap';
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
  const L = m.logical;
  const name = useCallback((r: number) => roomLabel(L.rooms[r]!.type), [L]);
  const act = (a: Action | null, before = L.start) => describeAction(L, a, before);
  const ref = useModal<HTMLDivElement>(props.onBack);
  const titleId = useId();

  // Everything shown is derived from the rules (replays) and the DP (searches from each state).
  const d = useMemo(() => debrief(L, m.solution, session.actions), [L, m.solution, session.actions]);
  const ins = useMemo(() => insights(d, name), [d, name]);
  const routes = useMemo<DebriefRoutes>(() => {
    const best = routeLegs(m.geometry, L, m.solution.actions);
    return {
      you: trailLegs(session.trail, session.actions.length),
      best: legPoints(best),
      youRescues: [null, ...session.actions.map((a) => (a.kind === 'rescue' ? a.astronaut : null))],
      bestRescues: [null, ...best.map((l) => l.astronaut ?? null)],
    };
  }, [m, L, session]);
  const decisions = useMemo(() => d.costly.map((c) => explainDecision(L, d.you.steps, c.index)), [d, L]);
  const N = Math.max(d.you.steps.length, d.best.steps.length) - 1;

  // ---- Replay
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const tRef = useRef(0);
  tRef.current = t;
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
    const el = e.target as HTMLElement;
    if (el.closest('.sim-grid')) return; // the DP table uses the arrow keys itself
    if (e.code === 'ArrowRight') { e.preventDefault(); seek(Math.floor(t) + 1); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); seek(Math.ceil(t) - 1); }
    else if (e.code === 'Home') { e.preventDefault(); seek(0); }
    else if (e.code === 'End') { e.preventDefault(); seek(N); }
    else if (e.code === 'Space' && el.tagName !== 'BUTTON') { e.preventDefault(); toggle(); }
  };

  // ---- Sound: stars one by one; replay steps tick; costly steps sound low.
  useEffect(() => {
    const ids = Array.from({ length: d.stars }, (_, i) => window.setTimeout(() => audio.play('star', { pitch: 1 + i * 0.12 }), 950 + i * 280));
    return () => ids.forEach(clearTimeout);
  }, [d.stars]);
  const costlySteps = useMemo(() => new Set(d.costly.map((c) => c.index)), [d]);
  const k = Math.max(0, Math.min(N, Math.floor(t)));
  const lastStep = useRef(0);
  useEffect(() => {
    if (k === lastStep.current) return;
    lastStep.current = k;
    if (costlySteps.has(k)) audio.play('costly');
    else audio.play('replayStep', { pitch: 0.8 + 0.6 * (d.you.steps[Math.min(k, d.you.steps.length - 1)]!.state.battery / L.battery) });
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Which state the computer's table is shown for: a chosen decision, else the start.
  const [focus, setFocus] = useState(0); // index into decisions; -1 = the start of the run
  const shown = decisions.length ? (focus >= 0 ? decisions[Math.min(focus, decisions.length - 1)]! : null) : null;
  const trace = useMemo(() => (shown ? shown.trace : mapTrace(L)), [shown, L]);
  const startTrace = useMemo(() => mapTrace(L), [L]);

  const base = useChartBase(m);
  const at = (steps: typeof d.you.steps) => steps[Math.min(k, steps.length - 1)]!;
  const nowYou = at(d.you.steps), nowBest = at(d.best.steps);
  const doing = (steps: typeof d.you.steps) => (k >= steps.length ? 'Finished' : act(steps[k]!.action, steps[Math.max(0, k - 1)]!.state.room));
  const won = d.you.escaped;
  const summary = ins.find((i) => i.kind === 'summary')!.text;
  const roomsInsight = ins.find((i) => i.kind === 'rooms')?.text;
  const revisitInsight = ins.find((i) => i.kind === 'revisits')?.text;

  return (
    <div className="screen dim brief-screen" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKey}>
      <div className="plate debrief2">
        <header className="plate-head">
          <h2 id={titleId}>Debrief</h2>
          <span className="plate-meta db-meta"><Stars n={d.stars} /><span className="db-verdict">{d.optimal ? 'Optimal' : won ? 'Escaped' : 'Stranded'}</span></span>
        </header>
        <div className="db2-scroll">
          <p className="db2-summary"><Icon name={d.optimal ? 'star' : 'rescue'} />{summary}</p>
          <div className="db2-score" aria-label="Your run and the best route">
            <span className="sc you"><i />You<b data-testid="db-you-rescued">{d.you.rescued}</b>rescued · <b>{d.you.remaining}</b> battery left</span>
            <span className="sc best"><i />Best route<b data-testid="db-best-rescued">{d.best.rescued}</b>rescued · <b>{d.best.remaining}</b> battery left</span>
          </div>

          {/* 1. The replay */}
          <section className="db2-sec replay" aria-label="Replay: your route and the best route on the ship">
            <div className="terminal db2-map">
              <ArtCanvas
                className="terminal-screen"
                animate={playing && !reducedMotion()}
                redrawKey={playing ? 'playing' : `${t}`}
                draw={(ctx, w, h, time) => {
                  const b = base(w, h);
                  ctx.drawImage(b.canvas, 0, 0, w, h);
                  drawDebriefOverlay(ctx, m, b.frame, routes, t, time);
                }}
              />
              <div className="db-key" aria-hidden="true">
                <span><i className="key-you" />YOU · solid</span>
                <span><i className="key-best" />BEST · dashed</span>
              </div>
            </div>
            <div className="db2-now">
              <div className="now-step" aria-live="polite">Step <b>{k}</b> of {N}</div>
              <div className="now-card you">
                <span className="now-who"><i />You</span>
                <span className="now-act">{doing(d.you.steps)}</span>
                <span className="now-nums"><span>Battery <b>{nowYou.state.battery}</b></span><span>Rescued <b>{nowYou.state.rescues}</b></span><span>Still achievable <b className={costlySteps.has(k) ? 'dropped' : ''}>{nowYou.outlook ? nowYou.outlook.rescued : 'pod lost'}</b></span></span>
              </div>
              <div className="now-card best">
                <span className="now-who"><i />Best route</span>
                <span className="now-act">{doing(d.best.steps)}</span>
                <span className="now-nums"><span>Battery <b>{nowBest.state.battery}</b></span><span>Rescued <b>{nowBest.state.rescues}</b></span><span>Still achievable <b>{d.best.rescued}</b></span></span>
              </div>
              <div className="db-transport" role="group" aria-label="Replay controls">
                <button className="tp-btn" onClick={() => seek(0)} aria-label="Back to the start">⏮</button>
                <button className="tp-btn" onClick={() => seek(Math.ceil(t) - 1)} aria-label="Previous step">◀</button>
                <button className="tp-btn play" data-autofocus onClick={toggle} aria-label={playing ? 'Pause the replay' : 'Play the replay'}>{playing ? '❚❚' : '▶'}</button>
                <button className="tp-btn" onClick={() => seek(Math.floor(t) + 1)} aria-label="Next step">▶▶</button>
                <span className="tp-keys" aria-hidden="true"><Keycap wide>Space</Keycap><Keycap>←</Keycap><Keycap>→</Keycap></span>
              </div>
            </div>
          </section>

          {/* 2. Progression */}
          <section className="db2-sec" aria-label="Battery, rescues and what was still achievable, step by step">
            <h3 className="db2-h">How the run unfolded</h3>
            <div className="terminal-panel db2-progress"><Progress you={d.you.steps} best={d.best.steps} t={t} onSeek={seek} battery={L.battery} /></div>
          </section>

          {/* 3. Decisions that mattered */}
          <section className="db2-sec" aria-label="Decisions that changed the best possible result">
            <h3 className="db2-h">Decisions that mattered</h3>
            {decisions.length === 0 ? (
              <p className="db2-none"><Icon name="check" />No decision lowered what you could achieve: every step kept the best result possible{won ? '' : ' until the battery ran out'}.</p>
            ) : (
              <div className="dec-list">
                {decisions.slice(0, 4).map((e, i) => {
                  const lost = e.achievableAfter === null ? e.achievableBefore : e.achievableBefore - e.achievableAfter;
                  return (
                    <article key={e.index} className={`dec${focus === i ? ' focused' : ''}`}>
                      <header className="dec-head">
                        <span className="dec-step">Step {e.index}</span>
                        <h4>Your decision: {act(e.yours, e.before.room)}</h4>
                      </header>
                      <dl className="dec-nums">
                        <div><dt>Battery spent</dt><dd>{e.spent}</dd></div>
                        <div><dt>Most rescues achievable before</dt><dd>{e.achievableBefore}</dd></div>
                        <div><dt>…and after</dt><dd className="bad">{e.achievableAfter ?? 'pod lost'}</dd></div>
                        <div className="impact"><dt>Impact</dt><dd>{e.achievableAfter === null ? 'the escape pod went out of reach' : `${lost} fewer ${lost === 1 ? 'rescue' : 'rescues'} achievable`}</dd></div>
                      </dl>
                      {e.best && (
                        <p className="dec-best">
                          <span className="dec-tag">Best from here</span><b>{act(e.best, e.before.room)}</b>: keeps <b>{e.bestAfter}</b> achievable. From ({name(e.before.room)}, {maskBits(canonicalMask(L, e.before.rescued), L.astronauts.length)}) with {e.before.battery} battery,
                          the computer's best plan starts with this move and still saves {e.achievableBefore}. After yours, {e.yours.kind === 'activatePod' ? `the run ended with ${e.achievableAfter} rescued.` : e.achievableAfter === null ? 'no sequence of moves reaches the escape pod any more.' : `whatever you did next, at most ${e.achievableAfter} could be saved.`}
                        </p>
                      )}
                      <div className="dec-actions">
                        <button className="ins-link" onClick={() => { seek(e.index); setFocus(i); }}>Show step {e.index}</button>
                        <button className="ins-link" onClick={() => setFocus(i)} aria-pressed={focus === i}>The computer's table from here</button>
                      </div>
                    </article>
                  );
                })}
                {decisions.length > 4 && <p className="db2-more">{decisions.length - 4} more {decisions.length - 4 === 1 ? 'decision' : 'decisions'} lowered it further (marked on the chart above).</p>}
              </div>
            )}
            {(roomsInsight || revisitInsight) && <p className="db2-extra">{[roomsInsight, revisitInsight].filter(Boolean).join(' ')}</p>}
          </section>

          {/* 4. The DP */}
          <section className="db2-sec" aria-label="How the computer judged this">
            <h3 className="db2-h"><Icon name="bolt" />How the computer judged it</h3>
            <div className="db2-dp">
              <div className="db2-dp-text">
                {shown ? (
                  <>
                    <p>Before step {shown.index} you were in state <code>({name(shown.before.room)}, R = {maskBits(canonicalMask(L, shown.before.rescued), L.astronauts.length)})</code>: {maskInWords(L, shown.before.rescued, name)} rescued, {shown.before.battery} battery left.</p>
                    <p>The computer ran the same search from there: <code>dp[{name(shown.before.room)}][R] = 0</code>, then filled every state it could reach with that battery
                      ({shown.trace.order.length.toLocaleString('en-US')} states). The largest R reaching the pod within {shown.before.battery} has <b>|R| = {shown.achievableBefore}</b>: that is the "achievable before" number.
                      After your move it re-ran from your new state and the answer was <b>{shown.achievableAfter ?? 'nothing (the pod was out of reach)'}</b>.</p>
                  </>
                ) : (
                  <p>From the start, <code>dp[{name(L.start)}][∅] = 0</code>. The computer filled {startTrace.order.length.toLocaleString('en-US')} states; the largest rescued set R with <code>dp[{name(L.pod)}][R] ≤ {L.battery}</code> has
                    <b> |R| = {popcount(startTrace.answer!.mask)}</b>. {d.optimal ? 'Your route reached that answer cell exactly.' : ''}</p>
                )}
                <p className="db2-why"><b>Why the best route is optimal:</b> its final state is that answer cell, and no rescued set larger than {d.best.rescued} has a pod cell within your {L.battery} battery, so no route can do better.
                  Several routes can tie (other orders, or other crew in the same room); the computer shows the first one it found.</p>
                <div className="db2-dp-pick" role="group" aria-label="Show the table for">
                  <button className={`chip${!shown ? ' on' : ''}`} onClick={() => setFocus(-1)}>Start of the run</button>
                  {decisions.slice(0, 4).map((e, i) => <button key={e.index} className={`chip${shown === e ? ' on' : ''}`} onClick={() => setFocus(i)}>Before step {e.index}</button>)}
                </div>
                {props.onComputer && <button className="ins-link dp-link" onClick={props.onComputer}>How the ship's computer thinks (step by step)</button>}
              </div>
              <div className="terminal-panel db2-sim">
                <DPSim key={shown ? shown.index : 'start'} trace={trace} map={L} name={name} compact
                  label={shown ? `The DP table from your state before step ${shown.index}` : 'The DP table from the start of the run'} />
              </div>
            </div>
          </section>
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

