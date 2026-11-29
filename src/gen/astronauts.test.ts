import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { distributeAstronauts, distributionLimits, distributionProblems } from './astronauts';

describe('distributionLimits (plan §5.3 worked examples)', () => {
  it.each([
    // n, K, emptyMin, cap, mLo, mHi
    [7, 4, 3, 2, 2, 3],
    [8, 6, 3, 3, 2, 4],
    [10, 9, 3, 4, 3, 6],
    [14, 14, 5, 4, 4, 9],
  ])('n=%i K=%i', (n, K, emptyMin, cap, mLo, mHi) => {
    expect(distributionLimits(n, K)).toEqual({ emptyMin, cap, mLo, mHi });
  });

  it('limits are internally consistent whenever feasible', () => {
    for (let n = 2; n <= 30; n++) {
      for (let K = 2; K <= 14; K++) {
        const l = distributionLimits(n, K);
        if (l.mLo > l.mHi) continue;
        expect(l.mHi).toBeLessThanOrEqual(K - 1); // at least one room with 2+
        expect(l.mHi).toBeLessThanOrEqual(n - l.emptyMin); // some rooms stay empty
        expect(l.mLo * l.cap).toBeGreaterThanOrEqual(K); // K always fits under the cap
        expect(l.emptyMin).toBeGreaterThanOrEqual(2);
      }
    }
  });
});

const input = (n: number, K: number, capacity = 99) => ({
  eligible: Array.from({ length: n }, (_, i) => i),
  typeOf: (r: number) => ['medbay', 'storage', 'engine', 'reactor', 'cryoBay'][r % 5]!,
  groupOf: (r: number) => (r === 0 ? -1 : 1 + (r % 3)),
  capacityOf: () => capacity,
  K,
  kMin: Math.min(K, 4),
});

describe('distributeAstronauts', () => {
  it('always satisfies every invariant (5000 random cases)', () => {
    const rng = new Rng(77n);
    let made = 0;
    for (let t = 0; t < 5000; t++) {
      const n = rng.int(6, 15);
      const K = rng.int(4, 14);
      const d = distributeAstronauts(rng, input(n, K));
      if (!d) continue;
      made++;
      expect(distributionProblems(d, n)).toEqual([]);
      expect(d.K).toBeLessThanOrEqual(K);
      for (const room of d.counts.keys()) expect(room).toBeGreaterThanOrEqual(0);
    }
    expect(made).toBeGreaterThan(4500);
  });

  it('respects physical room capacity', () => {
    const rng = new Rng(78n);
    for (let t = 0; t < 1000; t++) {
      const d = distributeAstronauts(rng, input(12, 10, 2));
      if (!d) continue;
      for (const c of d.counts.values()) expect(c).toBeLessThanOrEqual(2);
    }
  });

  it('returns null rather than breaking invariants when nothing fits', () => {
    expect(distributeAstronauts(new Rng(1n), { ...input(4, 14), kMin: 14 })).toBeNull(); // too few rooms for 14
    expect(distributeAstronauts(new Rng(1n), input(12, 8, 0))).toBeNull(); // no room has space
  });

  it('lowers K deterministically when the requested count cannot fit', () => {
    const d = distributeAstronauts(new Rng(1n), { ...input(4, 14), kMin: 4 })!;
    expect(d.K).toBeLessThan(14);
    expect(distributionProblems(d, 4)).toEqual([]);
  });

  it('is deterministic per seed', () => {
    const a = distributeAstronauts(new Rng(5n), input(12, 10));
    const b = distributeAstronauts(new Rng(5n), input(12, 10));
    expect([...a!.counts]).toEqual([...b!.counts]);
  });

  it('produces varied, clustered splits rather than one pattern', () => {
    const rng = new Rng(79n);
    const patterns = new Set<string>();
    let maxFour = 0;
    for (let t = 0; t < 2000; t++) {
      const d = distributeAstronauts(rng, input(12, 10))!;
      const shape = [...d.counts.values()].sort((a, b) => b - a).join('/');
      patterns.add(shape);
      if (shape.startsWith('4')) maxFour++;
    }
    expect(patterns.size).toBeGreaterThan(10);
    expect(maxFour).toBeGreaterThan(100); // hotspots happen
    expect(maxFour).toBeLessThan(1900); // but not always
  });

  it('spreads occupied rooms over more than one branch when the ship has several', () => {
    const rng = new Rng(80n);
    for (let t = 0; t < 2000; t++) {
      const d = distributeAstronauts(rng, input(12, 8))!;
      const groups = new Set([...d.counts.keys()].map((r) => (r === 0 ? -1 : 1 + (r % 3))).filter((g) => g >= 0));
      expect(groups.size).toBeGreaterThanOrEqual(2);
    }
  });
});
