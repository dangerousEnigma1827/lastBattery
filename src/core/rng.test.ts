import { describe, expect, it } from 'vitest';
import { deriveSeed, formatSeed, parseSeed, Rng } from './rng';

describe('Rng (SplitMix64)', () => {
  it('produces the reference SplitMix64 sequence (pinned so a refactor cannot change every seed)', () => {
    const rng = new Rng(0n);
    expect([rng.nextU64(), rng.nextU64(), rng.nextU64()]).toEqual([
      0xe220a8397b1dcdafn,
      0x6e789e6aa1b965f4n,
      0x06c45d188009454fn,
    ]);
  });

  it('is deterministic for the same seed and differs between seeds', () => {
    const a = new Rng(12345n), b = new Rng(12345n), c = new Rng(12346n);
    const seqA = Array.from({ length: 50 }, () => a.below(1000));
    const seqB = Array.from({ length: 50 }, () => b.below(1000));
    const seqC = Array.from({ length: 50 }, () => c.below(1000));
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
  });

  it('below(n) stays in range and covers every value roughly uniformly', () => {
    const rng = new Rng(7n);
    const n = 7;
    const counts = new Array(n).fill(0);
    const draws = 70_000;
    for (let i = 0; i < draws; i++) {
      const x = rng.below(n);
      expect(x >= 0 && x < n && Number.isInteger(x)).toBe(true);
      counts[x]++;
    }
    for (const c of counts) expect(Math.abs(c - draws / n)).toBeLessThan(draws / n * 0.05);
  });

  it('below(1) is always 0 and invalid n throws', () => {
    const rng = new Rng(1n);
    for (let i = 0; i < 20; i++) expect(rng.below(1)).toBe(0);
    expect(() => rng.below(0)).toThrow(RangeError);
    expect(() => rng.below(-3)).toThrow(RangeError);
    expect(() => rng.below(2.5)).toThrow(RangeError);
  });

  it('int(lo, hi) is inclusive at both ends', () => {
    const rng = new Rng(99n);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(rng.int(3, 6));
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
    expect(() => rng.int(5, 4)).toThrow(RangeError);
  });

  it('weightedIndex follows integer weights and never picks zero weight', () => {
    const rng = new Rng(5n);
    const counts = [0, 0, 0];
    for (let i = 0; i < 40_000; i++) counts[rng.weightedIndex([1, 0, 3])]++;
    expect(counts[1]).toBe(0);
    expect(counts[2]! / counts[0]!).toBeGreaterThan(2.7);
    expect(counts[2]! / counts[0]!).toBeLessThan(3.3);
    expect(() => rng.weightedIndex([0, 0])).toThrow(RangeError);
    expect(() => rng.weightedIndex([1.5])).toThrow(RangeError);
  });
});

describe('deriveSeed', () => {
  it('is deterministic and separates streams by label and index', () => {
    const s = 42n;
    expect(deriveSeed(s, 'layout')).toBe(deriveSeed(s, 'layout'));
    const all = [
      deriveSeed(s, 'layout'), deriveSeed(s, 'astro'), deriveSeed(s, 'attempt', 0),
      deriveSeed(s, 'attempt', 1), deriveSeed(43n, 'layout'), s,
    ];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('seed codes', () => {
  it('round-trips through format/parse, including 0 and the 64-bit maximum', () => {
    const max = (1n << 64n) - 1n;
    for (const s of [0n, 1n, 42n, 0xdeadbeefcafebaben, max]) {
      const code = formatSeed(s);
      expect(code).toMatch(/^LB-[0-9A-Z]{13}$/);
      expect(parseSeed(code)).toBe(s);
      expect(parseSeed(code.toLowerCase())).toBe(s);
      expect(parseSeed(code.slice(3))).toBe(s);
    }
  });

  it('rejects malformed or out-of-range codes', () => {
    expect(parseSeed('')).toBeNull();
    expect(parseSeed('LB-')).toBeNull();
    expect(parseSeed('LB-12_4')).toBeNull();
    expect(parseSeed('ZZZZZZZZZZZZZ')).toBeNull(); // 36^13 - 1 > 2^64 - 1
    expect(parseSeed('12345678901234')).toBeNull(); // too long
  });
});
