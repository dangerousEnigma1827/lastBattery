// Debrief analysis: compares a run (the player's, or the solver's own route) with the optimum.
// Everything here is derived from the rules (replayed through rules.step) and the DP (explore
// from the exact state at each step); nothing is estimated. Pure: no DOM, no geometry.

import { bfsDistances, adjacency } from './graph';
import { initialState, isStranded, step, type Action, type RunState } from './rules';
import { bestWithin, canonicalMask, explore, type OptimalSolution } from './solver';
import type { LogicalMap, RoomId } from './types';

/** What is still achievable from a state, by the DP: the best final result reachable from here. */
export interface Outlook {
  /** Most astronauts rescued in total (including those already rescued) while still escaping. */
  readonly rescued: number;
  /** Battery left at launch for that best result (the DP's second tie-break). */
  readonly remaining: number;
}

/**
 * Best final result reachable from `state` (null when the pod can no longer be reached).
 * Runs the same BFS as the solver, starting from this exact state (rescues made canonically:
 * astronauts in one room are interchangeable, so only the count per room matters).
 */
export function outlookFrom(map: LogicalMap, state: RunState): Outlook | null {
  if (state.escaped) return { rescued: state.rescues, remaining: state.battery };
  if (isStranded(map, state)) return null;
  const exp = explore(map, state.battery, { room: state.room, mask: canonicalMask(map, state.rescued) });
  const best = bestWithin(exp, state.battery);
  return best && { rescued: best.rescued, remaining: best.remaining };
}

export interface RunStep {
  /** 0 = the start of the run, then one per action. */
  readonly index: number;
  readonly action: Action | null;
  readonly state: RunState;
  /** Room entries needed from this room to reach the escape pod (0 in the pod room). */
  readonly toPod: number;
  /** The DP's best final result from this state (null = the pod is out of reach). */
  readonly outlook: Outlook | null;
}

/** Replays `actions` through the rules from the map's start, analysing every state on the way. */
export function analyseRun(map: LogicalMap, actions: readonly Action[]): RunStep[] {
  const toPod = bfsDistances(adjacency(map), map.pod);
  let state = initialState(map);
  const steps: RunStep[] = [{ index: 0, action: null, state, toPod: toPod[state.room]!, outlook: outlookFrom(map, state) }];
  actions.forEach((action, i) => {
    const r = step(map, state, action);
    if (!r.ok) throw new Error(`action ${i} (${action.kind}) is not allowed by the rules: ${r.reason}`);
    state = r.state;
    steps.push({ index: i + 1, action, state, toPod: toPod[state.room]!, outlook: outlookFrom(map, state) });
  });
  return steps;
}

/** A step after which fewer rescues were possible than before it (exact, from the DP). */
export interface CostlyStep {
  readonly index: number;
  readonly action: Action;
  /** Room the action happened in (the room entered, for an entry). */
  readonly room: RoomId;
  readonly before: number;
  /** Best total still possible after the step; null = the pod went out of reach. */
  readonly after: number | null;
}

export interface RouteSummary {
  readonly steps: readonly RunStep[];
  readonly escaped: boolean;
  readonly rescued: number;
  readonly spent: number;
  readonly remaining: number;
  readonly transitions: number;
  /** Entries into a room that had already been entered (or started in) earlier in the run. */
  readonly revisits: number;
}

export interface RoomTally {
  readonly room: RoomId;
  readonly crew: number;
  readonly you: number;
  readonly best: number;
}

export interface Debrief {
  readonly you: RouteSummary;
  readonly best: RouteSummary;
  /** 3 = optimal, 2 = escaped within one rescue of the best, 1 = escaped, 0 = did not escape. */
  readonly stars: 0 | 1 | 2 | 3;
  readonly optimal: boolean;
  /** Decisions that lowered the best achievable result, in order. */
  readonly costly: readonly CostlyStep[];
  /** First step after which the pod could no longer be reached (null if it never happened). */
  readonly podLostAt: number | null;
  /** Rooms with crew: how many each route rescued there. */
  readonly rooms: readonly RoomTally[];
  /** States the DP compared to find the optimal route (for the explanation). */
  readonly statesCompared: number;
  /** First step where your route did something different from the displayed optimal route (null: never). */
  readonly divergedAt: number | null;
}

function summarise(map: LogicalMap, steps: readonly RunStep[]): RouteSummary {
  const last = steps[steps.length - 1]!.state;
  const seen = new Set<RoomId>([map.start]);
  let revisits = 0;
  for (const s of steps) {
    if (s.action?.kind !== 'enter') continue;
    if (seen.has(s.action.to)) revisits++;
    seen.add(s.action.to);
  }
  return {
    steps, escaped: last.escaped, rescued: last.rescues, spent: map.battery - last.battery,
    remaining: last.battery, transitions: last.transitions, revisits,
  };
}

const roomOfAction = (map: LogicalMap, a: Action, before: RunState): RoomId =>
  a.kind === 'enter' ? a.to : a.kind === 'rescue' ? map.astronauts[a.astronaut]!.room : before.room;

/** Same move in game terms: entering the same room, rescuing in the same room (crew there are interchangeable), or launching. */
const sameMove = (map: LogicalMap, a: Action, b: Action): boolean =>
  a.kind === b.kind && (a.kind === 'enter' ? a.to === (b as typeof a).to : a.kind === 'rescue' ? map.astronauts[a.astronaut]!.room === map.astronauts[(b as typeof a).astronaut]!.room : true);

/** First step (1-based) where the two routes differ; null if one is a prefix of the other's same moves and both end together. */
export function firstDivergence(map: LogicalMap, you: readonly RunStep[], best: readonly RunStep[]): number | null {
  const n = Math.max(you.length, best.length);
  for (let i = 1; i < n; i++) {
    const a = you[i]?.action ?? null, b = best[i]?.action ?? null;
    if (!a || !b || !sameMove(map, a, b)) return i;
  }
  return null;
}

/** Full comparison of the player's run with the solver's optimal route. */
export function debrief(map: LogicalMap, solution: OptimalSolution, playerActions: readonly Action[]): Debrief {
  const you = summarise(map, analyseRun(map, playerActions));
  const best = summarise(map, analyseRun(map, solution.actions));
  const costly: CostlyStep[] = [];
  let podLostAt: number | null = null;
  for (let i = 1; i < you.steps.length; i++) {
    const prev = you.steps[i - 1]!, cur = you.steps[i]!;
    const before = prev.outlook?.rescued ?? null;
    const after = cur.outlook?.rescued ?? null;
    if (before === null) continue; // already out of reach: nothing more to lose
    if (after === null && podLostAt === null) podLostAt = i;
    if (after === null || after < before) costly.push({ index: i, action: cur.action!, room: roomOfAction(map, cur.action!, prev.state), before, after });
  }
  const optimal = you.escaped && you.rescued === solution.rescued && you.remaining === solution.remaining;
  const stars = !you.escaped ? 0 : optimal ? 3 : you.rescued >= solution.rescued - 1 ? 2 : 1;
  const crewIn = new Map<RoomId, number>();
  for (const a of map.astronauts) crewIn.set(a.room, (crewIn.get(a.room) ?? 0) + 1);
  const savedIn = (mask: number) => {
    const m = new Map<RoomId, number>();
    map.astronauts.forEach((a) => { if (mask & (1 << a.id)) m.set(a.room, (m.get(a.room) ?? 0) + 1); });
    return m;
  };
  const youIn = savedIn(you.steps[you.steps.length - 1]!.state.rescued);
  const bestIn = savedIn(solution.finalState.rescued);
  const rooms = [...crewIn.entries()].sort((a, b) => a[0] - b[0])
    .map(([room, crew]) => ({ room, crew, you: youIn.get(room) ?? 0, best: bestIn.get(room) ?? 0 }));
  return { you, best, stars, optimal, costly, podLostAt, rooms, statesCompared: solution.statesReached, divergedAt: firstDivergence(map, you.steps, best.steps) };
}

/** A plain-language finding; `step` links it to a moment in the replay (null = the whole run). */
export interface Insight { readonly text: string; readonly step: number | null; readonly kind: 'summary' | 'costly' | 'rooms' | 'revisits' | 'dp' }

/** Plain-language findings, each built only from the debrief's numbers. */
export function insights(d: Debrief, name: (room: RoomId) => string): Insight[] {
  const out: Insight[] = [];
  const say = (text: string, kind: Insight['kind'], step: number | null = null) => out.push({ text, step, kind });
  const crew = (n: number) => `${n} ${n === 1 ? 'astronaut' : 'astronauts'}`;
  const you = d.you, best = d.best;
  if (d.optimal) say(`You matched the optimal result: ${crew(you.rescued)} rescued with ${you.remaining} battery left.`, 'summary');
  else if (you.escaped) say(`You escaped with ${crew(you.rescued)}; the maximum achievable on this map is ${crew(best.rescued)} with ${best.remaining} battery left.`, 'summary');
  else say(`You rescued ${crew(you.rescued)} but didn't reach the escape pod; the maximum achievable on this map is ${crew(best.rescued)}.`, 'summary');

  // The decisions that lowered what was still achievable (exact, from the DP at each step).
  for (const c of d.costly.slice(0, 3)) {
    const what = c.action.kind === 'enter' ? `Entering ${name(c.room)}` : c.action.kind === 'rescue' ? `Rescuing in ${name(c.room)}` : 'Launching';
    if (c.after === null) say(`${what} (step ${c.index}) put the escape pod out of reach.`, 'costly', c.index);
    else if (c.action.kind === 'activatePod') { const n = c.before - c.after; say(`You launched while ${n} more ${n === 1 ? 'astronaut' : 'astronauts'} could still have been saved.`, 'costly', c.index); }
    else say(`${what} (step ${c.index}) lowered the maximum achievable from ${c.before} to ${c.after} ${c.after === 1 ? 'rescue' : 'rescues'}.`, 'costly', c.index);
  }
  if (d.costly.length > 3) say(`${d.costly.length - 3} more ${d.costly.length - 3 === 1 ? 'decision' : 'decisions'} lowered it further.`, 'costly', d.costly[3]!.index);

  // Where the two routes spent their rescues.
  const skipped = d.rooms.filter((r) => r.best > r.you).sort((a, b) => b.best - b.you - (a.best - a.you));
  if (!d.optimal && skipped.length) {
    const r = skipped[0]!;
    say(`The optimal route (DP) rescued ${r.best} in ${name(r.room)}${r.you ? `, you rescued ${r.you}` : ', where you rescued nobody'}.`, 'rooms');
  }
  if (you.revisits > best.revisits) {
    say(`You re-entered rooms ${you.revisits} ${you.revisits === 1 ? 'time' : 'times'} (the optimal route: ${best.revisits}); each re-entry costs 1.`, 'revisits');
  }
  say(`To find the optimal route, the DP solver compared ${d.statesCompared.toLocaleString('en-US')} possible situations (room and rescues so far).`, 'dp');
  return out;
}
