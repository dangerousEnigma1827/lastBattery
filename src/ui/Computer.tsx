import { useId, useMemo } from 'react';
import { EXAMPLE_MAP, EXAMPLE_NAMES, exampleFacts } from '../core/example';
import { dpTrace } from '../core/dpTrace';
import { Icon } from './art';
import { DPSim, Formulation } from './DPSim';
import { Btn } from './screens';
import { useModal } from './useModal';

const name = (r: number) => EXAMPLE_NAMES[r]!;

/**
 * "How the ship's computer thinks": the same DP, on a ship small enough to read every cell. Laid out
 * as the ship's terminal: the formulation and the plain explanation beside the live table, all
 * within the viewport (each column scrolls on its own only if it has to).
 */
export function ShipsComputer({ onBack }: { onBack(): void }) {
  const ref = useModal<HTMLDivElement>(onBack);
  const titleId = useId();
  const f = useMemo(exampleFacts, []);
  const trace = useMemo(() => dpTrace(f.exp, EXAMPLE_MAP.battery), [f]);
  const crewIn = (room: number) => EXAMPLE_MAP.astronauts.filter((a) => a.room === room).length;
  const firstBest = f.best.actions[0]!;
  return (
    <div className="screen dim brief-screen" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="plate briefing computer">
        <header className="plate-head">
          <h2 id={titleId}><Icon name="bolt" className="cpu-icon" />How the ship's computer thinks</h2>
          <span className="plate-meta"><Btn data-autofocus onClick={onBack}>Back</Btn></span>
        </header>
        <div className="brief-body">
          <section className="brief-text" aria-label="Dynamic Programming, explained">
            <p className="brief-lead">
              <b>Dynamic Programming</b> solves a big problem by solving small ones once and reusing the answers. Here: a ship with 4 rooms, {EXAMPLE_MAP.astronauts.length} crew
              and {EXAMPLE_MAP.battery} battery. Laboratory ({crewIn(2)} crew) – Cryo Bay (start) – Medbay ({crewIn(1)} crew) – Escape Pod.
            </p>
            <Formulation trace={trace} map={EXAMPLE_MAP} name={name} />
            <ol className="cpu-steps">
              <li><h3>A situation is where you are and who you've rescued</h3><p>That pair is the state <code>(room, R)</code>. Crew in the same room are interchangeable, so the computer only needs <b>{f.exp.statesReached}</b> states here.</p></li>
              <li><h3>Every move or rescue costs 1</h3><p>So the computer fills the table in waves: everything 1 battery away, then 2, and so on. The first time a cell fills is its cheapest.</p></li>
              <li><h3>The answer is read from the pod column</h3><p>The most crew whose cell fits {EXAMPLE_MAP.battery} battery: <b>{f.best.rescued} rescued</b>, using all {f.best.spent} battery.</p></li>
              <li className="cpu-why"><h3><Icon name="warning" />Why a sensible move can cost you</h3>
                <p>The best plan from any situation is built from the best plans after it (<b>optimal substructure</b>), so at every moment the computer knows how many rescues are
                  still possible. At the start: <b>{f.atStart.rescued}</b>. Walk to the nearest astronaut first (Medbay) and it drops to <b>{f.afterMedbay?.rescued ?? 0}</b>: there is no longer
                  enough battery to collect the {crewIn(2)} in the Laboratory and still reach the pod. Go to the {firstBest.kind === 'enter' ? name(firstBest.to) : 'Laboratory'} first and it stays at <b>{f.afterBestFirst?.rescued ?? 0}</b>.
                  Your debrief shows this same calculation for your own run.</p></li>
            </ol>
          </section>
          <section className="brief-sim terminal-panel" aria-label="The DP table filling for the example ship">
            <DPSim trace={trace} map={EXAMPLE_MAP} name={name} label="The DP table for the example ship" />
          </section>
        </div>
      </div>
    </div>
  );
}
