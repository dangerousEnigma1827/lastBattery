// A tiny ship used to explain the solver (the "ship's computer" screen). Every number the
// explanation shows is computed from it by the real solver, never written by hand.
//
//   Laboratory (2 crew) --- Cryo Bay (start) --- Medbay (1 crew) --- Escape Pod
//
// The nearest astronaut is in Medbay, on the way to the pod; the two in the Laboratory are the
// other way. With 7 battery, the best plan goes the "wrong" way first.

import { outlookFrom, type Outlook } from './debrief';
import { freezeMap } from './map';
import { initialState, step } from './rules';
import { distAt, explore, solve, type Exploration, type OptimalSolution } from './solver';
import type { LogicalMap } from './types';

export const EXAMPLE_NAMES = ['Cryo Bay', 'Medbay', 'Laboratory', 'Escape Pod'] as const;

export const EXAMPLE_MAP: LogicalMap = freezeMap({
  seed: 'example', version: 0,
  rooms: [{ id: 0, type: 'cryoBay' }, { id: 1, type: 'medbay' }, { id: 2, type: 'lab' }, { id: 3, type: 'escapePod' }],
  edges: [[0, 1], [0, 2], [1, 3]],
  start: 0, pod: 3,
  astronauts: [{ id: 0, room: 1 }, { id: 1, room: 2 }, { id: 2, room: 2 }],
  battery: 7,
});

export interface ExampleFacts {
  readonly exp: Exploration;
  readonly best: OptimalSolution;
  /** The DP's best still possible at the start (= the answer). */
  readonly atStart: Outlook;
  /** After the "reasonable" first move: walk into Medbay (the nearest astronaut). */
  readonly afterMedbay: Outlook | null;
  /** After the first move of the optimal plan. */
  readonly afterBestFirst: Outlook | null;
  /** Battery spent to reach the pod rescuing nobody, and rescuing everyone (from the table). */
  readonly podNobody: number;
  readonly podEveryone: number;
}

export function exampleFacts(): ExampleFacts {
  const m = EXAMPLE_MAP;
  const exp = explore(m);
  const best = solve(m, exp);
  const s0 = initialState(m);
  const afterMed = step(m, s0, { kind: 'enter', to: 1 });
  const afterFirst = step(m, s0, best.actions[0]!);
  if (!afterMed.ok || !afterFirst.ok) throw new Error('example moves must be legal');
  return {
    exp, best,
    atStart: outlookFrom(m, s0)!,
    afterMedbay: outlookFrom(m, afterMed.state),
    afterBestFirst: outlookFrom(m, afterFirst.state),
    podNobody: distAt(exp, 0, m.pod),
    podEveryone: distAt(exp, (1 << m.astronauts.length) - 1, m.pod),
  };
}
