import { useEffect, useId, useMemo, useRef } from 'react';
import { mapTrace } from '../core/dpTrace';
import { popcount } from '../core/solver';
import { roomLabel } from '../game/hud';
import type { GameSession } from '../game/session';
import { Icon, Keycap } from './art';
import { DPSim, Formulation } from './DPSim';
import { Btn } from './screens';
import { useModal } from './useModal';

/**
 * Mission briefing, before every run: the ship's computer solves THIS map with Dynamic Programming
 * while the player watches. It shows the target (the best possible result), never the route.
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
        <div className="brief-body">
          <section className="brief-text" aria-label="What the ship's computer is doing">
            <p className="brief-lead">
              Before you go in, the ship's computer works out the <b>best possible result</b> for this ship using <b>Dynamic Programming</b>: it splits the mission into
              small situations, finds the cheapest way to reach each one exactly once, and reuses those answers instead of trying every route.
            </p>
            <ul className="brief-points">
              <li><b>A situation (state)</b> is the room you're in plus the crew you've rescued so far.</li>
              <li><b>Each cell</b> of the table is the least battery needed to reach that situation. Moving into a room or rescuing someone costs 1.</li>
              <li><b>The answer</b> is in the Escape Pod column: the most crew whose cell fits your battery.</li>
            </ul>
            <Formulation trace={trace} map={m} name={name} />
          </section>
          <section className="brief-sim terminal-panel" aria-label="The ship's computer filling its table for this ship">
            <DPSim trace={trace} map={m} name={name} label="The DP table for this ship: rows are rescued sets, columns are rooms, each cell is the least battery to reach that state" />
          </section>
        </div>
        <footer className="brief-foot">
          <p className="brief-target"><Icon name="star" />Best possible here: <b>{best} of {m.astronauts.length}</b> rescued{trace.answer ? <> with <b>{m.battery - trace.answer.value}</b> battery left</> : null}. Can you match the ship's computer?</p>
          <div className="brief-actions">
            <button className="text-link" onClick={onMainMenu}>Main menu</button>
            <Btn kind="primary" data-autofocus onClick={start}>Start mission <Keycap tone="orange" wide>Enter</Keycap></Btn>
          </div>
        </footer>
      </div>
    </div>
  );
}
