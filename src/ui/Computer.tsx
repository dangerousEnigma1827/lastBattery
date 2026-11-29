import { useId, useMemo } from 'react';
import { EXAMPLE_MAP, EXAMPLE_NAMES, exampleFacts } from '../core/example';
import { canonicalMask, distAt, INF } from '../core/solver';
import { crewSuit, Icon } from './art';
import { Btn } from './screens';
import { useModal } from './useModal';

const crewIn = (room: number) => EXAMPLE_MAP.astronauts.filter((a) => a.room === room);

/** Who's rescued, in words, for a canonical mask of the example ship. */
function maskLabel(mask: number): string {
  if (!mask) return 'Nobody yet';
  const parts: string[] = [];
  for (const room of [1, 2]) {
    const n = crewIn(room).filter((a) => mask & (1 << a.id)).length;
    if (n) parts.push(`${n} in ${EXAMPLE_NAMES[room]}`);
  }
  return parts.join(' + ');
}

/** The example ship: four rooms in a line, crew drawn where they are. */
function ExampleShip() {
  const xs = [28, 128, 228, 328];
  const order = [2, 0, 1, 3]; // Laboratory - Cryo Bay - Medbay - Escape Pod, left to right
  const fill: Record<number, string> = { 0: '#c9dbe6', 1: '#bfe3d6', 2: '#d4cfe6', 3: '#f3d2b8' };
  return (
    <svg className="ex-ship" viewBox="0 0 420 118" role="img" aria-label="Example ship: Laboratory with 2 crew, Cryo Bay where you start, Medbay with 1 crew, then the Escape Pod. Each room is next to the ones beside it.">
      {[0, 1, 2].map((i) => <rect key={i} x={xs[i]! + 64} y={46} width={36} height={18} fill="#8f949b" stroke="#46434a" strokeWidth={3} />)}
      {order.map((room, i) => (
        <g key={room}>
          <rect x={xs[i]} y={18} width={66} height={74} rx={5} fill={fill[room]} stroke={room === 3 ? '#e2701d' : '#46434a'} strokeWidth={4} strokeDasharray={room === 3 ? '8 5' : undefined} />
          <text x={xs[i]! + 33} y={110} textAnchor="middle" className="ex-room">{EXAMPLE_NAMES[room]}</text>
          {crewIn(room).map((a, j) => (
            <g key={a.id} transform={`translate(${xs[i]! + 18 + j * 22},${40})`}>
              <circle r={8} fill={crewSuit(a.id).body} stroke="#2b2830" strokeWidth={2} />
              <rect x={-5} y={-3} width={10} height={5} rx={2.5} fill={crewSuit(a.id).visorDark} />
            </g>
          ))}
          {room === 0 && <g transform={`translate(${xs[i]! + 33},${62})`}><circle r={9} fill="#f5f2ea" stroke="#e2701d" strokeWidth={3} /><rect x={-6} y={-3.5} width={12} height={6} rx={3} fill="#9c4f0f" /></g>}
          {room === 0 && <text x={xs[i]! + 33} y={86} textAnchor="middle" className="ex-you">you</text>}
        </g>
      ))}
    </svg>
  );
}

/**
 * "How the ship's computer thinks": Dynamic Programming explained on a tiny ship, with every
 * number computed by the game's own solver.
 */
export function ShipsComputer({ onBack }: { onBack(): void }) {
  const ref = useModal<HTMLDivElement>(onBack);
  const titleId = useId();
  const f = useMemo(exampleFacts, []);
  const m = EXAMPLE_MAP;
  const V = m.rooms.length, K = m.astronauts.length;
  // Rows of the table: every canonical "who's rescued" the search can reach.
  const masks = useMemo(() => {
    const out: number[] = [];
    for (let mask = 0; mask < 1 << K; mask++) {
      if (canonicalMask(m, mask) !== mask) continue;
      if (m.rooms.some((r) => distAt(f.exp, mask, r.id) !== INF)) out.push(mask);
    }
    return out;
  }, [f, K, m]);
  const B = m.battery;
  const bestMask = f.best.finalState.rescued;
  const firstBest = f.best.actions[0]!;
  const firstBestRoom = firstBest.kind === 'enter' ? EXAMPLE_NAMES[firstBest.to] : '';

  return (
    <div className="screen dim" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="plate computer">
        <header className="plate-head">
          <h2 id={titleId}><Icon name="bolt" className="cpu-icon" />How the ship's computer thinks</h2>
          <span className="plate-meta"><Btn data-autofocus onClick={onBack}>Back</Btn></span>
        </header>
        <p className="cpu-lead">
          The ship's computer uses <b>Dynamic Programming</b>: it breaks the whole mission into small situations, works out the cheapest way to reach each one
          exactly once, and reuses those answers instead of trying every possible route. Here it is on a tiny ship with {V} rooms, {K} crew and {B} battery.
        </p>

        <div className="cpu-grid">
          <section className="cpu-ship">
            <ExampleShip />
            <p className="cpu-note">Entering a room costs 1. Rescuing costs 1. Corridors are free.</p>
          </section>

          <ol className="cpu-steps">
            <li>
              <h3>A situation is where you are and who you've rescued</h3>
              <p>That pair is the <b>state</b>. With {V} rooms and {K} crew there are at most {V} × 2<sup>{K}</sup> = {V * (1 << K)} states. Crew in the same room are
                interchangeable, so the computer only needs <b>{f.exp.statesReached}</b>.</p>
            </li>
            <li>
              <h3>Every move leads to a new situation, one battery further on</h3>
              <p>From each state you can enter a neighbouring room or rescue someone where you stand. Each costs exactly 1, so the computer explores outward in rings
                (breadth-first): the first time it reaches a state is the cheapest way there.</p>
            </li>
            <li>
              <h3>It remembers every answer: the table below</h3>
              <p>Each cell is the least battery spent to stand in that room having rescued that crew. Every cell is filled once, from a cell one battery cheaper. Reusing
                answers instead of recomputing them is what makes it Dynamic Programming.</p>
            </li>
            <li>
              <h3>The answer is read straight off the table</h3>
              <p>In the Escape Pod column, the most crew whose cell is within {B} battery: <b>{f.best.rescued} rescued</b> (cell {B - f.best.remaining}). Escaping
                alone would cost {f.podNobody}.</p>
            </li>
          </ol>

          <section className="cpu-table-wrap">
            <table className="cpu-table">
              <caption>Least battery spent to reach each state (from the real solver)</caption>
              <thead><tr><th scope="col">Rescued so far</th>{[2, 0, 1, 3].map((r) => <th key={r} scope="col">{EXAMPLE_NAMES[r]}</th>)}</tr></thead>
              <tbody>
                {masks.map((mask) => (
                  <tr key={mask}>
                    <th scope="row">{maskLabel(mask)}</th>
                    {[2, 0, 1, 3].map((r) => {
                      const d = distAt(f.exp, mask, r);
                      const answer = r === m.pod && mask === canonicalMask(m, bestMask);
                      return <td key={r} className={answer ? 'answer' : d === INF ? 'none' : d > B ? 'over' : ''}>{d === INF ? '–' : d}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="cpu-why">
            <h3><Icon name="warning" />Why a sensible move can cost you</h3>
            <p>
              The best plan from any situation is built from the best plans of the situations after it (<b>optimal substructure</b>). So at every moment the computer
              can say how many rescues are <b>still possible</b>. At the start it is {f.atStart.rescued}. Walk to the nearest astronaut first (Medbay) and it drops to{' '}
              <b>{f.afterMedbay?.rescued ?? 0}</b>: there is no longer enough battery to collect the {crewIn(2).length} in the Laboratory and still reach the pod. Go to the {firstBestRoom} first
              instead and it stays at <b>{f.afterBestFirst?.rescued ?? 0}</b>.
            </p>
            <p className="cpu-link">That is the dashed "Most still possible" line in your debrief: the same table, recomputed from where you actually stood.</p>
          </section>
        </div>

        <details className="cpu-formal">
          <summary>For CS students: the formulation</summary>
          <p>
            State <code>(room, R)</code> with <code>R</code> the set of rescued crew. <code>cost[(room, R)]</code> = least battery spent to reach it; start <code>cost[(start, ∅)] = 0</code>.
            Moves: <code>(u, R) → (v, R)</code> for each corridor-connected room <code>v</code>, and <code>(u, R) → (u, R ∪ {'{'}a{'}'})</code> for crew <code>a</code> in <code>u</code>, each costing 1, so
            breadth-first search settles every state at its minimum. Answer: the largest <code>|R|</code> with <code>cost[(pod, R)] ≤ B</code>, ties broken by most battery left. At most
            <code> V·2^K</code> states, <code>O(V·2^K·(degree + 1))</code> time; counting crew per room instead of naming them shrinks this to <code>V·∏(cᵣ + 1)</code>.
            "Still possible" is the same search started from the state you are in.
          </p>
        </details>

      </div>
    </div>
  );
}
