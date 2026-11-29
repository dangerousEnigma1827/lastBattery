// Deterministic SplitMix64 PRNG. Same seed => same numbers on every browser and runtime,
// because it uses only BigInt integer arithmetic (no Math.random, no floats).

const MASK64 = (1n << 64n) - 1n;
const GOLDEN = 0x9e3779b97f4a7c15n;

function mix64(z: bigint): bigint {
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return z ^ (z >> 31n);
}

export class Rng {
  private state: bigint;

  constructor(seed: bigint) {
    this.state = seed & MASK64;
  }

  nextU64(): bigint {
    this.state = (this.state + GOLDEN) & MASK64;
    return mix64(this.state);
  }

  /** Uniform integer in [0, n), without modulo bias. */
  below(n: number): number {
    if (!Number.isInteger(n) || n <= 0) throw new RangeError(`below(n) needs a positive integer, got ${n}`);
    const bn = BigInt(n);
    const limit = MASK64 - ((MASK64 + 1n) % bn); // largest value that keeps every residue equally likely
    let x = this.nextU64();
    while (x > limit) x = this.nextU64();
    return Number(x % bn);
  }

  /** Uniform integer in [lo, hi] inclusive. */
  int(lo: number, hi: number): number {
    if (hi < lo) throw new RangeError(`int(${lo}, ${hi}): empty range`);
    return lo + this.below(hi - lo + 1);
  }

  /** Index chosen with probability proportional to integer weights (zero weights never chosen). */
  weightedIndex(weights: readonly number[]): number {
    let total = 0;
    for (const w of weights) {
      if (!Number.isInteger(w) || w < 0) throw new RangeError(`weights must be non-negative integers, got ${w}`);
      total += w;
    }
    if (total === 0) throw new RangeError('weightedIndex: all weights are zero');
    let roll = this.below(total);
    for (let i = 0; i < weights.length; i++) {
      roll -= weights[i]!;
      if (roll < 0) return i;
    }
    throw new Error('unreachable');
  }
}

/** FNV-1a 64-bit hash of a string, used to turn stream labels into numbers. */
function hashString(s: string): bigint {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * 0x100000001b3n) & MASK64;
  }
  return h;
}

/** Child seed for an independent stream, e.g. derive(seed, "layout") or derive(seed, "attempt", 3). */
export function deriveSeed(parent: bigint, ...parts: (string | number)[]): bigint {
  let h = mix64((parent & MASK64) ^ 0x5851f42d4c957f2dn);
  for (const p of parts) {
    const v = typeof p === 'number' ? BigInt(p) & MASK64 : hashString(p);
    h = mix64(((h ^ v) + GOLDEN) & MASK64);
  }
  return h;
}

const SEED_PREFIX = 'LB-';

/** Human-shareable seed code, e.g. "LB-2KX9Q0ZP4M1A". */
export function formatSeed(seed: bigint): string {
  return SEED_PREFIX + (seed & MASK64).toString(36).toUpperCase().padStart(13, '0');
}

/** Parses a seed code (prefix optional, case-insensitive). Returns null when invalid. */
export function parseSeed(code: string): bigint | null {
  let s = code.trim().toUpperCase();
  if (s.startsWith(SEED_PREFIX)) s = s.slice(SEED_PREFIX.length);
  if (!/^[0-9A-Z]{1,13}$/.test(s)) return null;
  let v = 0n;
  for (const ch of s) v = v * 36n + BigInt(parseInt(ch, 36));
  return v > MASK64 ? null : v;
}
