// M7-10 (SPEC §7.3, AC 3–4): the SFX player — nothing before its bank is made; ≤ 3 identical voices at once, the
// oldest fading out with a ramp of at least `MIX.minRampMs` (no jump) and stopping only after it; seeded pitch
// variation; pan and level per play.
import { describe, expect, it } from 'vitest';
import { MIX, SFX, SFX_LEVEL } from '../../../src/audio/config.ts';
import { createSfx } from '../../../src/audio/sfxVoices.ts';
import { FakeAmbienceContext, FakeNode } from './fake-context.ts';

function setup() {
  const ctx = new FakeAmbienceContext();
  const slices: ((budgetMs: number) => void)[] = [];
  const sfx = createSfx(
    // A fake context: it implements the nodes the player makes (buffers, sources, gains, panners).
    ctx as unknown as BaseAudioContext,
    new FakeNode('sfx bus') as unknown as AudioNode, // a fake node: the player only connects to it
    { idle: (slice) => slices.push(slice) },
  );
  const makeBank = (): void => {
    for (let i = 0; i < 100_000 && slices.length > 0; i++) slices.shift()?.(Number.POSITIVE_INFINITY);
  };
  return { ctx, sfx, makeBank };
}

describe('createSfx', () => {
  it('plays nothing before its bank is made', () => {
    const s = setup();
    expect(s.sfx.play('tap_coin', { when: 0.1 })).toBe(false);
    expect(s.ctx.sources).toHaveLength(0);
    s.makeBank();
    expect(s.sfx.ready()).toBe(true);
    expect(s.sfx.play('tap_coin', { when: 0.1 })).toBe(true);
    expect(s.ctx.sources).toHaveLength(1);
  });

  it('10 taps in 100 ms: ≤ 3 voices sound at any time; each one given way fades with a ramp, then stops', () => {
    const s = setup();
    s.makeBank();
    const starts: number[] = [];
    for (let k = 0; k < 10; k++) {
      const when = 0.03 + k * 0.01;
      starts.push(when);
      s.sfx.play('tap_coin', { when });
    }
    const voices = s.ctx.sources.map((src, k) => {
      const level = s.ctx.gains.find((g) => src.outputs.has(g));
      if (!level) throw new Error('no level gain');
      return { src, level, start: starts[k] ?? 0 };
    });
    // Sounding and not fading just after each start: at most SFX.maxSame.
    for (const t0 of starts) {
      const t = t0 + 0.001;
      const live = voices.filter((v) => v.start <= t && v.level.gain.valueAt(t) >= SFX_LEVEL.tap_coin - 1e-9);
      expect(live.length).toBeLessThanOrEqual(SFX.maxSame);
    }
    const given = voices.filter((v) => v.src.stops.length > 0);
    expect(given).toHaveLength(10 - SFX.maxSame);
    for (const v of given) {
      expect(v.level.gain.jumps).toEqual([]);
      const [r] = v.level.gain.ramps;
      expect(r?.to).toBe(0);
      expect(((r?.t1 ?? 0) - (r?.t0 ?? 0)) * 1000).toBeGreaterThanOrEqual(MIX.minRampMs);
      expect(v.src.stops[0]).toBeGreaterThan(r?.t1 ?? Number.POSITIVE_INFINITY);
    }
  });

  it('a varied sound’s pitch moves per play (seeded); a level × gain and a pan per play', () => {
    const s = setup();
    s.makeBank();
    for (let k = 0; k < 5; k++) s.sfx.play('build_hammer', { when: k, pan: -0.5, gain: 0.5 });
    const rates = new Set(s.ctx.sources.map((x) => x.playbackRate.value));
    expect(rates.size).toBeGreaterThan(1);
    const level = s.ctx.gains.at(-1);
    expect(level?.gain.valueAt(10)).toBeCloseTo(SFX_LEVEL.build_hammer * 0.5);
    s.sfx.play('tier_up', { when: 9 });
    expect(s.ctx.sources.at(-1)?.playbackRate.value).toBe(1);
  });
});
