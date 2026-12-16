// M7-06: the music's mood by day and by night (SPEC §7.1 Q11: the night quieter, with more reverb) — the level and the
// reverb send follow the variant with ramps (AC 4: never a jump on a sounding param), and the send waits for the IR.
import { describe, expect, it } from 'vitest';
import { MIX, MUSIC } from '../../../src/audio/config.ts';
import { moodControl, moodOf } from '../../../src/audio/mood.ts';
import { KHORTYTSIA } from '../../../src/audio/songs/khortytsia.ts';
import { FakeContext, type FakeGain } from './fake-context.ts';

const MIN_RAMP_S = MIX.minRampMs / 1000;
const day = moodOf(KHORTYTSIA, 'day');
const night = moodOf(KHORTYTSIA, 'night');

function setup(first = day) {
  const ctx = new FakeContext();
  const level = ctx.createGain();
  const send = ctx.createGain();
  const mood = moodControl(() => ctx.currentTime, level.gain, send.gain, first);
  return { ctx, level, send, mood };
}

const at = (ctx: FakeContext, g: FakeGain): number => g.gain.valueAt(ctx.currentTime);

function expectClickFree(...gains: FakeGain[]): void {
  for (const g of gains) {
    expect(g.gain.jumps, g.name).toEqual([]);
    expect(g.gain.lateWrites, g.name).toBe(0);
    for (const r of g.gain.ramps) expect(r.t1 - r.t0, g.name).toBeGreaterThanOrEqual(MIN_RAMP_S - 1e-9);
  }
}

describe('moodOf', () => {
  it('day: full level, the day send; night: the song’s night level and send', () => {
    expect(day).toEqual({ gain: 1, reverb: MUSIC.reverb.day });
    expect(night).toEqual({ gain: KHORTYTSIA.night.gain, reverb: KHORTYTSIA.night.reverb });
  });
});

describe('moodControl', () => {
  it('starts at its mood’s level, dry until the reverb is ready, then fades the send in', async () => {
    const { ctx, level, send, mood } = setup(night);
    expect(at(ctx, level)).toBeCloseTo(night.gain, 9);
    expect(at(ctx, send)).toBe(0);
    await ctx.advance(1_000);
    mood.reverbReady();
    expect(at(ctx, send)).toBe(0);
    await ctx.advance(MUSIC.reverb.fadeInMs);
    expect(at(ctx, send)).toBeCloseTo(night.reverb, 9);
    expectClickFree(level, send);
  });

  it('a change of variant glides level and send over MUSIC.moodGlideMs, never a jump', async () => {
    const { ctx, level, send, mood } = setup(day);
    mood.reverbReady();
    await ctx.advance(MUSIC.reverb.fadeInMs);
    mood.follow(night);
    await ctx.advance(MUSIC.moodGlideMs / 2);
    // Halfway: between the two moods.
    expect(at(ctx, level)).toBeLessThan(1);
    expect(at(ctx, level)).toBeGreaterThan(night.gain);
    // Back to day mid-glide: anchored at the value it has now.
    mood.follow(day);
    await ctx.advance(MUSIC.moodGlideMs);
    expect(at(ctx, level)).toBeCloseTo(1, 9);
    expect(at(ctx, send)).toBeCloseTo(day.reverb, 9);
    expectClickFree(level, send);
  });

  it('a change during the send fade-in glides on from where the fade is', async () => {
    const { ctx, level, send, mood } = setup(day);
    mood.reverbReady();
    await ctx.advance(MUSIC.reverb.fadeInMs / 2);
    const mid = at(ctx, send);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(day.reverb);
    mood.follow(night);
    await ctx.advance(MUSIC.moodGlideMs);
    expect(at(ctx, send)).toBeCloseTo(night.reverb, 9);
    expect(at(ctx, level)).toBeCloseTo(night.gain, 9);
    expectClickFree(level, send);
  });

  it('the same mood again changes nothing', async () => {
    const { ctx, level, send, mood } = setup(day);
    mood.follow({ ...day });
    await ctx.advance(100);
    expect(level.gain.ramps).toEqual([]);
    expect(send.gain.ramps).toEqual([]);
  });

  it('a change before the reverb is ready moves the level only; the send then fades to the mood of that time', async () => {
    const { ctx, level, send, mood } = setup(day);
    mood.follow(night);
    await ctx.advance(MUSIC.moodGlideMs);
    expect(at(ctx, send)).toBe(0);
    mood.reverbReady();
    await ctx.advance(MUSIC.reverb.fadeInMs);
    expect(at(ctx, level)).toBeCloseTo(night.gain, 9);
    expect(at(ctx, send)).toBeCloseTo(night.reverb, 9);
    expectClickFree(level, send);
  });
});
