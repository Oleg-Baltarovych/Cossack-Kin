// M7-03: the audio manager on a fake AudioContext (ADR 025, SPEC §7.1/§7.4): buses, master limiter, volumes, pause and
// hush — never a jump on a sounding param, every change a ramp ≥ MIX.minRampMs; both sliders 0 → suspended; hidden →
// fade, then suspend; visible → resume, then fade in.
import { describe, expect, it } from 'vitest';
import { AD_HUSH_ATTR, AD_HUSH_EVENT, LIMITER, MIX } from '../../../src/audio/config.ts';
import { createAudio, followAds, followPage, type Audio } from '../../../src/audio/manager.ts';
import { sliderGain } from '../../../src/audio/mix.ts';
import { FakeContext, type FakeGain } from './fake-context.ts';

const MIN_RAMP_S = MIX.minRampMs / 1000;
/** A fade to silence and the margin after it: when a suspend or a disconnect may come. */
const SILENT = MIX.silenceFadeMs + MIX.suspendMarginMs;
const OFF = MIX.volumeRampMs + MIX.suspendMarginMs;

function setup(volumes = { music: 7, sfx: 7 }, state: AudioContextState | 'interrupted' = 'running') {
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

/** What a gain sounds at now (the param's `.value` is the stale last write, as in the engines). */
const level = (ctx: FakeContext, g: FakeGain): number => g.gain.valueAt(ctx.currentTime);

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
  it('music, ambience and sfx buses → master → limiter (set from LIMITER) → output', () => {
    const { ctx, audio } = setup();
    const m = master(ctx);
    for (const b of ['music', 'ambience', 'sfx'] as const) expect([...bus(audio, b).outputs]).toEqual([m]);
    const [limiter] = ctx.compressors;
    expect(limiter?.threshold.value).toBe(LIMITER.thresholdDb);
    expect(limiter?.knee.value).toBe(LIMITER.kneeDb);
    expect(limiter?.ratio.value).toBe(LIMITER.ratio);
    expect(limiter?.attack.value).toBe(LIMITER.attackSec);
    expect(limiter?.release.value).toBe(LIMITER.releaseSec);
    expect([...(limiter?.outputs ?? [])]).toEqual([ctx.destination]);
  });

  it('the first sound fades in over MIX.startFadeMs (Q5), from silence', async () => {
    const { ctx } = setup();
    const m = master(ctx);
    expect(m.gain.valueAt(0)).toBe(0);
    await ctx.advance(MIX.startFadeMs / 2);
    expect(level(ctx, m)).toBeGreaterThan(0);
    expect(level(ctx, m)).toBeLessThan(MIX.master);
    await ctx.advance(MIX.startFadeMs);
    expect(level(ctx, m)).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });
});

describe('setVolumes: live sliders, never a jump', () => {
  it('a slider move glides its buses to the new level («Звуки» = ambience + sfx, Q4)', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.setVolumes({ music: 3, sfx: 9 });
    await ctx.advance(MIX.volumeRampMs);
    expect(level(ctx, bus(audio, 'music'))).toBeCloseTo(sliderGain(3), 9);
    expect(level(ctx, bus(audio, 'ambience'))).toBeCloseTo(sliderGain(9), 9);
    expect(level(ctx, bus(audio, 'sfx'))).toBeCloseTo(sliderGain(9), 9);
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
    expect(level(ctx, bus(audio, 'music'))).toBeCloseTo(sliderGain(5), 9);
    expectClickFree(ctx);
  });

  it('music 0: its bus fades out, is disconnected and is no longer active (the scheduler places no notes)', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    expect(audio.active('music')).toBe(true);
    audio.setVolumes({ music: 0, sfx: 7 });
    expect(audio.active('music')).toBe(false);
    expect(audio.active('sfx')).toBe(true);
    await ctx.advance(OFF);
    expect(level(ctx, bus(audio, 'music'))).toBe(0);
    expect(bus(audio, 'music').outputs.size).toBe(0);
    expect(ctx.state).toBe('running');
    // Back up: connected again, from silence.
    audio.setVolumes({ music: 4, sfx: 7 });
    expect(audio.active('music')).toBe(true);
    expect(bus(audio, 'music').outputs.size).toBe(1);
    await ctx.advance(MIX.volumeRampMs);
    expect(level(ctx, bus(audio, 'music'))).toBeCloseTo(sliderGain(4), 9);
    expectClickFree(ctx);
  });

  it('a bus is disconnected only once the audio clock has its gain at 0 (a lagging clock waits longer)', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.setVolumes({ music: 0, sfx: 7 });
    await ctx.advance(OFF, { audio: false });
    expect(bus(audio, 'music').outputs.size).toBe(1);
    await ctx.advance(OFF);
    expect(bus(audio, 'music').outputs.size).toBe(0);
  });

  it('a bus taken to 0 and back within its fade stays connected', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.setVolumes({ music: 0, sfx: 7 });
    await ctx.advance(MIX.volumeRampMs / 2);
    audio.setVolumes({ music: 6, sfx: 7 });
    await ctx.advance(OFF);
    expect(bus(audio, 'music').outputs.size).toBe(1);
    expect(level(ctx, bus(audio, 'music'))).toBeCloseTo(sliderGain(6), 9);
  });

  it('both 0: the master fades, then the context is suspended; a slider up again resumes, then fades in', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    ctx.log.length = 0;
    audio.setVolumes({ music: 0, sfx: 0 });
    expect(audio.active('music') || audio.active('sfx') || audio.active('ambience')).toBe(false);
    expect(ctx.state).toBe('running');
    await ctx.advance(SILENT);
    expect(ctx.state).toBe('suspended');
    expect(level(ctx, master(ctx))).toBe(0);
    expect(ctx.log.indexOf('suspend')).toBeGreaterThan(ctx.log.findIndex((l) => l.startsWith('ramp')));
    ctx.log.length = 0;
    audio.setVolumes({ music: 0, sfx: 2 });
    const masterUp = ctx.log.indexOf(`ramp ${master(ctx).name} →${String(MIX.master)}`);
    expect(ctx.log.indexOf('resume')).toBeGreaterThanOrEqual(0);
    expect(masterUp).toBeGreaterThan(ctx.log.indexOf('resume'));
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });

  it('both 0 then a slider up before the fade ends: never suspended', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.setVolumes({ music: 0, sfx: 0 });
    await ctx.advance(MIX.silenceFadeMs / 2);
    audio.setVolumes({ music: 3, sfx: 0 });
    await ctx.advance(SILENT * 2);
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
    await ctx.advance(SILENT);
    expect(ctx.log).toEqual([`ramp ${master(ctx).name} →0`, 'suspend']);
    ctx.log.length = 0;
    audio.resume();
    expect(ctx.log).toEqual(['resume', `ramp ${master(ctx).name} →${String(MIX.master)}`]);
    expect(audio.active('music')).toBe(true);
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });

  it('a pause during the 3-s start fade ramps down from where the fade is', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs / 3);
    const mid = level(ctx, master(ctx));
    expect(mid).toBeGreaterThan(0);
    audio.pause();
    const down = master(ctx).gain.ramps.at(-1);
    expect(down?.from).toBeCloseTo(mid, 9);
    expect(down?.to).toBe(0);
    await ctx.advance(SILENT);
    expect(ctx.state).toBe('suspended');
    expectClickFree(ctx);
  });

  it('a resume right after a pause rises from the master’s level in the middle of its fade', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.pause();
    await ctx.advance(MIX.silenceFadeMs / 2);
    const mid = level(ctx, master(ctx));
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(MIX.master);
    audio.resume();
    expect(master(ctx).gain.ramps.at(-1)?.from).toBeCloseTo(mid, 9);
    await ctx.advance(MIX.resumeFadeMs + SILENT);
    expect(ctx.log).not.toContain('suspend');
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });

  it('a pause undone before its fade ends never suspends; a second pause is one suspend', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.pause();
    await ctx.advance(MIX.silenceFadeMs / 2);
    audio.resume();
    await ctx.advance(SILENT);
    expect(ctx.log).not.toContain('suspend');
    audio.pause();
    audio.pause();
    await ctx.advance(SILENT);
    expect(ctx.log.filter((l) => l === 'suspend')).toHaveLength(1);
    expectClickFree(ctx);
  });

  it('the suspend waits for the audio clock: a fade the clock has not finished is never cut', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.pause();
    await ctx.advance(SILENT, { audio: false });
    expect(ctx.log).not.toContain('suspend');
    await ctx.advance(SILENT);
    expect(ctx.state).toBe('suspended');
    expect(level(ctx, master(ctx))).toBe(0);
  });

  it('pause → resume → pause while the engine still holds the suspend: it ends suspended, the resume in between ran', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    ctx.suspendMode = 'hold';
    audio.pause();
    await ctx.advance(SILENT);
    expect(ctx.log.filter((l) => l === 'suspend')).toHaveLength(1);
    expect(ctx.state).toBe('running'); // The engine has not answered yet.
    audio.resume();
    expect(ctx.log.at(-2)).toBe('resume'); // Asked although the state still reads running: the suspend is pending.
    audio.pause();
    await ctx.advance(SILENT);
    await ctx.settleSuspend();
    await ctx.settleSuspend();
    expect(ctx.log.filter((l) => l === 'suspend')).toHaveLength(2);
    expect(ctx.state).toBe('suspended');
  });

  it('a refused suspend leaves the manager awake: the next pause asks again', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    ctx.suspendMode = 'reject';
    audio.pause();
    await ctx.advance(SILENT);
    expect(ctx.state).toBe('running');
    audio.resume();
    expect(ctx.log).not.toContain('resume'); // Not asleep: nothing to resume.
    ctx.suspendMode = 'now';
    audio.pause();
    await ctx.advance(SILENT);
    expect(ctx.state).toBe('suspended');
  });

  it('pause(now) (pagehide, freeze) suspends at once, without the wall-clock wait', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.pause(true);
    await ctx.advance(0);
    expect(ctx.state).toBe('suspended');
    audio.resume();
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expect(master(ctx).gain.jumps).toEqual([]);
  });

  it('a page shown while the sliders are 0/0 stays suspended', async () => {
    const { ctx, audio } = setup({ music: 0, sfx: 0 });
    await ctx.advance(SILENT);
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

  it('an «interrupted» context (iOS: a call, Siri) is resumed on the next gesture', () => {
    const { ctx, audio } = setup();
    ctx.state = 'interrupted';
    audio.wake();
    expect(ctx.log).toContain('resume');
    expect(ctx.state).toBe('running');
  });

  it('a refused resume is asked again on every later gesture', async () => {
    const { ctx, audio } = setup({ music: 7, sfx: 7 }, 'suspended');
    ctx.resumeMode = 'reject';
    ctx.state = 'suspended';
    audio.wake();
    await ctx.advance(0);
    audio.wake();
    expect(ctx.log.filter((l) => l === 'resume')).toHaveLength(3);
    ctx.resumeMode = 'now';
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
    await ctx.advance(SILENT * 4);
    expect(level(ctx, master(ctx))).toBe(0);
    expect(ctx.state).toBe('running');
    audio.hush(false);
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });

  it('hushed across a pause and a resume: still silent until the hush ends', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.hush(true);
    audio.pause();
    await ctx.advance(SILENT);
    expect(ctx.state).toBe('suspended');
    audio.resume();
    expect(ctx.state).toBe('running');
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBe(0);
    expect(audio.active('music')).toBe(false);
    audio.hush(false);
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });
});

describe('followAds: the UI’s ad mark around a shown ad (M7-11)', () => {
  /** `document` as `followAds` reads it: the mark on `<html>`, the change event. */
  class AdDoc extends EventTarget {
    readonly marks = new Set<string>();
    readonly documentElement = { hasAttribute: (n: string): boolean => this.marks.has(n) };
    mark(on: boolean): void {
      if (on) this.marks.add(AD_HUSH_ATTR);
      else this.marks.delete(AD_HUSH_ATTR);
      this.dispatchEvent(new Event(AD_HUSH_EVENT));
    }
  }

  it('on → the master ramps to silence, the buses idle, the context keeps running; off → it ramps back', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    const doc = new AdDoc();
    const stop = followAds(audio, doc);
    doc.mark(true);
    expect(audio.active('sfx')).toBe(false);
    await ctx.advance(SILENT * 4);
    expect(level(ctx, master(ctx))).toBe(0);
    expect(ctx.state).toBe('running');
    doc.mark(false);
    expect(audio.active('sfx')).toBe(true);
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
    const ramps = master(ctx).gain.ramps;
    expect(ramps.slice(-2).map((r) => r.to)).toEqual([0, MIX.master]);
    stop();
    doc.mark(true);
    expect(audio.active('sfx')).toBe(true);
  });

  it('the chunk starts while an ad shows (its tap the first gesture): hushed at once, back once the mark goes', async () => {
    const { ctx, audio } = setup();
    const doc = new AdDoc();
    doc.mark(true); // Before the chunk listens.
    followAds(audio, doc);
    expect(audio.active('music')).toBe(false);
    await ctx.advance(MIX.startFadeMs);
    expect(level(ctx, master(ctx))).toBe(0);
    doc.mark(false);
    await ctx.advance(MIX.startFadeMs);
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });

  it('the hush ends while the page is hidden: still silent and suspended until the page is back', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    audio.hush(true);
    audio.pause();
    await ctx.advance(SILENT);
    audio.hush(false);
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBe(0);
    expect(ctx.state).toBe('suspended');
    expect(audio.active('music')).toBe(false);
    audio.resume();
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });
});

describe('followPage: visibilitychange / pagehide / pageshow / freeze', () => {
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
    await ctx.advance(SILENT);
    expect(ctx.state).toBe('suspended');
    doc.visibilityState = 'visible';
    ctx.log.length = 0;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(ctx.log[0]).toBe('resume');
    win.dispatchEvent(new Event('pagehide'));
    await ctx.advance(0);
    expect(ctx.state).toBe('suspended'); // At once: the page may never run another timer.
    win.dispatchEvent(new Event('pageshow'));
    expect(ctx.state).toBe('running');
    stop();
    win.dispatchEvent(new Event('pagehide'));
    await ctx.advance(SILENT);
    expect(ctx.state).toBe('running');
  });

  it('hidden with throttled timers: a later pagehide suspends at once; back again, the late timer suspends nothing', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    const doc = new FakeDoc();
    const win = new EventTarget();
    followPage(audio, doc, win);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    await ctx.advance(SILENT * 10, { wall: false }); // The fade is over on the audio clock; no timer ran.
    expect(ctx.state).toBe('running');
    win.dispatchEvent(new Event('pagehide'));
    await ctx.advance(0, { wall: false });
    expect(ctx.state).toBe('suspended');
    doc.visibilityState = 'visible';
    win.dispatchEvent(new Event('pageshow'));
    expect(ctx.state).toBe('running');
    await ctx.advance(SILENT * 2); // The throttled timer fires now: stale, it must not suspend the shown page.
    expect(ctx.state).toBe('running');
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
  });

  it('bfcache: pagehide (persisted) suspends at once; the restore’s pageshow (persisted) resumes and fades in', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    const doc = new FakeDoc();
    const win = new EventTarget();
    followPage(audio, doc, win);
    const transition = (type: string): Event => Object.assign(new Event(type), { persisted: true });
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(transition('pagehide'));
    await ctx.advance(0, { wall: false });
    expect(ctx.state).toBe('suspended');
    // Restored: visible, and only a pageshow (persisted) — no visibilitychange in some engines.
    doc.visibilityState = 'visible';
    win.dispatchEvent(transition('pageshow'));
    expect(ctx.state).toBe('running');
    expect(audio.active('music')).toBe(true);
    await ctx.advance(MIX.resumeFadeMs);
    expect(level(ctx, master(ctx))).toBeCloseTo(MIX.master, 9);
    expectClickFree(ctx);
  });

  it('a document `freeze` (Page Lifecycle) suspends at once', async () => {
    const { ctx, audio } = setup();
    await ctx.advance(MIX.startFadeMs);
    const doc = new FakeDoc();
    followPage(audio, doc, new EventTarget());
    doc.dispatchEvent(new Event('freeze'));
    await ctx.advance(0, { wall: false });
    expect(ctx.state).toBe('suspended');
  });
});
