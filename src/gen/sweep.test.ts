// Seed sweep. `npm test` runs a few hundred seeds per difficulty with full verification;
// `npm run sweep` runs 2000 per difficulty and prints the report (override with SWEEP_SEEDS; SWEEP_VERIFY=0 skips verification).

import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from './difficulty';
import { runSweep } from './sweep';
import { verifyGeneratedMap } from './testing/verify';

declare const process: { env: Record<string, string | undefined> };
const viaNpmSweep = process.env.npm_lifecycle_event === 'sweep'; // `npm run sweep`
const SEEDS = Number(process.env.SWEEP_SEEDS ?? (viaNpmSweep ? 2000 : 300));
const VERIFY = process.env.SWEEP_VERIFY !== '0';
const PRINT = viaNpmSweep || process.env.SWEEP_PRINT === '1';

describe(`seed sweep (${SEEDS} seeds per difficulty${VERIFY ? ', fully verified' : ''})`, () => {
  for (const d of DIFFICULTIES) {
    it(d, () => {
      const report = runSweep(d, SEEDS, 1_000_000n, VERIFY ? verifyGeneratedMap : undefined);
      if (PRINT) console.log(JSON.stringify(report, null, 1));
      expect(report.invalidExamples).toEqual([]);
      expect(report.invalid).toBe(0);
      expect(report.distinctMaps).toBe(SEEDS);
      expect(report.failedAttemptsByStage.geometry ?? 0).toBe(0);
      expect(report.failedAttemptsByStage.logical ?? 0).toBe(0);
      expect(report.fallbacks / SEEDS).toBeLessThan(0.1);
      // Variety: several room counts, astronaut counts and distribution shapes actually occur.
      expect(Object.keys(report.histograms.rooms!).length).toBeGreaterThanOrEqual(3);
      expect(Object.keys(report.histograms.astronauts!).length).toBeGreaterThanOrEqual(4);
      expect(report.histograms.distributionShape!['(distinct patterns)']).toBeGreaterThanOrEqual(10);
      expect(Object.keys(report.histograms.podDistance!).length).toBeGreaterThanOrEqual(3);
    }, 600_000);
  }
});
