// M7-09 (SPEC §7.2, AC 4, AC 8): the ambience's voices — cheap and click-free. Live grains and noise chains stay within
// their bounds however long the scene plays and however often a layer flips; a silent layer places nothing; every
// level change is a ramp of at least `MIX.minRampMs` from where the level is; the grains are seeded.
import { describe, expect, it } from 'vitest';
import { LAYERS, type LayerGains } from '../../../src/audio/ambience.ts';
import { createAmbience, type AmbienceDrive } from '../../../src/audio/ambienceVoices.ts';
import { AMBIENCE, MIX, SCHEDULER } from '../../../src/audio/config.ts';
import { FakeAmbienceContext, FakeNode } from './fake-context.ts';

const TICK = SCHEDULER.intervalMs / 1000;
const SKY = { dusk: 21 * 60, night: 23 * 60, dawn: 5 * 60 + 30 };
const DRIVE: AmbienceDrive = { wind: 0.9, minutes: 13 * 60, sky: SKY };

const all = (g: number): LayerGains =>
  Object.fromEntries(LAYERS.map((l) => [l, g])) as Record<(typeof LAYERS)[number], number>;

function setup(seed = 1, maxGrains?: number) {
  const ctx = new FakeAmbienceContext();
  const bus = new FakeNode('ambience bus');
  /** The bank's idle slices: run when the test says. */
  const slices: ((budgetMs: number) => void)[] = [];
  const onsets: number[] = [];
  const amb = createAmbience(
    // A fake context: it implements the nodes the ambience makes (gains, filters, oscillators, panners, buffers).
    ctx as unknown as BaseAudioContext,
    bus as unknown as AudioNode, // a fake node: the ambience only connects to it
    {
      seed,
      idle: (slice) => slices.push(slice),
      onGrain: (when) => onsets.push(when),
      ...(maxGrains === undefined ? {} : { maxGrains }),
    },
  );
  const makeBank = (): void => {
    for (let i = 0; i < 10_000 && slices.length > 0; i++) slices.shift()?.(Number.POSITIVE_INFINITY);
  };
  let most = { chains: 0, grains: 0 };
  const run = (sec: number, each?: (t: number) => void): void => {
    for (let t = 0; t < sec - 1e-9; t += TICK) {
      ctx.currentTime += TICK;
      each?.(ctx.currentTime);
      amb.tick();
      const l = amb.live();
      most = { chains: Math.max(most.chains, l.chains), grains: Math.max(most.grains, l.grains) };
    }
  };
  return {
    ctx,
    amb,
    makeBank,
    run,
    onsets,
    get most() {
      return most;
    },
  };
}

describe('createAmbience', () => {
  it('places nothing before its noise and grain buffers are made', () => {
    const s = setup();
    s.amb.set(all(1), DRIVE);
    s.run(2);
    expect(s.ctx.sources).toHaveLength(0);
    expect(s.amb.ready()).toBe(false);
    s.makeBank();
    expect(s.amb.ready()).toBe(true);
    s.run(2);
    expect(s.ctx.sources.length).toBeGreaterThan(0);
  });

  it(`every layer at full for 3 min: at most AMBIENCE.maxGrainsAll (${String(AMBIENCE.maxGrainsAll)}) live grains and one chain per noise layer`, () => {
    const s = setup();
    s.makeBank();
    s.amb.set(all(1), DRIVE);
    s.run(180);
    expect(s.most.grains).toBeLessThanOrEqual(AMBIENCE.maxGrainsAll);
    expect(s.most.grains).toBeGreaterThan(0);
    expect(s.most.chains).toBe(4);
  });

  it('a tighter bound holds too: grains past it are skipped (fewer placed), never queued as a burst', () => {
    const free = setup();
    const tight = setup(1, 2);
    for (const s of [free, tight]) {
      s.makeBank();
      s.amb.set(all(1), DRIVE);
      s.run(60);
    }
    expect(tight.most.grains).toBe(2);
    expect(tight.onsets.length).toBeLessThan(free.onsets.length);
    // No two grains of the tight run start within the scheduler's lead of each other at a skip's end (no burst).
    const starts = [...tight.onsets].sort((a, b) => a - b);
    const crowded = starts.filter((t, i) => i > 0 && t === starts[i - 1]).length;
    expect(crowded).toBe(0);
  });

  it('a layer flipping on and off every 0.3 s never runs more than one chain per noise layer (a fading one revives)', () => {
    const s = setup();
    s.makeBank();
    let on = false;
    s.run(30, (t) => {
      const flip = Math.floor(t / 0.3) % 2 === 0;
      if (flip !== on) {
        on = flip;
        s.amb.set(all(on ? 1 : 0), DRIVE);
      }
    });
    expect(s.most.chains).toBeLessThanOrEqual(4);
  });

  it('a silent scene: the chains fade and stop, no grain is placed', () => {
    const s = setup();
    s.makeBank();
    s.amb.set(all(1), DRIVE);
    s.run(5);
    s.amb.set(all(0), DRIVE);
    s.run(3);
    const sources = s.ctx.sources.length;
    const placed = s.onsets.length;
    s.run(30);
    expect(s.ctx.sources).toHaveLength(sources);
    expect(s.onsets).toHaveLength(placed);
    expect(s.amb.live()).toMatchObject({ chains: 0, grains: 0 });
    // Every looping noise source was stopped.
    for (const src of s.ctx.sources.filter((x) => x.loop)) expect(src.stops.length).toBe(1);
  });

  it('every automated level is a ramp of at least MIX.minRampMs from where it is: no jumps', () => {
    const s = setup();
    s.makeBank();
    s.amb.set(all(1), DRIVE);
    s.run(4);
    s.amb.set({ ...all(0.3), rain: 0 }, { ...DRIVE, wind: 0.2 });
    s.run(0.5);
    s.amb.set(all(0.8), DRIVE);
    s.run(6);
    const automated = s.ctx.gains.filter((g) => g.gain.ramps.length > 0);
    expect(automated.length).toBeGreaterThan(LAYERS.length);
    for (const g of automated) {
      expect(g.gain.jumps, g.name).toEqual([]);
      for (const r of g.gain.ramps) expect((r.t1 - r.t0) * 1000).toBeGreaterThanOrEqual(MIX.minRampMs - 1e-6);
    }
  });

  it('a steady scene (gusts in a storm): no ramp anchors while another is still in flight (a cancel would drop it)', () => {
    const s = setup();
    s.makeBank();
    s.amb.set(all(1), { ...DRIVE, wind: 0.95 });
    s.run(30);
    const gusty = s.ctx.gains.filter((g) => g.gain.ramps.length > 5);
    expect(gusty.length).toBeGreaterThan(0);
    for (const g of s.ctx.gains)
      g.gain.ramps.forEach((r, i) => {
        const before = g.gain.ramps[i - 1];
        if (before) expect(r.t0, `${g.name} ramp ${String(i)}`).toBeGreaterThanOrEqual(before.t1 - 1e-9);
      });
  });

  it('grains are seeded: the same seed places them at the same times, another seed elsewhere', () => {
    const times = (seed: number): number[] => {
      const s = setup(seed);
      s.makeBank();
      s.amb.set({ ...all(0), birds: 1, night: 1 }, DRIVE);
      s.run(20);
      return s.onsets;
    };
    expect(times(7)).toEqual(times(7));
    expect(times(7)).not.toEqual(times(8));
  });

  it('birds sing denser at the dawn chorus than at noon', () => {
    const count = (minutes: number): number => {
      const s = setup();
      s.makeBank();
      s.amb.set({ ...all(0), birds: 1 }, { ...DRIVE, minutes });
      s.run(120);
      return s.onsets.length;
    };
    expect(count(SKY.dawn + 30)).toBeGreaterThan(count(13 * 60));
  });

  it('a noise chain has hysteresis: starts at ≥ AMBIENCE.minGain, stops only below AMBIENCE.minGainOff', () => {
    const s = setup();
    s.makeBank();
    const rain = (g: number): void => {
      s.amb.set({ ...all(0), rain: g }, DRIVE);
      s.run(2);
    };
    const between = (AMBIENCE.minGain + AMBIENCE.minGainOff) / 2;
    rain(between);
    expect(s.amb.live().chains).toBe(0);
    rain(AMBIENCE.minGain);
    expect(s.amb.live().chains).toBe(1);
    rain(between);
    expect(s.amb.live().chains).toBe(1);
    expect(s.ctx.sources.filter((x) => x.loop && x.stops.length > 0)).toHaveLength(0);
    rain(AMBIENCE.minGainOff * 0.8);
    expect(s.amb.live().chains).toBe(0);
  });

  it('a layer back on while its chain still fades: that chain glides up again (no gap, no second chain)', () => {
    const s = setup();
    s.makeBank();
    s.amb.set({ ...all(0), rain: 1 }, DRIVE);
    s.run(2);
    s.amb.set(all(0), DRIVE);
    s.run(0.3);
    s.amb.set({ ...all(0), rain: 1 }, DRIVE);
    s.run(3);
    const loops = s.ctx.sources.filter((x) => x.loop);
    expect(loops).toHaveLength(1);
    expect(loops[0]?.stops).toEqual([]);
    expect(s.amb.live().chains).toBe(1);
  });

  it('no wind: the reeds hold still (no gust glides)', () => {
    const s = setup();
    s.makeBank();
    s.amb.set({ ...all(0), reeds: 1 }, { ...DRIVE, wind: 0 });
    s.run(20);
    expect(s.ctx.gains.filter((g) => g.gain.ramps.length > 2)).toHaveLength(0);
  });

  it('the bank made in 4-ms slices (the real clock) gets ready as with one unbounded slice', () => {
    const slices: ((budgetMs: number) => void)[] = [];
    const amb = createAmbience(
      new FakeAmbienceContext() as unknown as BaseAudioContext, // a fake context: the nodes the ambience makes
      new FakeNode('bus') as unknown as AudioNode, // a fake node: the ambience only connects to it
      { idle: (slice) => slices.push(slice) },
    );
    let n = 0;
    for (; n < 100_000 && slices.length > 0; n++) slices.shift()?.(4);
    expect(amb.ready()).toBe(true);
    expect(n).toBeGreaterThan(1);
  });
});
