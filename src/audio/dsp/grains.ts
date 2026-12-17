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
type Maker = Generator<void, Float32Array, undefined>;

/** A bird's phrase: 2–5 syllables, each a sine sweep (up or down) with a quick warble, under a sin² window. */
function* bird(sr: number, seed: number): Maker {
  const syllables = 2 + Math.floor(hashUnit(seed, 0) * 4);
  const parts: { from: number; to: number; ms: number; gap: number }[] = [];
  for (let k = 0; k < syllables; k++) {
    const base = 2_300 + hashUnit(seed, 10 + k) * 1_900;
    const sweep = (hashUnit(seed, 20 + k) - 0.5) * 1_400;
    parts.push({
      from: base,
      to: base + sweep,
      ms: 45 + hashUnit(seed, 30 + k) * 70,
      gap: 25 + hashUnit(seed, 40 + k) * 60,
    });
  }
  const total = parts.reduce((s, p) => s + p.ms + p.gap, 0);
  const x = new Float32Array(Math.round((total / 1000) * sr));
  let at = 0;
  let w = 0;
  for (const p of parts) {
    const n = Math.round((p.ms / 1000) * sr);
    let phase = 0;
    for (let i = 0; i < n && at + i < x.length; i++) {
      const t = i / n;
      const hz = p.from + (p.to - p.from) * t + 120 * Math.sin(TAU * 38 * (i / sr));
      phase += (TAU * hz) / sr;
      x[at + i] = 0.8 * Math.sin(phase) * hann(i, n);
      if (++w % PIECE === 0) yield;
    }
    at += n + Math.round((p.gap / 1000) * sr);
  }
  return x;
}

/** A frog's croak: a low buzz (a few harmonics) chopped by a 20–30 Hz pulse train, two or three pulses groups. */
function* frog(sr: number, seed: number): Maker {
  const f0 = 170 + hashUnit(seed, 0) * 110;
  const pulseHz = 20 + hashUnit(seed, 1) * 10;
  const ms = 160 + hashUnit(seed, 2) * 120;
  const n = Math.round((ms / 1000) * sr);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const pulse = Math.max(0, Math.sin(TAU * pulseHz * t)) ** 2;
    const body = Math.sin(TAU * f0 * t) + 0.5 * Math.sin(TAU * 2 * f0 * t) + 0.3 * Math.sin(TAU * 3 * f0 * t);
    x[i] = 0.45 * body * pulse * hann(i, n);
    if ((i + 1) % PIECE === 0) yield;
  }
  return x;
}

/** A cricket's chirp: 3–4 short pulses of a 4–5 kHz tone, then quiet. */
function* cricket(sr: number, seed: number): Maker {
  const hz = 4_000 + hashUnit(seed, 0) * 900;
  const pulses = 3 + Math.floor(hashUnit(seed, 1) * 2);
  const pulseMs = 14;
  const gapMs = 12;
  const chirps = 2 + Math.floor(hashUnit(seed, 2) * 2);
  const chirpGapMs = 140;
  const chirpLen = Math.round((((pulseMs + gapMs) * pulses) / 1000) * sr);
  const total = chirps * chirpLen + Math.round(((chirpGapMs * (chirps - 1)) / 1000) * sr);
  const x = new Float32Array(total);
  const pn = Math.round((pulseMs / 1000) * sr);
  const step = Math.round(((pulseMs + gapMs) / 1000) * sr);
  let w = 0;
  for (let c = 0; c < chirps; c++) {
    const c0 = c * (chirpLen + Math.round((chirpGapMs / 1000) * sr));
    for (let p = 0; p < pulses; p++)
      for (let i = 0; i < pn; i++) {
        const j = c0 + p * step + i;
        if (j < x.length) x[j] = 0.5 * Math.sin((TAU * hz * j) / sr) * hann(i, pn);
        if (++w % PIECE === 0) yield;
      }
  }
  return x;
}

/** A clink of metal (a sabre, a kettle, a horseshoe): three inharmonic partials with fast, unequal decays. */
function* clink(sr: number, seed: number): Maker {
  const f = 1_500 + hashUnit(seed, 0) * 900;
  const partials = [
    [f, 1, 120],
    [f * 2.76, 0.5, 70],
    [f * 5.4, 0.25, 40],
  ] as const;
  const n = Math.round(0.22 * sr);
  const attack = Math.round(0.002 * sr);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const [hz, a, decayMs] of partials)
      s += a * Math.sin((TAU * hz * i) / sr) * Math.exp((-T60_LN * i) / ((decayMs / 1000) * sr));
    x[i] = 0.5 * s * Math.min(1, i / attack);
    if ((i + 1) % PIECE === 0) yield;
  }
  return fadeTail(x, sr, 10);
}

/** A crackle of the fire: a few milliseconds of seeded noise through a one-pole lowpass, a fast decay. */
function* crackle(sr: number, seed: number): Maker {
  const ms = 6 + hashUnit(seed, 0) * 20;
  const n = Math.round((ms / 1000) * sr);
  const a = 0.35 + hashUnit(seed, 1) * 0.4;
  const x = new Float32Array(n);
  let y = 0;
  for (let i = 0; i < n; i++) {
    y += a * (hashUnit(seed, 100 + i) * 2 - 1 - y);
    x[i] = 1.6 * y * Math.exp((-T60_LN * i) / n) * Math.min(1, i / 8);
    if ((i + 1) % PIECE === 0) yield;
  }
  return fadeTail(x, sr, 2);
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
