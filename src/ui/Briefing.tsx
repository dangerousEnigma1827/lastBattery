import { useEffect, useId, useMemo, useRef } from 'react';
import { mapTrace } from '../core/dpTrace';
import { popcount } from '../core/solver';
import { roomLabel } from '../game/hud';
import type { GameSession } from '../game/session';
import { Icon, Keycap } from './art';
import { Complexity, Formulation } from './DPSim';
import { Btn } from './screens';
import { useModal } from './useModal';

/**
 * Mission briefing, before every run: the DP formulation for THIS ship, in plain words, and the result
 * the solver found (the target, never the route). The table-filling simulation lives on The DP Approach page.
 */
export function Briefing({ session, onStart, onMainMenu }: { session: GameSession; onStart(): void; onMainMenu(): void }) {
  const ref = useModal<HTMLDivElement>(onMainMenu);
  const titleId = useId();
  const m = session.map.logical;
  const trace = useMemo(() => mapTrace(m), [m]);
  const name = (r: number) => roomLabel(m.rooms[r]!.type);
  const best = trace.answer ? popcount(trace.answer.mask) : 0;
  // The key press that opened the briefing must not also start the mission: ignore the first moments.
  const ready = useRef(false);
  useEffect(() => { const id = setTimeout(() => { ready.current = true; }, 350); return () => clearTimeout(id); }, []);
  const start = () => { if (ready.current) onStart(); };
  return (
    <div className="screen dim brief-screen" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="plate briefing">
        <header className="plate-head">
          <h2 id={titleId}><Icon name="bolt" className="cpu-icon" />Mission briefing</h2>
          <span className="plate-meta brief-meta">{m.rooms.length} rooms · {m.astronauts.length} crew · battery {m.battery}</span>
        </header>
        <div className="brief-body brief-v2">
          <section className="brief-main" aria-labelledby={`${titleId}-dp`}>
            <h3 className="brief-h" id={`${titleId}-dp`}>The DP Approach</h3>
            <p className="brief-lead">
              Before you go in, <b>Dynamic Programming</b> solves this ship exactly. It describes every moment of the mission as a small
              situation, works out the <b>cheapest way to reach each one once</b>, and reuses those answers instead of trying every possible route.
            </p>
            <Formulation trace={trace} map={m} name={name} />
          </section>
          <aside className="brief-side" aria-label="This ship">
            <h3 className="brief-h">This ship</h3>
            <dl className="ship-facts">
              <div><dt>Rooms</dt><dd>{m.rooms.length}</dd></div>
              <div><dt>Crew aboard</dt><dd>{m.astronauts.length}</dd></div>
              <div><dt>Battery B</dt><dd>{m.battery}</dd></div>
              <div><dt>You start in</dt><dd className="room">{name(m.start)}</dd></div>
            </dl>
            <Complexity map={m} reached={trace.order.length} />
          </aside>
        </div>
        <footer className="brief-foot">
          <p className="brief-target" data-testid="brief-best"><Icon name="star" /><span>Best possible: <b>{best} of {m.astronauts.length}</b> rescued{trace.answer ? <>, <b>{m.battery - trace.answer.value}</b> battery left</> : null}. Can you match the optimal result?</span></p>
          <div className="brief-actions">
            <button className="text-link" onClick={onMainMenu}>Main menu</button>
            <Btn kind="primary" data-autofocus onClick={start}>Start mission <Keycap tone="orange" wide>Enter</Keycap></Btn>
          </div>
        </footer>
      </div>
    </div>
  );
}
