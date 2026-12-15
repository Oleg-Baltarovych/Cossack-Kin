// M7-03: the audio manager on a fake AudioContext (ADR 025, SPEC §7.1/§7.4): buses, master limiter, volumes, pause and
// hush — never a jump on a sounding param, every change a ramp ≥ MIX.minRampMs; both sliders 0 → suspended; hidden →
// fade, then suspend; visible → resume, then fade in.
import { describe, expect, it } from 'vitest';
import { LIMITER, MIX } from '../../../src/audio/config.ts';
import { createAudio, followPage, type Audio } from '../../../src/audio/manager.ts';
import { sliderGain } from '../../../src/audio/mix.ts';
import { FakeContext, type FakeGain } from './fake-context.ts';

const MIN_RAMP_S = MIX.minRampMs / 1000;

function setup(volumes = { music: 7, sfx: 7 }, state: AudioContextState = 'running') {
  const ctx = new FakeContext(state);
  const audio = createAudio(ctx, volumes, ctx.wait);
  return { ctx, audio };
}

/** Every gain the manager made: no jump on any of them, every ramp at least MIX.minRampMs, no late `.value` writes. */
function expectClickFree(ctx: FakeContext): void {
  for (const g of ctx.gains) {
    expect(g.gain.jumps, g.name).toEqual([]);
    expect(g.gain.lateWrites, g.name).toBe(0);
    for (const r of g.gain.ramps) expect(r.t1 - r.t0, g.name).toBeGreaterThanOrEqual(MIN_RAMP_S - 1e-9);
  }
}

const bus = (audio: Audio<FakeGain>, name: 'music' | 'ambience' | 'sfx'): FakeGain => audio.bus(name);

const master = (ctx: FakeContext): FakeGain => {
  const m = ctx.gains.find((g) => ctx.compressors.some((c) => g.outputs.has(c)));
  if (!m) throw new Error('no master gain into the limiter');
  return m;
};

describe('mix: slider → gain', () => {
  it('0 is silence, 10 is full, each step lower is quieter by MIX.sliderDbPerStep', () => {
    expect(sliderGain(0)).toBe(0);
    expect(sliderGain(10)).toBeCloseTo(1, 9);
    for (let v = 1; v < 10; v++) {
      const db = 20 * Math.log10(sliderGain(v) / sliderGain(v + 1));
      expect(db).toBeCloseTo(-MIX.sliderDbPerStep, 6);
    }
  });
});

describe('createAudio: the graph', () => {
  it('music, ambience and sfx buses → master → limiter → output', () => {
    const { ctx, audio } = setup();
    const m = master(ctx);
    for (const b of ['music', 'ambience', 'sfx'] as const) expect([...bus(audio, b).outputs]).toEqual([m]);
    const [limiter] = ctx.compressors;
    expect(limiter?.threshold.value).toBe(LIMITER.thresholdDb);
    expect([...(limiter?.outputs ?? [])]).toEqual([ctx.destination]);
  });

  it('the first sound fades in over MIX.startFadeMs (Q5), from silence', async () => {
    const { ctx } = setup();
    const m = master(ctx);
    expect(m.gain.valueAt(0)).toBe(0);
    await ctx.advance(MIX.startFadeMs / 2);
    expect(m.gain.value).toBeGreaterThan(0);
    expect(m.gain.value).toBeLessThan(MIX.master);
    await ctx.advance(MIX.startFadeMs);
    expect(m.gain.value).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });
});

describe('setVolumes: live sliders, never a jump', () => {
  it('a slider move glides its buses to the new level («Звуки» = ambience + sfx, Q4)', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.setVolumes({ music: 3, sfx: 9 });
    await ctx.advance(MIX.volumeRampMs);
    expect(bus(audio, 'music').gain.value).toBeCloseTo(sliderGain(3), 9);
    expect(bus(audio, 'ambience').gain.value).toBeCloseTo(sliderGain(9), 9);
    expect(bus(audio, 'sfx').gain.value).toBeCloseTo(sliderGain(9), 9);
    expectClickFree(ctx);
  });

  it('a move in the middle of a ramp starts from where the ramp is, not from its end', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.setVolumes({ music: 10, sfx: 7 });
    await ctx.advance(MIX.volumeRampMs / 2);
    audio.setVolumes({ music: 1, sfx: 7 });
    await ctx.advance(MIX.volumeRampMs / 3);
    audio.setVolumes({ music: 5, sfx: 7 });
    await ctx.advance(MIX.volumeRampMs);
    expect(bus(audio, 'music').gain.value).toBeCloseTo(sliderGain(5), 9);
    expectClickFree(ctx);
  });

  it('music 0: its bus fades out, is disconnected and is no longer active (the scheduler places no notes)', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    expect(audio.active('music')).toBe(true);
    audio.setVolumes({ music: 0, sfx: 7 });
    expect(audio.active('music')).toBe(false);
    expect(audio.active('sfx')).toBe(true);
    await ctx.advance(MIX.volumeRampMs);
    expect(bus(audio, 'music').gain.value).toBe(0);
    expect(bus(audio, 'music').outputs.size).toBe(0);
    expect(ctx.state).toBe('running');
    // Back up: connected again, from silence.
    audio.setVolumes({ music: 4, sfx: 7 });
    expect(audio.active('music')).toBe(true);
    expect(bus(audio, 'music').outputs.size).toBe(1);
    await ctx.advance(MIX.volumeRampMs);
    expect(bus(audio, 'music').gain.value).toBeCloseTo(sliderGain(4), 9);
    expectClickFree(ctx);
  });

  it('a bus taken to 0 and back within its fade stays connected', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.setVolumes({ music: 0, sfx: 7 });
    await ctx.advance(MIX.volumeRampMs / 2);
    audio.setVolumes({ music: 6, sfx: 7 });
    await ctx.advance(MIX.volumeRampMs);
    expect(bus(audio, 'music').outputs.size).toBe(1);
    expect(bus(audio, 'music').gain.value).toBeCloseTo(sliderGain(6), 9);
  });

  it('both 0: the master fades, then the context is suspended; a slider up again resumes, then fades in', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    ctx.log.length = 0;
    audio.setVolumes({ music: 0, sfx: 0 });
    expect(audio.active('music') || audio.active('sfx') || audio.active('ambience')).toBe(false);
    expect(ctx.state).toBe('running');
    await ctx.advance(MIX.pauseFadeMs);
    expect(ctx.state).toBe('suspended');
    expect(master(ctx).gain.value).toBe(0);
    expect(ctx.log.indexOf('suspend')).toBeGreaterThan(ctx.log.findIndex((l) => l.startsWith('ramp')));
    ctx.log.length = 0;
    audio.setVolumes({ music: 0, sfx: 2 });
    const masterUp = ctx.log.indexOf(`ramp ${master(ctx).name} →${String(MIX.master)}`);
    expect(ctx.log.indexOf('resume')).toBeGreaterThanOrEqual(0);
    expect(masterUp).toBeGreaterThan(ctx.log.indexOf('resume'));
    await ctx.advance(MIX.resumeFadeMs);
    expect(master(ctx).gain.value).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });

  it('both 0 then a slider up before the fade ends: never suspended', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.setVolumes({ music: 0, sfx: 0 });
    await ctx.advance(MIX.pauseFadeMs / 2);
    audio.setVolumes({ music: 3, sfx: 0 });
    await ctx.advance(MIX.pauseFadeMs * 2);
    expect(ctx.log).not.toContain('suspend');
    expect(ctx.state).toBe('running');
  });
});

describe('pause / resume (SPEC §7.4)', () => {
  it('pause: the master ramps to silence, then suspend; resume: resume, then the master ramps up', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    ctx.log.length = 0;
    audio.pause();
    expect(audio.active('music')).toBe(false);
    expect(ctx.log).toEqual([`ramp ${master(ctx).name} →0`]);
    await ctx.advance(MIX.pauseFadeMs);
    expect(ctx.log).toEqual([`ramp ${master(ctx).name} →0`, 'suspend']);
    ctx.log.length = 0;
    audio.resume();
    expect(ctx.log).toEqual(['resume', `ramp ${master(ctx).name} →${String(MIX.master)}`]);
    expect(audio.active('music')).toBe(true);
    await ctx.advance(MIX.resumeFadeMs);
    expect(master(ctx).gain.value).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });

  it('a pause undone before its fade ends never suspends; a second pause is one suspend', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.pause();
    await ctx.advance(MIX.pauseFadeMs / 2);
    audio.resume();
    await ctx.advance(MIX.pauseFadeMs);
    expect(ctx.log).not.toContain('suspend');
    audio.pause();
    audio.pause();
    await ctx.advance(MIX.pauseFadeMs);
    expect(ctx.log.filter((l) => l === 'suspend')).toHaveLength(1);
    expectClickFree(ctx);
  });

  it('a page shown while the sliders are 0/0 stays suspended', async () => {
    const { ctx, audio } = setup({ music: 0, sfx: 0 });
    await ctx.advance(MIX.pauseFadeMs);
    expect(ctx.state).toBe('suspended');
    audio.pause();
    audio.resume();
    await ctx.advance(MIX.resumeFadeMs);
    expect(ctx.state).toBe('suspended');
  });

  it('a context the browser started suspended is resumed on the next gesture (wake)', () => {
    const { ctx, audio } = setup({ music: 7, sfx: 7 }, 'suspended');
    expect(ctx.log[0]).toBe('resume');
    ctx.state = 'suspended'; // The browser refused: no activation yet.
    audio.wake();
    expect(ctx.state).toBe('running');
  });
});

describe('hush (rewarded ad, M7-11)', () => {
  it('silences the master with a ramp, keeps the context running, and brings it back', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.hush(true);
    expect(audio.active('music')).toBe(false);
    await ctx.advance(MIX.pauseFadeMs * 4);
    expect(master(ctx).gain.value).toBe(0);
    expect(ctx.state).toBe('running');
    audio.hush(false);
    await ctx.advance(MIX.resumeFadeMs);
    expect(master(ctx).gain.value).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });
});

describe('followPage: visibilitychange / pagehide / pageshow', () => {
  class FakeDoc extends EventTarget {
    visibilityState: DocumentVisibilityState = 'visible';
  }

  it('hidden → fade, then suspend; visible → resume, then fade in; pagehide and pageshow too', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    const doc = new FakeDoc();
    const win = new EventTarget();
    const stop = followPage(audio, doc, win);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    await ctx.advance(MIX.pauseFadeMs);
    expect(ctx.state).toBe('suspended');
    doc.visibilityState = 'visible';
    ctx.log.length = 0;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(ctx.log[0]).toBe('resume');
    win.dispatchEvent(new Event('pagehide'));
    await ctx.advance(MIX.pauseFadeMs);
    expect(ctx.state).toBe('suspended');
    win.dispatchEvent(new Event('pageshow'));
    expect(ctx.state).toBe('running');
    stop();
    win.dispatchEvent(new Event('pagehide'));
    await ctx.advance(MIX.pauseFadeMs);
    expect(ctx.state).toBe('running');
    expectClickFree(ctx);
  });
});
