// Seed sweep: generate many maps and summarise validity, variety and difficulty distributions.

import { astronautCounts } from '../core/map';
import type { Difficulty } from './difficulty';
import { generateMap, mapDigest, type GenerationStats } from './generate';
import { corridorComponents } from './geometry';

export interface SweepReport {
  readonly difficulty: Difficulty;
  readonly seeds: number;
  readonly invalid: number;
  readonly invalidExamples: string[];
  readonly distinctMaps: number;
  readonly fallbacks: number;
  readonly attempts: { readonly mean: number; readonly max: number };
  readonly failedAttemptsByStage: Record<string, number>;
  readonly msPerMap: number;
  readonly histograms: Record<string, Record<string, number>>;
  readonly means: Record<string, number>;
  readonly rates: Record<string, number>;
  readonly digestOfDigests: string;
}

function bump(h: Record<string, number>, key: string | number) {
  h[key] = (h[key] ?? 0) + 1;
}

/**
 * Runs `count` seeds starting at `firstSeed`. `verify` (optional) returns problems per map;
 * any problem or thrown error counts as invalid.
 */
export function runSweep(
  difficulty: Difficulty, count: number, firstSeed = 0n,
  verify?: (m: ReturnType<typeof generateMap>) => string[],
): SweepReport {
  const hist: Record<string, Record<string, number>> = {};
  const H = (name: string) => (hist[name] ??= {});
  const sums: Record<string, number> = {};
  const add = (name: string, v: number) => { sums[name] = (sums[name] ?? 0) + v; };
  const flags: Record<string, number> = {};
  const flag = (name: string, on: boolean) => { flags[name] = (flags[name] ?? 0) + (on ? 1 : 0); };
  const digests = new Set<string>();
  const failed: Record<string, number> = {};
  const invalidExamples: string[] = [];
  let invalid = 0, fallbacks = 0, attemptSum = 0, attemptMax = 0, valid = 0;
  let allDigests = '';
  const t0 = Date.now();

  for (let i = 0; i < count; i++) {
    const seed = firstSeed + BigInt(i);
    let m;
    const st: { record?: GenerationStats } = {};
    try {
      m = generateMap(seed, difficulty, st);
      const problems = verify ? verify(m) : [];
      if (problems.length) throw new Error(problems.slice(0, 3).join('; '));
    } catch (e) {
      invalid++;
      if (invalidExamples.length < 5) invalidExamples.push(`seed ${seed}: ${(e as Error).message}`);
      continue;
    }
    valid++;
    const dg = mapDigest(m);
    digests.add(dg);
    allDigests += dg;
    if (m.fallback) fallbacks++;
    attemptSum += st.record!.attemptsTried;
    attemptMax = Math.max(attemptMax, st.record!.attemptsTried);
    for (const [k, v] of Object.entries(st.record!.failuresByStage)) failed[k] = (failed[k] ?? 0) + v;

    const x = m.metrics;
    const counts = astronautCounts(m.logical).filter((_, r) => r !== m.logical.pod);
    const shape = counts.filter((c) => c > 0).sort((a, b) => b - a).join('/');
    const comps = corridorComponents(m.geometry);
    bump(H('rooms'), m.logical.rooms.length);
    bump(H('astronauts'), x.astronauts);
    bump(H('occupiedRooms'), x.occupiedRooms);
    bump(H('emptyRooms'), x.emptyEligibleRooms);
    bump(H('maxPerRoom'), x.maxRoomCount);
    bump(H('podDistance'), x.podDistance);
    bump(H('slack'), x.slack);
    bump(H('rescuePercent'), `${Math.floor((x.rescueRatio * 100) / 10) * 10}s`);
    bump(H('cycleRank'), x.cycleRank);
    bump(H('deadEnds'), x.deadEnds);
    bump(H('branchingCorridors'), comps.filter((c) => c.rooms.length >= 3).length);
    bump(H('bentCorridors'), m.layoutStats.bends);
    bump(H('score'), `${Math.floor(m.score.total / 10) * 10}s`);
    bump(H('gridSize'), `${Math.round(m.geometry.width / 10) * 10}x${Math.round(m.geometry.height / 10) * 10}`);
    bump(H('distributionShape'), shape);
    add('score', m.score.total);
    add('battery', m.logical.battery);
    add('optimalRescued', x.optimalRescued);
    add('botGapMean', x.botGapMean);
    add('statesReached', m.solution.statesReached);
    flag('choiceTension', x.choiceTension);
    flag('nearMiss', x.nearMiss);
    flag('altPathToPod', x.disjointPathsToPod >= 2);
    flag('nearestBotBeaten', x.botRescued.nearest < x.optimalRescued);
    flag('allBotsBeaten', Math.max(...Object.values(x.botRescued)) < x.optimalRescued);
  }

  const means: Record<string, number> = {};
  for (const [k, v] of Object.entries(sums)) means[k] = Math.round((v / Math.max(1, valid)) * 100) / 100;
  const rates: Record<string, number> = {};
  for (const [k, v] of Object.entries(flags)) rates[k] = Math.round((v / Math.max(1, valid)) * 1000) / 10;
  // Keep the shape histogram readable: top 12 patterns plus the number of distinct ones.
  const shapes = Object.entries(hist.distributionShape ?? {}).sort((a, b) => b[1] - a[1]);
  hist.distributionShape = Object.fromEntries([...shapes.slice(0, 12), ['(distinct patterns)', shapes.length]]);

  return {
    difficulty, seeds: count, invalid, invalidExamples, distinctMaps: digests.size, fallbacks,
    attempts: { mean: Math.round((attemptSum / Math.max(1, valid)) * 100) / 100, max: attemptMax },
    failedAttemptsByStage: failed,
    msPerMap: Math.round(((Date.now() - t0) / count) * 10) / 10,
    histograms: hist, means, rates,
    digestOfDigests: simpleHash(allDigests),
  };
}

function simpleHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}
