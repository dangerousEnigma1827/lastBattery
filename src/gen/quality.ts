// Acceptance for generated maps: hard constraints (reject) and a soft quality score (plan §7.2-7.3).

import type { MapMetrics } from '../core/metrics';
import { MIN_OPPORTUNITY_ROOMS, MIN_SLACK, POD_DISTANCE, type DifficultyPreset } from './difficulty';

export function hardConstraintProblems(m: MapMetrics, preset: DifficultyPreset): string[] {
  const p: string[] = [];
  if (m.slack < MIN_SLACK) p.push(`slack ${m.slack} < ${MIN_SLACK}`);
  if (m.optimalRescued < 1) p.push('optimum rescues nobody');
  if (!preset.allowRescueAll && m.optimalRescued > m.astronauts - 1) p.push('optimum rescues everyone');
  if (m.podDistance < POD_DISTANCE[0] || m.podDistance > POD_DISTANCE[1]) p.push(`pod distance ${m.podDistance} outside [${POD_DISTANCE.join(', ')}]`);
  if (m.opportunityRooms < MIN_OPPORTUNITY_ROOMS) p.push(`only ${m.opportunityRooms} rooms offer a feasible rescue`);
  return p;
}

export interface ScoreBreakdown {
  readonly total: number;
  readonly parts: Readonly<Record<string, number>>;
}

/** 0-100. Weights are starting values (plan §7.3), to be tuned from sweeps and playtests. */
export function qualityScore(m: MapMetrics, preset: DifficultyPreset): ScoreBreakdown {
  const [lo, hi] = preset.targetRescuePercent;
  const pct = m.rescueRatio * 100;
  const distanceOutside = pct < lo ? lo - pct : pct > hi ? pct - hi : 0;
  const parts: Record<string, number> = {
    rescueBand: Math.max(0, 25 - distanceOutside), // full marks in band, -1 per percentage point outside
    planDiversity: m.nearOptimalRoomSets >= 2 ? 15 : 0,
    choiceTension: m.choiceTension ? 15 : 0,
    opportunities: m.opportunityRooms >= 3 ? 10 : 0,
    loops: m.cycleRank >= 1 ? 5 : 0,
    altPaths: m.disjointPathsToPod >= 2 ? 5 : 0,
    nearMiss: m.nearMiss ? 5 : 0,
    branchSpread: m.branchGroupsCovered >= 2 ? 5 : 0,
    clustering: m.multiAstronautRooms >= 1 && m.emptyEligibleRooms >= 2 ? 5 : 0,
    skill: m.botGapMean >= 0.5 ? 10 : 0,
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  return { total, parts };
}
