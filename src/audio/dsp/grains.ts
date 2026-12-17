// The ambience's grains (M7-09, SPEC §7.2: «шум + фільтри + гранулярні патерни»): short seeded PCM sounds the
// ambience voices play as buffers — a bird's phrase, a frog's croak, a cricket's trill, a clink of metal in the Sich, a
// crackle of the campfire. Pure and seeded (no `Math.random`): the same seed makes the same samples. Every grain starts
// and ends at exactly 0 (a smooth window or a fade), |x| ≤ 1.
import { AMBIENCE_VOICE, T60_LN } from '../config.ts';
import { fadeTail } from './envelope.ts';
import { hashUnit } from '../../core/rng.ts';

export type GrainKind = 'bird' | 'frog' | 'cricket' | 'clink' | 'crackle';

/** sin² window over n samples at i (0 at both ends). */
const hann = (i: number, n: number): number => {
  const s = Math.sin((Math.PI * i) / Math.max(1, n - 1));
  return s * s;
};

const TAU = 2 * Math.PI;

/**
 * A grain is made in pieces (AC 8: main-thread work in slices ≤ 4 ms even at CPU ×4): each maker is a generator that
 * yields after every `PIECE` samples and returns its buffer.
 */
const PIECE = AMBIENCE_VOICE.pieceSamples;
const G = AMBIENCE_VOICE.grains;
type Maker = Generator<void, Float32Array, undefined>;

/** A seeded value in [lo, hi). */
const pick = ([lo, hi]: readonly [number, number], u: number): number => lo + u * (hi - lo);
/** A seeded whole number in [lo, hi]. */
const count = ([lo, hi]: readonly [number, number], u: number): number => lo + Math.floor(u * (hi - lo + 1));
const samples = (ms: number, sr: number): number => Math.round((ms / 1000) * sr);

/** A bird's phrase: a few syllables, each a sine sweep (up or down) with a quick warble, under a sin² window. */
function* bird(sr: number, seed: number): Maker {
  const b = G.bird;
  const syllables = count(b.syllables, hashUnit(seed, 0));
  const parts: { from: number; to: number; ms: number; gap: number }[] = [];
  for (let k = 0; k < syllables; k++) {
    const base = pick(b.hz, hashUnit(seed, 10 + k));
    parts.push({
      from: base,
      to: base + (hashUnit(seed, 20 + k) - 0.5) * b.sweepHz,
      ms: pick(b.syllableMs, hashUnit(seed, 30 + k)),
      gap: pick(b.gapMs, hashUnit(seed, 40 + k)),
    });
  }
  const total = parts.reduce((s, p) => s + p.ms + p.gap, 0);
  const x = new Float32Array(samples(total, sr));
  let at = 0;
  let w = 0;
  for (const p of parts) {
    const n = samples(p.ms, sr);
    let phase = 0;
    for (let i = 0; i < n && at + i < x.length; i++) {
      const t = i / n;
      const hz = p.from + (p.to - p.from) * t + b.warbleDepthHz * Math.sin(TAU * b.warbleHz * (i / sr));
      phase += (TAU * hz) / sr;
      x[at + i] = b.amp * Math.sin(phase) * hann(i, n);
      if (++w % PIECE === 0) yield;
    }
    at += n + samples(p.gap, sr);
  }
  return x;
}

/** A frog's croak: a low buzz (a few harmonics) chopped by a fast pulse train, under a sin² window. */
function* frog(sr: number, seed: number): Maker {
  const f = G.frog;
  const f0 = pick(f.hz, hashUnit(seed, 0));
  const pulseHz = pick(f.pulseHz, hashUnit(seed, 1));
  const n = samples(pick(f.ms, hashUnit(seed, 2)), sr);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const pulse = Math.max(0, Math.sin(TAU * pulseHz * t)) ** 2;
    let body = 0;
    for (let h = 0; h < f.partials.length; h++) body += (f.partials[h] ?? 0) * Math.sin(TAU * (h + 1) * f0 * t);
    x[i] = f.amp * body * pulse * hann(i, n);
    if ((i + 1) % PIECE === 0) yield;
  }
  return x;
}

/** A cricket's song: a few chirps, each a few short pulses of a high tone, then quiet. */
function* cricket(sr: number, seed: number): Maker {
  const c = G.cricket;
  const hz = pick(c.hz, hashUnit(seed, 0));
  const pulses = count(c.pulses, hashUnit(seed, 1));
  const chirps = count(c.chirps, hashUnit(seed, 2));
  const chirpLen = samples((c.pulseMs + c.pulseGapMs) * pulses, sr);
  const chirpGap = samples(c.chirpGapMs, sr);
  const x = new Float32Array(chirps * chirpLen + chirpGap * (chirps - 1));
  const pn = samples(c.pulseMs, sr);
  const step = samples(c.pulseMs + c.pulseGapMs, sr);
  let w = 0;
  for (let k = 0; k < chirps; k++) {
    const c0 = k * (chirpLen + chirpGap);
    for (let p = 0; p < pulses; p++)
      for (let i = 0; i < pn; i++) {
        const j = c0 + p * step + i;
        if (j < x.length) x[j] = c.amp * Math.sin((TAU * hz * j) / sr) * hann(i, pn);
        if (++w % PIECE === 0) yield;
      }
  }
  return x;
}

/** A clink of metal (a sabre, a kettle, a horseshoe): inharmonic partials with fast, unequal decays. */
function* clink(sr: number, seed: number): Maker {
  const c = G.clink;
  const f = pick(c.hz, hashUnit(seed, 0));
  const n = samples(c.ms, sr);
  const attack = samples(c.attackMs, sr);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const [ratio, a, decayMs] of c.partials)
      s += a * Math.sin((TAU * (f * ratio) * i) / sr) * Math.exp((-T60_LN * i) / ((decayMs / 1000) * sr));
    x[i] = c.amp * s * Math.min(1, i / attack);
    if ((i + 1) % PIECE === 0) yield;
  }
  return fadeTail(x, sr, c.fadeMs);
}

/** A crackle of the fire: a few milliseconds of seeded noise through a one-pole lowpass, a fast decay. */
function* crackle(sr: number, seed: number): Maker {
  const c = G.crackle;
  const n = samples(pick(c.ms, hashUnit(seed, 0)), sr);
  const a = pick(c.smooth, hashUnit(seed, 1));
  const x = new Float32Array(n);
  let y = 0;
  for (let i = 0; i < n; i++) {
    y += a * (hashUnit(seed, 100 + i) * 2 - 1 - y);
    x[i] = c.amp * y * Math.exp((-T60_LN * i) / n) * Math.min(1, i / c.attackSamples);
    if ((i + 1) % PIECE === 0) yield;
  }
  return fadeTail(x, sr, c.fadeMs);
}

const MAKERS: Readonly<Record<GrainKind, (sr: number, seed: number) => Maker>> = {
  bird,
  frog,
  cricket,
  clink,
  crackle,
};

/** Clamps to [−1, 1] and pins both ends at 0. */
function finish(x: Float32Array): Float32Array {
  for (let i = 0; i < x.length; i++) x[i] = Math.max(-1, Math.min(1, x[i] ?? 0));
  if (x.length > 0) {
    x[0] = 0;
    x[x.length - 1] = 0;
  }
  return x;
}

/** A grain made piece by piece: `run()` does about `PIECE` samples of work; true once `out` is the finished grain. */
export interface GrainJob {
  run(): boolean;
  readonly out: () => Float32Array;
}

export function grainJob(kind: GrainKind, sr: number, seed: number, variant: number): GrainJob {
  const gen = MAKERS[kind](sr, (seed ^ Math.imul(variant + 1, 0x9e3779b1)) >>> 0);
  let x: Float32Array | null = null;
  return {
    run: () => {
      if (x) return true;
      const r = gen.next();
      if (r.done) x = finish(r.value);
      return x !== null;
    },
    out: () => {
      if (!x) throw new Error(`grain ${kind} not made yet`);
      return x;
    },
  };
}

/** Grain `variant` of `kind` at `sr` at once: |x| ≤ 1, x[0] = x[last] = 0. */
export function grain(kind: GrainKind, sr: number, seed: number, variant: number): Float32Array {
  const job = grainJob(kind, sr, seed, variant);
  while (!job.run());
  return job.out();
}
