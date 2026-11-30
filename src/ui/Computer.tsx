import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import { EXAMPLE_MAP, EXAMPLE_NAMES, exampleFacts } from '../core/example';
import { dpTrace } from '../core/dpTrace';
import { Icon } from './art';
import { Complexity, DPSim, Formulation } from './DPSim';
import { panelId, tabId, Tabs } from './Tabs';
import { Btn } from './screens';
import { useModal } from './useModal';

const name = (r: number) => EXAMPLE_NAMES[r]!;

const NARROW = '(max-width: 1020px)';
/** True on screens too narrow to show the explanation and the live table side by side. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    (fn) => { if (typeof matchMedia !== 'function') return () => {}; const q = matchMedia(NARROW); q.addEventListener('change', fn); return () => q.removeEventListener('change', fn); },
    () => typeof matchMedia === 'function' && matchMedia(NARROW).matches,
    () => false,
  );
}
type CpuTab = 'formula' | 'steps' | 'size' | 'sim';

/**
 * "The DP Approach": the same DP, on a ship small enough to read every cell. The formulation and the
 * step-by-step explanation share one column as two tabs, beside the live table, so the page fits the
 * viewport instead of scrolling a long column.
 */
export function ShipsComputer({ onBack }: { onBack(): void }) {
  const ref = useModal<HTMLDivElement>(onBack);
  const titleId = useId();
  const f = useMemo(exampleFacts, []);
  const trace = useMemo(() => dpTrace(f.exp, EXAMPLE_MAP.battery), [f]);
  const crewIn = (room: number) => EXAMPLE_MAP.astronauts.filter((a) => a.room === room).length;
  const firstBest = f.best.actions[0]!;
  const [tab, setTab] = useState<CpuTab>('formula');
  const narrow = useNarrow();
  useEffect(() => { if (!narrow && tab === 'sim') setTab('formula'); }, [narrow, tab]); // the table is always beside the text on wide screens
  const tabsId = `${titleId}-t`;
  return (
    <div className="screen dim brief-screen" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="plate briefing computer">
        <header className="plate-head">
          <h2 id={titleId}><Icon name="bolt" className="cpu-icon" />The DP Approach</h2>
          <span className="plate-meta"><Btn data-autofocus onClick={onBack}>Back</Btn></span>
        </header>
        <div className={`brief-body${narrow ? ' cpu-narrow' : ''}${narrow && tab === 'sim' ? ' sim-open' : ''}`}>
          <section className="brief-text" aria-label="Dynamic Programming, explained">
            <p className="brief-lead">
              <b>Dynamic Programming</b> solves a big problem by solving small ones once and reusing the answers. Here: a ship with 4 rooms, {EXAMPLE_MAP.astronauts.length} crew
              and {EXAMPLE_MAP.battery} battery. Laboratory ({crewIn(2)} crew) – Cryo Bay (start) – Medbay ({crewIn(1)} crew) – Escape Pod.
            </p>
            <Tabs<CpuTab> idBase={tabsId} label="Explanation" value={tab} onChange={setTab} className="cpu-tabs"
              tabs={[{ key: 'formula', label: 'The formulation' }, { key: 'steps', label: 'How it solves' }, { key: 'size', label: 'Problem size' }, ...(narrow ? [{ key: 'sim' as const, label: 'Watch it solve' }] : [])]} />
            <div className="cpu-panel" role="tabpanel" id={panelId(tabsId, 'formula')} aria-labelledby={tabId(tabsId, 'formula')} hidden={tab !== 'formula'}>
              <Formulation trace={trace} map={EXAMPLE_MAP} name={name} />
            </div>
            <div className="cpu-panel" role="tabpanel" id={panelId(tabsId, 'size')} aria-labelledby={tabId(tabsId, 'size')} hidden={tab !== 'size'}>
              <Complexity map={EXAMPLE_MAP} reached={f.exp.statesReached} />
              <p className="cpu-note">The search only touches the states it can actually reach within the battery, so it settles <b>{f.exp.statesReached}</b> of them here, each once.</p>
            </div>
            <div className="cpu-panel" role="tabpanel" id={panelId(tabsId, 'steps')} aria-labelledby={tabId(tabsId, 'steps')} hidden={tab !== 'steps'}>
              <ol className="cpu-steps">
                <li><h3>A situation is where you are and who you've rescued</h3><p>That pair is the state <code>(room, R)</code>. Crew in the same room are interchangeable, so the solver only needs <b>{f.exp.statesReached}</b> states here.</p></li>
                <li><h3>Every move or rescue costs 1</h3><p>So the solver fills the table in waves: everything 1 battery away, then 2, and so on. The first time a cell fills is its cheapest.</p></li>
                <li><h3>The answer is read from the pod column</h3><p>The most crew whose cell fits {EXAMPLE_MAP.battery} battery: <b>{f.best.rescued} rescued</b>, using all {f.best.spent} battery.</p></li>
                <li className="cpu-why"><h3><Icon name="warning" />Why a sensible move can cost you</h3>
                  <p>The best plan from any situation is built from the best plans after it (<b>optimal substructure</b>), so at every moment the solver knows how many rescues are
                    still possible. At the start: <b>{f.atStart.rescued}</b>. Walk to the nearest astronaut first (Medbay) and it drops to <b>{f.afterMedbay?.rescued ?? 0}</b>: there is no longer
                    enough battery to collect the {crewIn(2)} in the Laboratory and still reach the pod. Go to the {firstBest.kind === 'enter' ? name(firstBest.to) : 'Laboratory'} first and it stays at <b>{f.afterBestFirst?.rescued ?? 0}</b>.
                    Your DP Analysis shows this same calculation for your own run.</p></li>
              </ol>
            </div>
          </section>
          {narrow ? (
            tab === 'sim' && (
              <section className="brief-sim terminal-panel" role="tabpanel" id={panelId(tabsId, 'sim')} aria-labelledby={tabId(tabsId, 'sim')}>
                <DPSim trace={trace} map={EXAMPLE_MAP} name={name} label="The DP table for the example ship" />
              </section>
            )
          ) : (
            <section className="brief-sim terminal-panel" aria-label="The DP table filling for the example ship">
              <DPSim trace={trace} map={EXAMPLE_MAP} name={name} label="The DP table for the example ship" />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
