// M7-06: the music's mood by day and by night (SPEC §7.1 Q11: the night quieter, with more reverb) — a playback's level
// and reverb send are preset, then only ramp (AC 4: never a jump on a sounding param); the send waits for the IR.
// M7-08: a crossfade's new playback starts at the old one's level and fades to its own.
import { describe, expect, it } from 'vitest';
import { MIX, MUSIC, THEME } from '../../../src/audio/config.ts';
import { moodControl, moodOf } from '../../../src/audio/mood.ts';
import { crossfadePlan } from '../../../src/audio/theme.ts';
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

  it('a crossfade’s new playback starts at the old level and fades to its own, then the send fades in (no jump)', async () => {
    const ctx = new FakeContext();
    const level = ctx.createGain();
    const send = ctx.createGain();
    const mood = moodControl(() => ctx.currentTime, level.gain, send.gain, night, day.gain);
    expect(at(ctx, level)).toBe(day.gain);
    const t0 = ctx.currentTime + 0.2;
    const sec = THEME.crossfadeMs / 1000;
    mood.fade(crossfadePlan(ctx.currentTime, t0, { from: day.gain, to: night.gain }).in);
    await ctx.advance(200 + THEME.crossfadeMs / 2);
    expect(at(ctx, level)).toBeLessThan(day.gain);
    expect(at(ctx, level)).toBeGreaterThan(night.gain);
    await ctx.advance(THEME.crossfadeMs);
    expect(level.gain.valueAt(t0 + sec)).toBeCloseTo(night.gain, 9);
    mood.reverbReady();
    await ctx.advance(MUSIC.reverb.fadeInMs);
    expect(at(ctx, send)).toBeCloseTo(night.reverb, 9);
    expectClickFree(level, send);
  });
});
