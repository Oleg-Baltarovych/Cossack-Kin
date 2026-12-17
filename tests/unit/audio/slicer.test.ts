// M7-09 review (SPEC §12.4 AC 8: main-thread work in slices ≤ 4 ms): the ambience bank is made in idle slices — a
// slice runs pieces while the next one fits its budget. A maker's first piece is cold (the JIT compiles it: dearer
// than the warm pieces the estimate learned from), so a cold piece must not start in a slice that is already full.
// Costs come from a fake clock: per-sample work plus a surcharge on each maker's first piece.
import { describe, expect, it } from 'vitest';
import { AMBIENCE_VOICE } from '../../../src/audio/config.ts';
import { createSlicer, type SliceWork } from '../../../src/audio/slicer.ts';

const PIECE = AMBIENCE_VOICE.pieceSamples;
/** Warm work per sample (ms): 0.4 ms per 256 samples — Node's warm piece × 4 (the CDP throttle of the perf spec). */
const PER_SAMPLE = 0.4 / 256;
/** A maker's first piece on top of its warm cost (ms): Node's cold piece ≈ 0.2 ms × 4. */
const COLD = 0.8;
const WARM_PIECE = PIECE * PER_SAMPLE;

/** The bank's work as the ambience makes it: the noise, then 4 variants of each grain kind (one generator per kind). */
function bank(clock: { t: number }): SliceWork & { left: () => number } {
  const jobs: { maker: string; pieces: number }[] = [
    { maker: 'noise', pieces: Math.ceil((4 * 48_000) / PIECE) },
    ...['bird', 'frog', 'cricket', 'clink', 'crackle'].flatMap((maker) =>
      Array.from({ length: 4 }, (_, v) => ({ maker, pieces: 20 + 7 * v })),
    ),
  ];
  const warm = new Set<string>();
  return {
    next: () => jobs[0]?.maker ?? null,
    run: () => {
      const job = jobs[0];
      if (!job) throw new Error('run past the end');
      clock.t += WARM_PIECE + (warm.has(job.maker) ? 0 : COLD);
      warm.add(job.maker);
      job.pieces -= 1;
      if (job.pieces === 0) jobs.shift();
    },
    left: () => jobs.length,
  };
}

function slices(budgetMs: number): { costs: number[]; left: number } {
  const clock = { t: 0 };
  const work = bank(clock);
  const slicer = createSlicer(work, () => clock.t);
  const costs: number[] = [];
  for (let i = 0; i < 100_000; i++) {
    const t0 = clock.t;
    const done = slicer.slice(budgetMs);
    costs.push(clock.t - t0);
    if (done) break;
  }
  return { costs, left: work.left() };
}

describe('createSlicer', () => {
  it.each([1, 2, 4])(
    'budget %d ms: every slice within the budget + one warm piece, though each maker starts cold',
    (budget) => {
      const { costs, left } = slices(budget);
      expect(left).toBe(0);
      const worst = Math.max(...costs);
      expect(worst).toBeLessThanOrEqual(budget + WARM_PIECE + 1e-9);
    },
  );

  it('every slice makes progress (at least one piece), however small the budget', () => {
    const { costs, left } = slices(0.01);
    expect(left).toBe(0);
    for (const c of costs) expect(c).toBeGreaterThan(0);
  });

  it('reports the longest slice it took', () => {
    const clock = { t: 0 };
    const slicer = createSlicer(bank(clock), () => clock.t);
    let worst = 0;
    for (let done = false; !done;) {
      const t0 = clock.t;
      done = slicer.slice(4);
      worst = Math.max(worst, clock.t - t0);
    }
    expect(slicer.longest()).toBeCloseTo(worst, 9);
  });
});
