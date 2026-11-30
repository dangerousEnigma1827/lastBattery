import { Component, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { audio } from '../audio/engine';
import { debrief, insights, type RunStep } from '../core/debrief';
import { explainDecision, mapTrace, maskInWords } from '../core/dpTrace';
import type { Action } from '../core/rules';
import { popcount } from '../core/solver';
import { roomLabel } from '../game/hud';
import type { GameSession } from '../game/session';
import { routeLegs } from '../gen/paths';
import { ArtCanvas, Icon, Keycap } from './art';
import { drawDebriefOverlay, type DebriefRoutes } from './debriefMap';
import { DPSim } from './DPSim';
import { Progress } from './Progress';
import { describeAction, legPoints, trailLegs } from './replay';
import { Btn } from './screens';
import { useChartBase } from './ShipMap';
import { panelId, tabId, Tabs } from './Tabs';
import { useModal } from './useModal';

/** Seconds per step when the replay plays. */
const STEP_SECONDS = 0.8;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Section = 'outcome' | 'routes' | 'decisions' | 'dp' | 'progress';

export function Stars({ n }: { n: 0 | 1 | 2 | 3 }) {
  return (
    <span className="stars" role="img" aria-label={`${n} of 3 stars`} title="1 star: escaped. 2: within one rescue of the optimal result. 3: the optimal result.">
      {[1, 2, 3].map((i) => <span key={i} className={i <= n ? 'star-slot on' : 'star-slot'} style={{ '--i': i - 1 } as React.CSSProperties}><Icon name="star" className={i <= n ? 'star on' : 'star'} /></span>)}
    </span>
  );
}

/** Small pips: `n` of `of`, filled in a route's colour (crew saved per room). */
function Pips({ n, of, who }: { n: number; of: number; who: 'you' | 'dp' }) {
  return <span className={`pips ${who}`} aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span>;
}

/**
 * Dynamic Programming Analysis, after every run: the outcome, your route against the Optimal Route (DP),
 * the decisions that lowered what you could achieve, how the DP worked that out, and the run step by step.
 * Five sections of one analysis that share a single replay cursor; every number comes from the rules
 * (replays of both action lists) and the DP (a search from each state).
 */
export function DPAnalysis(props: { session: GameSession; onBack(): void; onRestart(): void; onNewGame(): void; onMainMenu(): void; onComputer?(): void; initialSection?: Section }) {
  const { session } = props;
  const m = session.map;
  const L = m.logical;
  const name = useCallback((r: number) => roomLabel(L.rooms[r]!.type), [L]);
  const act = (a: Action | null, before = L.start) => describeAction(L, a, before);
  /** A move as a verb phrase ("enter the Medbay"), for sentences like "the DP's best move was to ...". */
  const verb = (a: Action) => a.kind === 'enter' ? `enter ${name(a.to)}` : a.kind === 'rescue' ? `rescue someone in ${name(L.astronauts[a.astronaut]!.room)}` : 'launch the escape pod';
  const ref = useModal<HTMLDivElement>(props.onBack);
  const titleId = useId();
  const tabsId = `${titleId}-s`;

  const d = useMemo(() => debrief(L, m.solution, session.actions), [L, m.solution, session.actions]);
  const ins = useMemo(() => insights(d, name), [d, name]);
  const routes = useMemo<DebriefRoutes>(() => {
    const best = routeLegs(m.geometry, L, m.solution.actions);
    return {
      you: trailLegs(session.trail, session.actions.length),
      best: legPoints(best),
      youRescues: [null, ...session.actions.map((a) => (a.kind === 'rescue' ? a.astronaut : null))],
      bestRescues: [null, ...best.map((l) => l.astronaut ?? null)],
      split: d.divergedAt,
    };
  }, [m, L, session, d.divergedAt]);
  const decisions = useMemo(() => d.costly.map((c) => explainDecision(L, d.you.steps, c.index)), [d, L]);
  const N = Math.max(d.you.steps.length, d.best.steps.length) - 1;
  const won = d.you.escaped;

  // ---- Sections (mounted on first visit, then kept, so the replay and the DP table keep their state)
  const [sec, setSecRaw] = useState<Section>(props.initialSection ?? 'outcome');
  const [visited, setVisited] = useState<ReadonlySet<Section>>(() => new Set([props.initialSection ?? 'outcome']));
  const setSec = useCallback((s: Section) => { setSecRaw(s); setVisited((v) => (v.has(s) ? v : new Set([...v, s]))); }, []);

  // ---- Replay (shared by Routes and Progression)
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const tRef = useRef(0);
  tRef.current = t;
  const touched = useRef(false);
  useEffect(() => {
    if (sec !== 'routes' || touched.current || reducedMotion()) return;
    const id = setTimeout(() => { if (!touched.current) { touched.current = true; setPlaying(true); } }, 600);
    return () => clearTimeout(id);
  }, [sec]);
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
  const showStep = (k: number) => { setSec('routes'); seek(k); };
  const onKey = (e: React.KeyboardEvent) => {
    if (sec !== 'routes' && sec !== 'progress') return;
    const el = e.target as HTMLElement;
    if (el.closest('.sim-grid, [role="tablist"]')) return; // those use the arrow keys themselves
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

  // ---- Which state the DP section explains: a chosen decision, else the start of the run.
  const [focus, setFocus] = useState(decisions.length ? 0 : -1); // index into decisions; -1 = the start
  const shown = focus >= 0 ? decisions[Math.min(focus, decisions.length - 1)] ?? null : null;
  const sel = shown ?? decisions[0] ?? null; // the Decisions section always details one decision
  const startTrace = useMemo(() => mapTrace(L), [L]);
  const trace = shown ? shown.trace : startTrace;
  const explainDP = (i: number) => { setFocus(i); setSec('dp'); };

  const base = useChartBase(m);
  const at = (steps: readonly RunStep[]) => steps[Math.min(k, steps.length - 1)]!;
  const nowYou = at(d.you.steps), nowBest = at(d.best.steps);
  const doing = (steps: readonly RunStep[]) => (k >= steps.length ? 'Finished' : act(steps[k]!.action, steps[Math.max(0, k - 1)]!.state.room));
  const summary = ins.find((i) => i.kind === 'summary')!.text;
  const findings = ins.filter((i) => i.kind !== 'summary' && i.kind !== 'dp');
  const dpLine = ins.find((i) => i.kind === 'dp')?.text;
  const split = d.divergedAt;
  const verdict = d.optimal ? 'Optimal' : won ? 'Escaped' : 'Stranded';
  const short = d.best.rescued - d.you.rescued;

  const transport = (
    <div className="db-transport" role="group" aria-label="Replay controls">
      <button className="tp-btn" onClick={() => seek(0)} aria-label="Replay from the start" title="Replay from the start (Home)"><Icon name="restart" /></button>
      <button className="tp-btn" onClick={() => seek(Math.ceil(t) - 1)} aria-label="Previous step" title="Previous step (←)"><Icon name="prev" /></button>
      <button className="tp-btn play" onClick={toggle} aria-label={playing ? 'Pause the replay' : 'Play the replay'} title={playing ? 'Pause (Space)' : 'Play (Space)'}><Icon name={playing ? 'pause' : 'play'} /></button>
      <button className="tp-btn" onClick={() => seek(Math.floor(t) + 1)} aria-label="Next step" title="Next step (→)"><Icon name="next" /></button>
      <span className="tp-step" aria-live="polite">Step <b>{k}</b> / {N}</span>
      <span className="tp-keys" aria-hidden="true"><Keycap wide>Space</Keycap><Keycap>←</Keycap><Keycap>→</Keycap></span>
    </div>
  );
  const panel = (s: Section, children: ReactNode) => visited.has(s) && (
    <div className={`an-panel an-${s}`} role="tabpanel" id={panelId(tabsId, s)} aria-labelledby={tabId(tabsId, s)} hidden={sec !== s} tabIndex={0}>{children}</div>
  );
  const num = (n: number, label: string) => <><span className="tab-num" aria-hidden="true">{n}</span>{label}</>;

  return (
    <div className="screen dim brief-screen" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKey}>
      <div className="plate analysis">
        <header className="plate-head">
          <h2 id={titleId}><Icon name="bolt" className="cpu-icon" /><span className="t-long">Dynamic Programming Analysis</span><span className="t-short" aria-hidden="true">DP Analysis</span></h2>
          <span className="plate-meta db-meta"><Stars n={d.stars} /><span className="db-verdict">{verdict}</span></span>
        </header>
        <Tabs<Section> idBase={tabsId} label="Analysis sections" value={sec} onChange={setSec} className="an-tabs" tabs={[
          { key: 'outcome', label: num(1, 'Outcome') },
          { key: 'routes', label: num(2, 'Routes') },
          { key: 'decisions', label: num(3, 'Decisions'), badge: decisions.length || undefined },
          { key: 'dp', label: num(4, 'How DP solved it') },
          { key: 'progress', label: num(5, 'Progression') },
        ]} />

        {panel('outcome', (
          <>
            <div className="oc-main">
              <div className={`oc-verdict ${d.optimal ? 'optimal' : won ? 'won' : 'lost'}`}>
                <span className="oc-result">{won ? 'Mission complete: you escaped' : 'Mission failed: stranded aboard'}</span>
                <p>{summary}</p>
              </div>
              <dl className="oc-stats">
                <div className="you"><dt>Crew rescued</dt><dd data-testid="db-you-rescued">{d.you.rescued}</dd><span>of {L.astronauts.length}</span></div>
                <div className="you"><dt>Battery remaining</dt><dd>{d.you.remaining}</dd><span>of {L.battery}</span></div>
                <div><dt>Mission result</dt><dd className="word">{won ? 'Escaped' : 'Stranded'}</dd><span>{won ? 'reached the escape pod' : d.podLostAt ? `pod lost at step ${d.podLostAt}` : 'pod not reached'}</span></div>
                <div className="dp"><dt>Maximum achievable rescues</dt><dd data-testid="db-best-rescued">{d.best.rescued}</dd><span>found by the DP solver</span></div>
                <div className={`dp wide${d.optimal ? ' match' : ''}`}><dt>Optimal result</dt><dd className="word">{d.best.rescued} rescued, {d.best.remaining} left</dd>
                  <span>{d.optimal ? 'you matched it exactly' : won && short === 0 ? `same crew, ${d.best.remaining - d.you.remaining} battery less left` : `you were ${short} ${short === 1 ? 'rescue' : 'rescues'} short`}</span></div>
              </dl>
            </div>
            <div className="oc-side">
              <section className="oc-rooms" aria-labelledby={`${titleId}-rooms`}>
                <h3 className="an-h" id={`${titleId}-rooms`}>Crew saved, room by room</h3>
                <div className="oc-legend" aria-hidden="true"><span className="you"><i />Your Route</span><span className="dp"><i />Optimal Route (DP)</span></div>
                <ul className="room-tally">
                  {d.rooms.map((r) => (
                    <li key={r.room}><span className="rt-name">{name(r.room)}</span><span className="rt-row"><Pips n={r.you} of={r.crew} who="you" /><b>{r.you}</b></span><span className="rt-row"><Pips n={r.best} of={r.crew} who="dp" /><b>{r.best}</b></span>
                      <span className="sr-only">{`${name(r.room)}: ${r.crew} crew; you rescued ${r.you}, the optimal route ${r.best}.`}</span></li>
                  ))}
                </ul>
              </section>
              <section className="oc-findings" aria-labelledby={`${titleId}-found`}>
                <h3 className="an-h" id={`${titleId}-found`}>What the DP found</h3>
                <ul>
                  {findings.length === 0 && <li className="ins"><Icon name="check" />Every step kept the maximum achievable result.</li>}
                  {findings.map((f) => (
                    <li key={f.text} className={`ins ${f.kind}`}><Icon name={f.kind === 'costly' ? 'warning' : 'route'} />
                      {f.step !== null ? <button className="ins-link" onClick={() => setSec('decisions')}>{f.text}</button> : <span>{f.text}</span>}</li>
                  ))}
                </ul>
                {dpLine && <p className="oc-dp">{dpLine}</p>}
              </section>
            </div>
          </>
        ))}

        {panel('routes', (
          <>
            <div className="terminal an-map">
              <ArtCanvas
                className="terminal-screen"
                label="Ship plan: your route and the optimal route (DP)"
                animate={sec === 'routes' && playing && !reducedMotion()}
                redrawKey={`${sec}|${playing ? 'playing' : t}`}
                draw={(ctx, w, h, time) => {
                  const b = base(w, h);
                  ctx.drawImage(b.canvas, 0, 0, w, h);
                  drawDebriefOverlay(ctx, m, b.frame, routes, t, time);
                }}
              />
              <div className="db-key" aria-hidden="true">
                <span><i className="key-you" />Your Route</span>
                <span><i className="key-best" />Optimal Route (DP)</span>
                {split !== null && <span><i className="key-split" />Routes split</span>}
              </div>
            </div>
            <div className="an-side">
              <div className="now-card you">
                <span className="now-who"><i />Your Route</span>
                <span className="now-act">{doing(d.you.steps)}</span>
                <span className="now-nums"><span>Battery <b>{nowYou.state.battery}</b></span><span>Rescued <b>{nowYou.state.rescues}</b></span><span>Max achievable <b className={costlySteps.has(k) ? 'dropped' : ''}>{nowYou.outlook ? nowYou.outlook.rescued : 'pod lost'}</b></span></span>
              </div>
              <div className="now-card best">
                <span className="now-who"><i />Optimal Route (DP)</span>
                <span className="now-act">{doing(d.best.steps)}</span>
                <span className="now-nums"><span>Battery <b>{nowBest.state.battery}</b></span><span>Rescued <b>{nowBest.state.rescues}</b></span><span>Max achievable <b>{d.best.rescued}</b></span></span>
              </div>
              {transport}
              <div className={`split-card${split === null ? ' same' : ''}`}>
                {split === null ? (
                  <p><Icon name="check" />Your route matched the Optimal Route (DP) move for move.</p>
                ) : (
                  <>
                    <h3 className="an-h"><Icon name="split" />Where the routes split: step {split}</h3>
                    <p><b className="c-you">You:</b> {d.you.steps[split] ? act(d.you.steps[split]!.action, d.you.steps[split - 1]!.state.room) : 'your run had ended'}.{' '}
                      <b className="c-dp">Optimal Route (DP):</b> {d.best.steps[split] ? act(d.best.steps[split]!.action, d.best.steps[split - 1]!.state.room) : 'its run had ended'}.</p>
                    <p className="split-why">{costlySteps.has(split)
                      ? `This move lowered the maximum achievable rescues from ${d.you.steps[split - 1]!.outlook?.rescued} to ${d.you.steps[split]!.outlook?.rescued ?? 'none (the pod went out of reach)'}.`
                      : 'Splitting here did not lower what you could still achieve: from this point a different optimal route was still open.'}</p>
                    <button className="ins-link go" onClick={() => seek(split)}>Go to step {split}</button>
                  </>
                )}
                <p className="an-note">More than one optimal route can exist. This is the one the DP solver reconstructed.</p>
              </div>
            </div>
          </>
        ))}

        {panel('decisions', (
          decisions.length === 0 ? (
            <div className="db2-none big"><Icon name="check" />
              <p><b>No decision lowered what you could achieve.</b> The DP solver re-solved from every state of your run, and each of your steps kept the maximum achievable rescues where it was{won ? '' : ' until the battery ran out'}.</p>
            </div>
          ) : (
            <>
              <p className="an-intro">The DP solver re-solved the mission from every state of your run. These {decisions.length === 1 ? 'decision' : `${decisions.length} decisions`} lowered the maximum achievable rescues:</p>
              <div className="dec-md">
                <ol className="dec-index" aria-label="Costly decisions">
                  {decisions.map((e, i) => (
                    <li key={e.index}>
                      <button className={`dec-row${sel === e ? ' on' : ''}`} aria-pressed={sel === e} onClick={() => setFocus(i)} data-testid={`dec-${e.index}`}>
                        <span className="dec-step">Step {e.index}</span>
                        <span className="dec-what">{act(e.yours, e.before.room)}</span>
                        <span className="dec-drop"><b>{e.achievableBefore}</b><Icon name="next" /><b className="bad">{e.achievableAfter ?? 'pod lost'}</b></span>
                      </button>
                    </li>
                  ))}
                </ol>
                {sel && (() => {
                  const e = sel, i = decisions.indexOf(sel);
                  const lost = e.achievableAfter === null ? e.achievableBefore : e.achievableBefore - e.achievableAfter;
                  return (
                    <article className="dec" aria-live="polite">
                      <header className="dec-head">
                        <span className="dec-step">Step {e.index}</span>
                        <h4>{act(e.yours, e.before.room)}</h4>
                      </header>
                      <dl className="dec-nums">
                        <div><dt>Maximum achievable before</dt><dd>{e.achievableBefore}</dd></div>
                        <div><dt>…and after</dt><dd className="bad">{e.achievableAfter ?? 'pod lost'}</dd></div>
                        <div className="impact"><dt>Impact</dt><dd>{e.achievableAfter === null ? 'the escape pod went out of reach' : `${lost} fewer ${lost === 1 ? 'rescue' : 'rescues'} achievable`}</dd></div>
                      </dl>
                      {e.best && (
                        <p className="dec-best">
                          <span className="dec-tag">Why it mattered</span>In the {name(e.before.room)} with {maskInWords(L, e.before.rescued, name)} rescued and {e.before.battery} battery, the DP's best move was to <b>{verb(e.best)}</b>, which keeps <b>{e.bestAfter}</b> achievable.
                          {' '}After yours, {e.yours.kind === 'activatePod' ? `the run ended with ${e.achievableAfter} rescued.` : e.achievableAfter === null ? 'no sequence of moves reaches the escape pod any more.' : `whatever you did next, at most ${e.achievableAfter} could be saved.`}
                        </p>
                      )}
                      <div className="dec-actions">
                        <button className="ins-link" onClick={() => showStep(e.index)}>Show step {e.index} on the route</button>
                        <button className="ins-link" onClick={() => explainDP(i)}>See the DP calculation</button>
                      </div>
                    </article>
                  );
                })()}
              </div>
            </>
          )
        ))}

        {panel('dp', (
          <>
            <div className="an-dp-text">
              <div className="db2-dp-pick" role="group" aria-label="Explain the DP from">
                <button className={`chip${!shown ? ' on' : ''}`} aria-pressed={!shown} onClick={() => setFocus(-1)}>Start of the run</button>
                {decisions.map((e, i) => <button key={e.index} className={`chip${shown === e ? ' on' : ''}`} aria-pressed={shown === e} onClick={() => setFocus(i)}>Before step {e.index}</button>)}
              </div>
              {(() => {
                const room = shown ? shown.before.room : L.start, rescued = shown ? shown.before.rescued : 0, battery = shown ? shown.before.battery : L.battery;
                const answer = shown ? shown.achievableBefore : popcount(startTrace.answer?.mask ?? 0);
                return (
                  <ol className="dp-walk">
                    <li><h4>The state</h4>
                      <p>{shown ? `Before step ${shown.index} you` : 'At the start you'} were in <code>({name(room)}, R)</code> with R = {maskInWords(L, rescued, name)}{rescued ? ` (|R| = ${popcount(rescued)})` : ' (∅)'} and <b>{battery}</b> battery left.</p></li>
                    <li><h4>How it is evaluated</h4>
                      <p>The DP restarts from there with <code>dp[{name(room)}][R] = 0</code> and fills every state it can reach within {battery} battery, one wave per unit (each move or rescue +1): <b>{trace.order.length.toLocaleString('en-US')}</b> states, each settled once.</p></li>
                    <li><h4>What is still achievable</h4>
                      <p>Among the {name(L.pod)} states, the largest R with <code>dp[{name(L.pod)}][R] ≤ {battery}</code> has <b>|R| = {answer}</b>: the maximum achievable rescues from this state.</p></li>
                    {shown && (
                      <li className="dp-yours"><h4>Your move</h4>
                        <p>You chose to <b>{verb(shown.yours)}</b>. Re-solving from the state after it gives <b>{shown.achievableAfter ?? 'nothing: the escape pod is out of reach'}</b>{shown.achievableAfter !== null ? ` (${shown.achievableBefore - shown.achievableAfter} fewer)` : ''}.</p></li>
                    )}
                  </ol>
                );
              })()}
              <p className="db2-why"><b>Why the Optimal Route (DP) is optimal:</b> no rescued set larger than {d.best.rescued} reaches the {name(L.pod)} within {L.battery} battery, so no route can rescue more.
                Following each state's parent back to the start gives the route. Several routes can tie; the solver shows the first one it found.</p>
              {props.onComputer && <button className="ins-link dp-link" onClick={props.onComputer}>The DP Approach, step by step</button>}
            </div>
            <div className="terminal-panel an-sim">
              <DPSim key={shown ? shown.index : 'start'} trace={trace} map={L} name={name} compact
                label={shown ? `The DP table from your state before step ${shown.index}` : 'The DP table from the start of the run'} />
            </div>
          </>
        ))}

        {panel('progress', (
          <>
            <p className="an-intro">Your Route (solid) against the Optimal Route (DP, dashed), step by step. The third lane is the maximum achievable rescues, re-solved by the DP from each state; red markers are the decisions that lowered it.</p>
            <div className="terminal-panel an-chart"><Progress you={d.you.steps} best={d.best.steps} t={t} onSeek={seek} battery={L.battery} /></div>
            {transport}
          </>
        ))}

        <div className="end-actions db-actions">
          <Btn kind="primary" onClick={props.onRestart} title="Retry this map from the start"><Icon name="restart" />Retry this map</Btn>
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
export class DPAnalysisBoundary extends Component<{ children: ReactNode; onBack(): void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="screen dim" role="alertdialog" aria-modal="true" aria-labelledby="db-fail">
        <div className="plate confirm">
          <header className="plate-head"><h2 id="db-fail"><Icon name="warning" className="confirm-icon" />DP Analysis unavailable</h2></header>
          <p className="confirm-body">The DP solver couldn't replay this run, so it won't show an analysis it can't stand behind.</p>
          <div className="confirm-actions"><Btn kind="primary" data-autofocus onClick={this.props.onBack}>Back</Btn></div>
        </div>
      </div>
    );
  }
}
