// HUD data derived from the session. Pure, so every number the player sees is testable and is
// always read from the same run state the rules produce (never tracked separately).

import { POD_ACTIVATION_COST, RESCUE_COST } from '../core/rules';
import { CORRIDOR } from '../core/transitions';
import type { Difficulty } from '../gen/difficulty';
import { ROOM_LABEL } from '../render/greybox';
import type { GameSession, SessionStatus } from './session';

export interface HudPrompt {
  readonly kind: 'rescue' | 'pod';
  readonly text: string;
  readonly enabled: boolean;
  /** Battery cost of the action (shown next to the key). */
  readonly cost: number;
}

export interface HudSnapshot {
  readonly status: SessionStatus;
  readonly battery: number;
  readonly maxBattery: number;
  readonly lowBattery: boolean;
  readonly rescued: number;
  readonly total: number;
  /** Astronauts still aboard (not yet rescued). */
  readonly remaining: number;
  readonly transitions: number;
  readonly roomName: string;
  /** Room type of the current room ('' in corridors): drives signage colour. */
  readonly roomType: string;
  readonly inCorridor: boolean;
  /** Rescue state per astronaut id (true = rescued), for the crew manifest. */
  readonly crew: readonly boolean[];
  /** The escape pod can no longer be reached; the run continues until the battery is spent. */
  readonly podLost: boolean;
  readonly objective: string;
  readonly prompt: HudPrompt | null;
  readonly seedCode: string;
  readonly difficulty: Difficulty;
  /** Most recent battery deduction (id increases per deduction so the UI can animate each one). */
  readonly lastDeduction: { readonly id: number; readonly kind: 'move' | 'rescue' } | null;
}

/** Low-battery threshold: 25% of the starting battery, but never less than 2. */
export const lowBatteryThreshold = (max: number) => Math.max(2, Math.ceil(max * 0.25));

export const roomLabel = (type: string) => ROOM_LABEL[type] ?? type;

export function buildHud(s: GameSession, difficulty: Difficulty, lastDeduction: HudSnapshot['lastDeduction']): HudSnapshot {
  const m = s.map.logical;
  const zone = s.zoneAt(s.pos);
  const inCorridor = zone === CORRIDOR;
  const total = m.astronauts.length;
  const inPodRoom = !inCorridor && zone === m.pod;
  const prompt: HudPrompt | null = !s.prompt || s.status !== 'playing' ? null
    : s.prompt.kind === 'pod' ? { kind: 'pod', text: 'Launch the escape pod', enabled: true, cost: POD_ACTIVATION_COST }
    : s.prompt.affordable ? { kind: 'rescue', text: 'Rescue this astronaut', enabled: true, cost: RESCUE_COST }
    : { kind: 'rescue', text: s.run.battery < RESCUE_COST ? 'Battery empty: no power to beam them out' : 'Step closer to reach them', enabled: false, cost: RESCUE_COST };
  const objective = s.status === 'escaped' ? 'Escaped!'
    : s.status === 'stranded' ? 'Battery depleted'
    : inPodRoom ? 'Launch the escape pod at the console'
    : s.podLost ? 'The escape pod is out of reach. Save who you can.'
    : 'Rescue astronauts, then reach the Escape Pod';
  return {
    status: s.status,
    battery: s.run.battery,
    maxBattery: m.battery,
    lowBattery: s.status === 'playing' && s.run.battery <= lowBatteryThreshold(m.battery),
    rescued: s.run.rescues,
    total,
    remaining: total - s.run.rescues,
    transitions: s.run.transitions,
    roomName: inCorridor ? 'Corridor' : roomLabel(m.rooms[zone]!.type),
    roomType: inCorridor ? '' : m.rooms[zone]!.type,
    inCorridor,
    crew: m.astronauts.map((_, id) => (s.run.rescued & (1 << id)) !== 0),
    podLost: s.podLost,
    objective,
    prompt,
    seedCode: s.map.seedCode,
    difficulty,
    lastDeduction,
  };
}

/** True when two snapshots would render identically (avoids needless React updates). */
export function sameHud(a: HudSnapshot, b: HudSnapshot): boolean {
  return a.status === b.status && a.battery === b.battery && a.rescued === b.rescued && a.roomName === b.roomName
    && a.objective === b.objective && a.prompt?.text === b.prompt?.text && a.lastDeduction?.id === b.lastDeduction?.id
    && a.podLost === b.podLost && a.prompt?.enabled === b.prompt?.enabled && a.seedCode === b.seedCode && a.difficulty === b.difficulty && a.maxBattery === b.maxBattery && a.transitions === b.transitions;
}
