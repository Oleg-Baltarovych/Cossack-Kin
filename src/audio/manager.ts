// The audio manager (ADR 025, SPEC §7.1/§7.4, plan M7-03): the one owner of the live AudioContext's graph — buses
// `music`, `ambience`, `sfx` → master → limiter → output. Every gain change on a node that may sound is a ramp of at
// least `MIX.minRampMs` anchored at the value the param has now (never a jump, AC 4). A slider at 0 fades its bus out
// and disconnects it (its scheduler idles: `active` is false); both at 0, the page hidden: the master fades to silence,
// then the context is suspended; back: `resume()` first, then the master fades in. `hush` (a rewarded ad, M7-11)
// silences the master with a ramp and keeps the context running.
// Written against narrow structural types, so the unit tests drive it with a fake context (tests/unit/audio).
import { LIMITER, MIX } from './config.ts';
import { ramp } from './dsp/envelope.ts';
import { sliderGain, sliderOf, type Bus, type Volumes } from './mix.ts';

export interface ParamLike {
  value: number;
  cancelScheduledValues(t: number): unknown;
  setValueAtTime(v: number, t: number): unknown;
  linearRampToValueAtTime(v: number, t: number): unknown;
}

export interface NodeLike {
  connect(to: NodeLike): unknown;
  disconnect(): void;
}

export interface GainLike extends NodeLike {
  readonly gain: ParamLike;
}

export interface CompressorLike extends NodeLike {
  readonly threshold: ParamLike;
  readonly knee: ParamLike;
  readonly ratio: ParamLike;
  readonly attack: ParamLike;
  readonly release: ParamLike;
}

export interface ContextLike<G extends GainLike = GainLike> {
  readonly currentTime: number;
  /** 'interrupted': iOS/Safari (a call, Siri) — not in the DOM typings yet. */
  readonly state: AudioContextState | 'interrupted';
  readonly destination: NodeLike;
  createGain(): G;
  createDynamicsCompressor(): CompressorLike;
  suspend(): Promise<void>;
  resume(): Promise<void>;
}

export interface Audio<G extends GainLike = GainLike> {
  /** A bus's input: the players (scheduler, ambience, SFX) connect here. */
  bus(name: Bus): G;
  /** False: the bus's slider is 0, the page is away or hushed — its scheduler places nothing. */
  active(name: Bus): boolean;
  /** The device-pref sliders, live. */
  setVolumes(volumes: Volumes): void;
  /** The page went away (hidden): fade, then suspend; `now` (pagehide, freeze): suspend at once. */
  pause(now?: boolean): void;
  /** The page is back: resume, then fade in (unless both sliders are 0). */
  resume(): void;
  /** Silence for a rewarded ad (M7-11): a ramp, the context keeps running. */
  hush(on: boolean): void;
  /** A user gesture: resume a context the browser started (or kept) suspended, if sound is wanted. */
  wake(): void;
}

const BUSES: readonly Bus[] = ['music', 'ambience', 'sfx'];

const timer = (ms: number): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, ms);
  });

/** A param's last automation: a line from (t0, from) to (t1, to), flat after. */
interface Line {
  readonly from: number;
  readonly to: number;
  readonly t0: number;
  readonly t1: number;
}

const valueAt = (l: Line, t: number): number =>
  t >= l.t1 ? l.to : t <= l.t0 ? l.from : l.from + ((l.to - l.from) * (t - l.t0)) / (l.t1 - l.t0);

export interface Glider {
  /** Sets a param before anything sounds through it (a new node). */
  readonly preset: (p: ParamLike, v: number) => void;
  /** Glides `p` from its value now to `to` (a ramp of at least MIX.minRampMs). */
  readonly glide: (p: ParamLike, to: number, ms: number) => void;
  /** Where `p`'s last ramp ends (s; 0 if none). */
  readonly endOf: (p: ParamLike) => number;
}

/**
 * Gain changes that never jump (AC 4): each param's last line is tracked, so a glide anchors at the value the param
 * has now — never `param.value`, which reads differently mid-automation between engines.
 */
export function createGlider(now: () => number): Glider {
  const lines = new Map<ParamLike, Line>();
  return {
    preset: (p, v) => {
      p.value = v;
      lines.set(p, { from: v, to: v, t0: 0, t1: 0 });
    },
    glide: (p, to, ms) => {
      const t = now();
      const line = lines.get(p);
      const from = line ? valueAt(line, t) : p.value;
      const r = ramp(from, to, ms);
      const t1 = t + r.ms / 1000;
      p.cancelScheduledValues(t);
      p.setValueAtTime(from, t);
      p.linearRampToValueAtTime(to, t1);
      lines.set(p, { from, to, t0: t, t1 });
    },
    endOf: (p) => lines.get(p)?.t1 ?? 0,
  };
}

export function createAudio<G extends GainLike>(
  ctx: ContextLike<G>,
  initial: Volumes,
  wait: (ms: number) => Promise<void> = timer,
): Audio<G> {
  const { preset, glide, endOf } = createGlider(() => ctx.currentTime);

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = LIMITER.thresholdDb;
  limiter.knee.value = LIMITER.kneeDb;
  limiter.ratio.value = LIMITER.ratio;
  limiter.attack.value = LIMITER.attackSec;
  limiter.release.value = LIMITER.releaseSec;
  limiter.connect(ctx.destination);
  const master = ctx.createGain();
  preset(master.gain, 0);
  master.connect(limiter);

  let volumes = initial;
  const buses = new Map<Bus, G>();
  /** A bus's place in its fade-out: bumped by every change, so a stale fade never disconnects a bus raised again. */
  const busGen = new Map<Bus, number>();
  const connected = new Set<Bus>();
  for (const name of BUSES) {
    const g = ctx.createGain();
    const level = sliderGain(sliderOf(volumes, name));
    preset(g.gain, level);
    if (level > 0) {
      g.connect(master);
      connected.add(name);
    }
    buses.set(name, g);
    busGen.set(name, 0);
  }

  let away = false;
  let hushed = false;
  /** Sound wanted: on the page and a slider above 0. */
  let wanted = true;
  let wantGen = 0;
  /** We asked for a suspend (its promise may still be pending: `ctx.state` still says running). */
  let asleep = false;
  let sleepGen = 0;
  let masterTo = 0;
  let started = false;

  const wantNow = (): boolean => !away && (volumes.music > 0 || volumes.sfx > 0);
  /** Ms of `p`'s line still ahead on the audio clock. */
  const left = (p: ParamLike): number => (endOf(p) - ctx.currentTime) * 1000;

  /**
   * Runs `then` once the audio clock has `p` at the end of its line (+ `MIX.suspendMarginMs`), while `ok()` holds: the
   * timer is the wall clock, the ramp is on the audio clock — a lagging audio clock waits again, so a suspend or a
   * disconnect never cuts a fade (a click).
   */
  const whenDone = (p: ParamLike, ok: () => boolean, then: () => void): void => {
    const step = (ms: number): void => {
      void wait(ms).then(() => {
        if (!ok()) return;
        const l = left(p);
        // A context that is not running has a standing clock: nothing more to wait for.
        if (l > 0 && ctx.state === 'running') step(l + MIX.suspendMarginMs);
        else then();
      });
    };
    step(Math.max(0, left(p)) + MIX.suspendMarginMs);
  };

  const sleep = (): void => {
    if (asleep) return;
    asleep = true;
    const token = ++sleepGen;
    ctx.suspend().catch(() => {
      // Refused: still running — the next pause asks again.
      if (token === sleepGen) asleep = false;
    });
  };

  /** `now`: the page is leaving (pagehide, freeze) — suspend at once, it may never run another timer. */
  const sync = (now = false): void => {
    const want = wantNow();
    // Not only 'suspended': iOS leaves a context 'interrupted' (a call, Siri) until a resume.
    if (want && (asleep || ctx.state !== 'running')) {
      asleep = false;
      sleepGen += 1;
      // The master's ramp below is on the context clock: it plays out once the context runs. A refused resume (no
      // user activation yet) is not lost: the state stays not running, so the next gesture (`wake`) asks again.
      ctx.resume().catch(() => undefined);
    }
    const to = want && !hushed ? MIX.master : 0;
    if (to !== masterTo) {
      glide(master.gain, to, to === 0 ? MIX.silenceFadeMs : started ? MIX.resumeFadeMs : MIX.startFadeMs);
      masterTo = to;
      started ||= to > 0;
    }
    if (want !== wanted) {
      wanted = want;
      const gen = ++wantGen;
      if (!want) whenDone(master.gain, () => gen === wantGen && !wantNow(), sleep);
    }
    // Background timers may be throttled for long: any later call (an event, a gesture) suspends once the fade is over.
    if (!want && (now || left(master.gain) + MIX.suspendMarginMs <= 0)) sleep();
  };

  const bus = (name: Bus): G => {
    const g = buses.get(name);
    if (!g) throw new Error(`no bus ${name}`);
    return g;
  };

  sync();

  return {
    bus,
    active: (name) => !away && !hushed && sliderOf(volumes, name) > 0,
    setVolumes: (next) => {
      const before = volumes;
      volumes = next;
      for (const name of BUSES) {
        const level = sliderGain(sliderOf(next, name));
        if (level === sliderGain(sliderOf(before, name))) continue;
        const g = bus(name);
        const gen = (busGen.get(name) ?? 0) + 1;
        busGen.set(name, gen);
        if (level > 0 && !connected.has(name)) {
          g.connect(master);
          connected.add(name);
        }
        glide(g.gain, level, MIX.volumeRampMs);
        if (level === 0)
          whenDone(
            g.gain,
            () => busGen.get(name) === gen,
            () => {
              g.disconnect();
              connected.delete(name);
            },
          );
      }
      sync();
    },
    pause: (now) => {
      away = true;
      sync(now);
    },
    resume: () => {
      away = false;
      sync();
    },
    hush: (on) => {
      hushed = on;
      sync();
    },
    wake: () => {
      sync();
    },
  };
}

/**
 * The page's lifecycle drives `pause`/`resume` (SPEC §7.4; like `driveGame`): `visibilitychange`, `pagehide`, and
 * `pageshow` (a page back from the bfcache fires no visibility change). Returns the stop function.
 */
export function followPage(
  audio: Pick<Audio, 'pause' | 'resume'>,
  doc: EventTarget & { readonly visibilityState: DocumentVisibilityState },
  win: EventTarget,
): () => void {
  const follow = (): void => {
    if (doc.visibilityState === 'visible') audio.resume();
    else audio.pause();
  };
  const leaving = (): void => {
    audio.pause(true);
  };
  doc.addEventListener('visibilitychange', follow);
  doc.addEventListener('freeze', leaving);
  win.addEventListener('pagehide', leaving);
  win.addEventListener('pageshow', follow);
  return () => {
    doc.removeEventListener('visibilitychange', follow);
    doc.removeEventListener('freeze', leaving);
    win.removeEventListener('pagehide', leaving);
    win.removeEventListener('pageshow', follow);
  };
}
