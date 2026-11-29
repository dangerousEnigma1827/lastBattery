import { describe, expect, it } from 'vitest';
import { formatSeed, parseSeed } from '../core/rng';
import { DIFFICULTIES, PRESETS } from './difficulty';
import { generateAttempt, generateMap, mapDigest, newSeed } from './generate';
import { generateLayout } from './layout';
import { Rng } from '../core/rng';
import { corridorComponents, deriveEdges } from './geometry';
import { verifyGeneratedMap } from './testing/verify';

describe('generateMap: every map is fully consistent and playable', () => {
  for (const d of DIFFICULTIES) {
    it(`${d}: 150 seeds pass the full independent verification`, () => {
      for (let s = 0; s < 150; s++) {
        const m = generateMap(BigInt(s * 7919 + 1), d);
        const problems = verifyGeneratedMap(m);
        expect(problems, `seed ${m.seedCode}`).toEqual([]);
      }
    }, 120_000);
  }
});

describe('determinism', () => {
  it('the same seed and difficulty always reproduce the identical map (Restart)', () => {
    for (const d of DIFFICULTIES) {
      for (const s of [0n, 1n, 123456789n, (1n << 64n) - 1n]) {
        const a = generateMap(s, d);
        const b = generateMap(s, d);
        expect(mapDigest(a)).toBe(mapDigest(b));
        expect(a.logical).toEqual(b.logical);
        expect(a.geometry.astronauts).toEqual(b.geometry.astronauts);
        expect(a.attempt).toBe(b.attempt);
      }
    }
  });

  it('a seed code round-trips to the same map', () => {
    const m = generateMap(987654321n, 'normal');
    const again = generateMap(parseSeed(m.seedCode)!, 'normal');
    expect(mapDigest(again)).toBe(mapDigest(m));
    expect(m.seedCode).toBe(formatSeed(987654321n));
  });

  it('different seeds give different maps (New Game)', () => {
    const digests = new Set<string>();
    for (let s = 0; s < 300; s++) digests.add(mapDigest(generateMap(BigInt(s), 'normal')));
    expect(digests.size).toBe(300);
  });

  it('newSeed produces fresh 64-bit seeds', () => {
    const seeds = new Set(Array.from({ length: 100 }, () => newSeed()));
    expect(seeds.size).toBe(100);
    for (const s of seeds) expect(s >= 0n && s < 1n << 64n).toBe(true);
  });

  it('difficulty changes the map for the same seed', () => {
    expect(mapDigest(generateMap(5n, 'easy'))).not.toBe(mapDigest(generateMap(5n, 'hard')));
  });

  it('rejects an unknown difficulty', () => {
    expect(() => generateMap(1n, 'insane' as never)).toThrow(/unknown difficulty/);
  });
});

describe('layout bookkeeping matches the grid', () => {
  it('tracked corridor components equal the grid flood fill on 600 layouts', () => {
    const rng = new Rng(31n);
    let bends = 0, branches = 0;
    for (let t = 0; t < 600; t++) {
      const preset = PRESETS[DIFFICULTIES[t % 3]!];
      const layout = generateLayout(rng, {
        rooms: rng.int(preset.rooms[0], preset.rooms[1]), minRooms: preset.rooms[0],
        maxRoomsPerCorridor: preset.maxRoomsPerCorridor, branchChance: preset.branchChance, loops: 2,
      });
      if (!layout) continue;
      const fromGrid = corridorComponents(layout).map((c) => c.rooms.join(',')).sort();
      expect(fromGrid).toEqual(layout.componentRooms.map((c) => c.join(',')).sort());
      expect(deriveEdges(layout).length).toBeGreaterThanOrEqual(layout.rooms.length - 1);
      bends += layout.bends;
      branches += layout.branches;
    }
    expect(bends).toBeGreaterThan(600); // L-shaped corridors are common
    expect(branches).toBeGreaterThan(300); // so are junctions
  });
});

describe('attempts', () => {
  it('a failed attempt reports its stage instead of producing a broken map', () => {
    let failures = 0;
    for (let a = 0; a < 300; a++) {
      const r = generateAttempt(42n, 'hard', a);
      if (!r.ok) {
        failures++;
        expect(['layout', 'pod', 'astronauts', 'placement', 'logical', 'geometry', 'hard']).toContain(r.stage);
        expect(r.problems.length).toBeGreaterThan(0);
      }
    }
    expect(failures).toBeLessThan(150);
  });

  it('never reports a geometry or logical failure (those would be generator bugs)', () => {
    for (const d of DIFFICULTIES) {
      for (let a = 0; a < 300; a++) {
        const r = generateAttempt(7n, d, a);
        if (!r.ok) expect(['geometry', 'logical'], `${d} attempt ${a}: ${r.problems.join('; ')}`).not.toContain(r.stage);
      }
    }
  });
});
