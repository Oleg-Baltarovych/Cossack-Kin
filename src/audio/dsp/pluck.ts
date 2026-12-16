// Karplus–Strong plucked string computed in JS into a note buffer (ADR 025): a `DelayNode` loop is clamped to one
// render quantum (128 samples), so the high bandura/tsymbaly strings only exist here. The loop is
// delay N → two-point lowpass (damping s, delay s) → first-order allpass (fractional delay, Jaffe & Smith 1983)
// → loss g, with N + s + frac = sr / hz, so the pitch stays exact on the short loops of the high strings.
// `decay` is the real T60 of the fundamental on every string: g makes up for what the lowpass takes from it, and where
// the lowpass alone would take more than the decay allows (short high loops, a dark `bright`), s is lowered until
// it does not — high strings come out brighter, as real ones do (Jaffe & Smith's decay stretching, inverted).
import { PLUCK, T60_LN } from '../config.ts';
import { fadeTail } from './envelope.ts';
import { noise } from './noise.ts';

export interface PluckOptions {
  /** Fundamental (Hz). */
  readonly hz: number;
  /** T60 of the fundamental (s): time to fall 60 dB. */
  readonly decay: number;
  /** 0 = warm (strong loop lowpass) … 1 = bright. */
  readonly bright: number;
  /** Sample rate (Hz). */
  readonly sr: number;
  /** Seed of the excitation noise: same seed, same buffer. */
  readonly seed: number;
  /** Buffer length (s), at most and by default `PLUCK.maxSec`. */
  readonly sec?: number;
}

/** |H(ω)| of the two-point lowpass (1 − s) + s·z⁻¹: |H|² = 1 − 2s(1 − s)(1 − cos ω). */
function lowpassGain(s: number, w: number): number {
  return Math.sqrt(1 - 2 * s * (1 - s) * (1 - Math.cos(w)));
}

/** `s`, or the largest smaller damping whose gain at ω reaches `minGain` (s(1 − s) is rising on [0, 0.5]). */
function dampingFor(s: number, w: number, minGain: number): number {
  if (lowpassGain(s, w) >= minGain) return s;
  const k = (1 - minGain ** 2) / (2 * (1 - Math.cos(w)));
  return k >= 0.25 ? s : Math.max(0, (1 - Math.sqrt(1 - 4 * k)) / 2);
}

/** A pluck made in pieces: `run(samples)` does about that many samples of work; true once `out` is the buffer. */
export interface PluckJob {
  readonly out: Float32Array;
  run(samples: number): boolean;
}

/** The pluck as resumable work (the note cache spreads it over idle slices); same output as `pluck`. */
export function pluckJob(o: PluckOptions): PluckJob {
  if (Number.isNaN(o.bright)) throw new RangeError('pluck: bright is NaN');
  if (!(o.decay > 0)) throw new RangeError(`pluck: decay ${String(o.decay)} s is not a positive time`);
  const bright = Math.min(1, Math.max(0, o.bright));
  const w0 = (2 * Math.PI * o.hz) / o.sr;
  // Loop gain per period the fundamental may keep, and the least the lowpass must pass so that g stays < 1.
  const keep = Math.exp(-T60_LN / (o.hz * o.decay));
  const s = dampingFor(PLUCK.maxDamping - bright * (PLUCK.maxDamping - PLUCK.minDamping), w0, keep / PLUCK.maxLoopGain);
  const loop = o.sr / o.hz - s;
  const n = Math.floor(loop - PLUCK.minFrac);
  if (!Number.isFinite(loop) || !(n >= PLUCK.minLoopSamples))
    throw new RangeError(`pluck: ${String(o.hz)} Hz cannot ring at ${String(o.sr)} Hz`);
  const frac = loop - n;
  const c = (1 - frac) / (1 + frac);
  const g = Math.min(PLUCK.maxLoopGain, keep / lowpassGain(s, w0));
  const length = Math.round(Math.min(o.sec ?? PLUCK.maxSec, PLUCK.maxSec) * o.sr);

  const y = new Float32Array(length);
  // Excitation: one period of seeded noise without its DC (DC would ring as an offset, not a tone).
  const burst = noise(o.seed, n);
  const mean = burst.reduce((sum, v) => sum + v, 0) / n;
  for (let i = 0; i < Math.min(n, length); i++) y[i] = (burst[i] ?? 0) - mean;

  // Three passes over the buffer — the loop, the peak, the scale — each resumable at any sample.
  let phase: 'loop' | 'peak' | 'scale' | 'done' = 'loop';
  let i = n;
  let apIn = 0;
  let apOut = 0;
  let peak = 0;
  const run = (samples: number): boolean => {
    let left = samples;
    while (left > 0 && phase !== 'done') {
      const end = Math.max(i, Math.min(length, i + left));
      left -= end - i;
      if (phase === 'loop') {
        for (; i < end; i++) {
          const lp = (1 - s) * (y[i - n] ?? 0) + s * (y[i - n - 1] ?? 0);
          const ap = c * lp + apIn - c * apOut;
          apIn = lp;
          apOut = ap;
          y[i] = g * ap;
        }
      } else if (phase === 'peak') {
        for (; i < end; i++) peak = Math.max(peak, Math.abs(y[i] ?? 0));
      } else {
        if (peak > 0) for (; i < end; i++) y[i] = ((y[i] ?? 0) / peak) * PLUCK.peak;
        i = end;
      }
      if (i < length) continue;
      i = 0;
      if (phase === 'scale') fadeTail(y, o.sr, PLUCK.tailMs);
      phase = phase === 'loop' ? 'peak' : phase === 'peak' ? 'scale' : 'done';
    }
    return phase === 'done';
  };
  return { out: y, run };
}

/** The pluck in one go. */
export function pluck(o: PluckOptions): Float32Array {
  const job = pluckJob(o);
  job.run(Number.POSITIVE_INFINITY);
  return job.out;
}
