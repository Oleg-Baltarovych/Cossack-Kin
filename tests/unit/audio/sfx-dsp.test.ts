// M7-10 (SPEC §7.3, AC 4–5): the SFX buffers — synthesized, seeded, each its own envelope. Every sound starts and ends
// at exactly 0, peaks at `SFX_VOICE.peak`, the fanfare lasts ≤ 2 s, and none has enough energy above the click gate's
// high-pass to read as a click at its level (the render does not mask SFX onsets). Made in pieces (AC 8).
import { describe, expect, it } from 'vitest';
import { CLICK, MIX, SFX, SFX_IDS, SFX_LEVEL, SFX_VOICE } from '../../../src/audio/config.ts';
import { highpass, stepMax } from '../../../src/audio/dsp/metrics.ts';
import { sfx, sfxJob } from '../../../src/audio/dsp/sfx.ts';

const SR = 48_000;

describe('sfx', () => {
  const made = new Map(SFX_IDS.map((id) => [id, sfx(id, SR)]));

  it('every sound starts and ends at 0 and peaks at SFX_VOICE.peak', () => {
    for (const [id, x] of made) {
      expect(x.length, id).toBeGreaterThan(SR * 0.02);
      expect(x[0], id).toBe(0);
      expect(x[x.length - 1], id).toBe(0);
      let peak = 0;
      for (const v of x) peak = Math.max(peak, Math.abs(v));
      expect(peak, id).toBeCloseTo(SFX_VOICE.peak, 5);
    }
  });

  it('the tier fanfare lasts at most 2 s (SPEC §6.5); no sound longer than 2 s', () => {
    expect(made.get('tier_up')?.length ?? 0).toBeGreaterThan(SR);
    for (const [id, x] of made) expect(x.length / SR, id).toBeLessThanOrEqual(2);
  });

  it('seeded: the same sound twice is the same; the sounds differ from each other', () => {
    expect(sfx('buy_max', SR)).toEqual(made.get('buy_max'));
    const sums = SFX_IDS.map((id) => [...(made.get(id) ?? [])].reduce((s, v) => s + v * v, 0).toFixed(3));
    expect(new Set(sums).size).toBe(SFX_IDS.length);
  });

  it(`no sound reads as a click at its level: after the ${String(CLICK.hpHz)} Hz high-pass, |Δ| ≤ half CLICK.maxStep`, () => {
    for (const [id, x] of made) {
      const level = SFX_LEVEL[id] * MIX.master;
      const y = highpass(
        Float32Array.from(x, (v) => v * level),
        SR,
        CLICK.hpHz,
      );
      expect(stepMax(y).max, id).toBeLessThanOrEqual(CLICK.maxStep / 2);
    }
  });

  it('is made in pieces: each run does about SFX.pieceSamples samples of work', () => {
    const job = sfxJob('tier_up', SR);
    let runs = 0;
    while (!job.run()) runs += 1;
    const x = job.out();
    expect(x).toEqual(made.get('tier_up'));
    // Every layer sample and the scaling pass, in pieces.
    expect(runs).toBeGreaterThan(x.length / SFX.pieceSamples);
  });
});
