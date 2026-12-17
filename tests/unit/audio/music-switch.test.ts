// M7-08 (from the M7-06 review, (а)): a day → night switch through the real voices (`createMusic`) — the drone held
// across the switch does not release under the crossfade (the old playback's held voice joins its carried notes and
// fades with the playback's level; the new playback's drone attacks), every level change is a ramp of at least
// `MIX.minRampMs` from where the level is (AC 4), and the old playback's drone stops only once it is silent.
import { describe, expect, it } from 'vitest';
import { MIX, SCHEDULER } from '../../../src/audio/config.ts';
import { createDirector } from '../../../src/audio/director.ts';
import { moodOf } from '../../../src/audio/mood.ts';
import { createNoteCache } from '../../../src/audio/noteCache.ts';
import type { Song } from '../../../src/audio/song.ts';
import type { Theme } from '../../../src/audio/theme.ts';
import { createMusic } from '../../../src/audio/voices.ts';
import { FakeMusicContext, FakeNode, type FakeGain, type FakeOscillator } from './fake-context.ts';
import { HELD } from './songs.ts';

const TICK = SCHEDULER.intervalMs / 1000;

/** HELD's drone alone: one note per bar, one pitch — the held voice sounds it unbroken. */
const DRONE_ONLY: Song = { ...HELD, parts: HELD.parts.filter((p) => p.instrument === 'drone') };

function setup() {
  const ctx = new FakeMusicContext();
  const bus = new FakeNode('music bus');
  const room = { input: new FakeNode('reverb'), whenReady: () => undefined };
  /** `after` callbacks, run once the clock passes their time. */
  const later: { t: number; then: () => void }[] = [];
  // The drone path never asks the note cache for a buffer (no plucks in the song).
  const cache = createNoteCache<AudioBuffer>({
    wrap: () => {
      throw new Error('no plucked notes here');
    },
  });
  /** Inputs of the playbacks, in start order. */
  const inputs: FakeGain[] = [];
  let want: Theme = { song: 'khortytsia', variant: 'day' };
  const d = createDirector({
    clock: ctx,
    active: () => true,
    want: () => want,
    load: () => DRONE_ONLY,
    ready: () => true,
    start: (song, _id, variant, level) => {
      const before = ctx.gains.length;
      const music = createMusic(
        // A fake context: it implements only the nodes the drone path makes (gains, oscillators, lowpass, panner).
        ctx as unknown as BaseAudioContext,
        bus as unknown as AudioNode, // a fake node: the music only connects to it
        room as unknown as { input: AudioNode; whenReady: (then: () => void) => void }, // a fake reverb input
        cache,
        {
          mood: moodOf(song, variant),
          level,
          after: (t, then) => later.push({ t, then }),
        },
      );
      const input = ctx.gains[before];
      if (!input) throw new Error('no input gain');
      inputs.push(input);
      return music;
    },
  });
  const run = (sec: number): void => {
    for (let t = 0; t < sec - 1e-9; t += TICK) {
      ctx.currentTime += TICK;
      d.tick();
      for (const l of later.filter((x) => x.t <= ctx.currentTime)) {
        later.splice(later.indexOf(l), 1);
        l.then();
      }
    }
  };
  return {
    ctx,
    d,
    inputs,
    run,
    want: (t: Theme) => {
      want = t;
    },
  };
}

/** A drone voice: its gain (after the lowpass) and its oscillators. */
function drones(ctx: FakeMusicContext): { gain: FakeGain; oscs: FakeOscillator[] }[] {
  return ctx.biquads.map((lp, k) => {
    const [gain] = [...lp.outputs] as FakeGain[];
    if (!gain) throw new Error('lowpass not connected');
    return { gain, oscs: ctx.oscillators.slice(2 * k, 2 * k + 2) };
  });
}

describe('a day → night switch through the voices', () => {
  it('the held drone does not release under the crossfade; the old one stops once silent; no jumps', () => {
    const s = setup();
    s.run(4);
    s.want({ song: 'khortytsia', variant: 'night' });
    s.run(4);
    const plan = s.d.state().crossfade;
    if (!plan) throw new Error('no crossfade');
    s.run(plan.release - s.ctx.currentTime + 1);

    const [old, next] = drones(s.ctx);
    if (!old || !next) throw new Error('two drone voices');
    expect(drones(s.ctx)).toHaveLength(2);
    // The day's drone holds its level through the whole fade: no release ramp starts before the fade ends.
    const level = DRONE_ONLY.parts[0]?.notes[0]?.[3] ?? 0;
    for (let t = plan.at; t <= plan.end; t += 0.05)
      expect(old.gain.gain.valueAt(t), `t ${t.toFixed(2)}`).toBeCloseTo(level, 9);
    // …and is stopped only after the playback is silent.
    expect(old.oscs.length, 'the drone has oscillators to stop').toBeGreaterThan(0);
    expect(next.oscs.length, 'the night drone has oscillators').toBeGreaterThan(0);
    for (const o of old.oscs) {
      expect(o.stops).toHaveLength(1);
      expect(o.stops[0] ?? 0).toBeGreaterThanOrEqual(plan.end);
    }
    const [dayInput, nightInput] = s.inputs;
    if (!dayInput || !nightInput) throw new Error('two inputs');
    expect(dayInput.gain.valueAt(plan.end)).toBe(0);
    // The night's drone attacks from the bar line, under the night's level.
    expect(next.oscs.every((o) => Math.abs((o.started ?? -1) - plan.at) < 1e-9)).toBe(true);
    expect(next.gain.gain.valueAt(plan.at)).toBe(0);
    expect(nightInput.gain.valueAt(plan.end)).toBeCloseTo(moodOf(DRONE_ONLY, 'night').gain, 9);
    expect(nightInput.gain.valueAt(plan.at)).toBeCloseTo(moodOf(DRONE_ONLY, 'day').gain, 9);
    // No step anywhere: every anchor at the value the param has, every ramp ≥ MIX.minRampMs.
    for (const g of [dayInput, nightInput, old.gain, next.gain]) {
      expect(g.gain.jumps, g.name).toEqual([]);
      for (const r of g.gain.ramps) expect(r.t1 - r.t0, g.name).toBeGreaterThanOrEqual(MIX.minRampMs / 1000 - 1e-9);
    }
  });
});
