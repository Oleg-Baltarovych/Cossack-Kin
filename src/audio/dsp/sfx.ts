// The SFX's sound (M7-10, SPEC §7.3): each sound is a recipe of layers (`SFX_VOICE.layers`, config.ts) — struck
// partials (coins, bells, wooden ticks), the surma (brass harmonics that «open»), a drum's falling body and its
// low-passed skin noise — summed into one mono buffer at the context's rate and scaled to `SFX_VOICE.peak`. Pure and
// seeded (no `Math.random`). Every layer starts from 0 through a sin² attack and ends at 0 through a cos² fade, and
// nothing reaches far above 6 kHz: the render's click gate (a 12 kHz high-pass) sees no SFX onset as a click.
import { hashUnit } from '../../core/rng.ts';
import { SFX, SFX_IDS, SFX_VOICE, T60_LN, type SfxId, type SfxLayer } from '../config.ts';

const TAU = 2 * Math.PI;
const PIECE = SFX.pieceSamples;
/** Q of the two biquads of a 4th-order Butterworth (as `metrics.ts`'s high-pass). */
const BUTTERWORTH_Q4 = [0.5411961, 1.306563] as const;

const samples = (ms: number, sr: number): number => Math.round((ms / 1000) * sr);

/** sin² rise over `a` samples at i (1 after). */
const rise = (i: number, a: number): number => (i >= a ? 1 : Math.sin((Math.PI / 2) * (i / a)) ** 2);
/** cos² fall over the last `f` of `n` samples at i (1 before). */
const fall = (i: number, n: number, f: number): number => {
  const left = n - 1 - i;
  return left >= f ? 1 : Math.sin((Math.PI / 2) * (Math.max(0, left) / f)) ** 2;
};
const decay = (i: number, sr: number, t60Ms: number): number => Math.exp((-T60_LN * i) / ((t60Ms / 1000) * sr));

/** A layer's length in samples (a horn adds its release to the held note). */
function lengthOf(l: SfxLayer, sr: number): number {
  return samples(l.kind === 'horn' ? l.ms + l.releaseMs : l.ms, sr);
}

/** A 4th-order lowpass as two RBJ biquads, run sample by sample (its state lives across pieces). */
function lowpass(hz: number, sr: number): (x: number) => number {
  const stages = BUTTERWORTH_Q4.map((q) => {
    const w = (TAU * hz) / sr;
    const alpha = Math.sin(w) / (2 * q);
    const cos = Math.cos(w);
    const a0 = 1 + alpha;
    return {
      b0: (1 - cos) / 2 / a0,
      b1: (1 - cos) / a0,
      a1: (-2 * cos) / a0,
      a2: (1 - alpha) / a0,
      x1: 0,
      x2: 0,
      y1: 0,
      y2: 0,
    };
  });
  return (x) => {
    let v = x;
    for (const s of stages) {
      const y = s.b0 * v + s.b1 * s.x1 + s.b0 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2;
      s.x2 = s.x1;
      s.x1 = v;
      s.y2 = s.y1;
      s.y1 = y;
      v = y;
    }
    return v;
  };
}

/** One layer's samples, added into `x` from its start; yields after every `PIECE` samples. */
function* layer(x: Float32Array, l: SfxLayer, sr: number, seed: number): Generator<void, void, undefined> {
  const at = samples(l.at, sr);
  const n = lengthOf(l, sr);
  const attack = Math.max(1, samples(l.attackMs, sr));
  const edge = Math.max(1, Math.min(samples(SFX_VOICE.tailMs, sr), Math.floor(n / 2)));
  let phase = 0;
  const lp = l.kind === 'noise' ? lowpass(l.lowpassHz, sr) : null;
  // A ring's partials as rotating phasors with a per-sample decay factor: no sin/exp per sample (the bank is idle work).
  const partials =
    l.kind === 'ring'
      ? l.partials.map(([ratio, level, t60]) => {
          const w = (TAU * l.hz * ratio) / sr;
          return { c: Math.cos(w), s: Math.sin(w), re: level, im: 0, d: decay(1, sr, t60) };
        })
      : [];
  for (let i = 0; i < n && at + i < x.length; i++) {
    let v = 0;
    if (l.kind === 'ring') {
      for (const p of partials) {
        v += p.im;
        const re = (p.re * p.c - p.im * p.s) * p.d;
        p.im = (p.re * p.s + p.im * p.c) * p.d;
        p.re = re;
      }
      v *= rise(i, attack) * fall(i, n, edge);
    } else if (l.kind === 'horn') {
      const t = (i / sr) * 1000;
      // Vibrato: none before `vibratoDelayMs`, full depth as long again after it.
      const depth = Math.max(0, Math.min(1, (t - l.vibratoDelayMs) / l.vibratoDelayMs)) * l.vibratoCents;
      phase += (TAU * l.hz * 2 ** ((depth * Math.sin((TAU * l.vibratoHz * t) / 1000)) / 1200)) / sr;
      const open = 1 - l.bright + l.bright * Math.min(1, t / l.brightMs);
      // sin((k + 1)φ) by the Chebyshev recurrence: one sin and one cos per sample for all the harmonics.
      const c2 = 2 * Math.cos(phase);
      let below = 0;
      let at1 = Math.sin(phase);
      for (let k = 0; k < l.harmonics.length; k++) {
        v += (l.harmonics[k] ?? 0) * (k === 0 ? 1 : open) * at1;
        const next = c2 * at1 - below;
        below = at1;
        at1 = next;
      }
      v *= rise(i, attack) * fall(i, n, Math.max(1, samples(l.releaseMs, sr)));
    } else if (l.kind === 'thump') {
      const hz = l.toHz + (l.fromHz - l.toHz) * Math.exp(-i / ((l.dropMs / 1000) * sr));
      phase += (TAU * hz) / sr;
      v = Math.sin(phase) * decay(i, sr, l.decayMs) * rise(i, attack) * fall(i, n, edge);
    } else if (lp) {
      v = lp(hashUnit(seed, i) * 2 - 1) * decay(i, sr, l.decayMs) * rise(i, attack) * fall(i, n, edge);
    }
    x[at + i] = (x[at + i] ?? 0) + l.amp * v;
    if ((i + 1) % PIECE === 0) yield;
  }
}

/** A sound's layers into one buffer, then scaled to `SFX_VOICE.peak`; its first and last samples are exactly 0. */
function* make(id: SfxId, sr: number): Generator<void, Float32Array, undefined> {
  const layers: readonly SfxLayer[] = SFX_VOICE.layers[id];
  const end = layers.reduce((m, l) => Math.max(m, samples(l.at, sr) + lengthOf(l, sr)), 0);
  const x = new Float32Array(end + samples(SFX_VOICE.tailMs, sr));
  const base = (SFX.seed ^ Math.imul(SFX_IDS.indexOf(id) + 1, 0x9e3779b1)) >>> 0;
  for (let k = 0; k < layers.length; k++) {
    const l = layers[k];
    if (l) yield* layer(x, l, sr, (base ^ Math.imul(k + 1, 0x85ebca6b)) >>> 0);
  }
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const scale = peak > 0 ? SFX_VOICE.peak / peak : 0;
  for (let i = 0; i < x.length; i++) {
    x[i] = (x[i] ?? 0) * scale;
    if ((i + 1) % PIECE === 0) yield;
  }
  x[0] = 0;
  x[x.length - 1] = 0;
  return x;
}

/** A sound made piece by piece: `run()` does about `SFX.pieceSamples` samples of work; true once `out` is made. */
export interface SfxJob {
  run(): boolean;
  readonly out: () => Float32Array;
}

export function sfxJob(id: SfxId, sr: number): SfxJob {
  const gen = make(id, sr);
  let x: Float32Array | null = null;
  return {
    run: () => {
      if (x) return true;
      const r = gen.next();
      if (r.done) x = r.value;
      return x !== null;
    },
    out: () => {
      if (!x) throw new Error(`sfx ${id} not made yet`);
      return x;
    },
  };
}

/** Sound `id` at `sr` at once. */
export function sfx(id: SfxId, sr: number): Float32Array {
  const job = sfxJob(id, sr);
  while (!job.run());
  return job.out();
}
