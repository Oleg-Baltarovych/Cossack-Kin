// Karplus–Strong plucked string computed in JS into a note buffer (ADR 025): a `DelayNode` loop is clamped to one
// render quantum (128 samples), so the high bandura/tsymbaly strings only exist here. The loop is
// delay N → two-point lowpass (damping s, delay s) → first-order allpass (fractional delay, Jaffe & Smith 1983)
// → loss g, with N + s + frac = sr / hz, so the pitch stays exact on the short loops of the high strings.
import { PLUCK } from '../config.ts';
import { T60_LN, fadeTail } from './envelope.ts';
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

/** The smallest fractional part the allpass gets: keeps its coefficient away from −1 (stable, flat phase delay). */
const MIN_FRAC = 0.1;

export function pluck(o: PluckOptions): Float32Array {
  const bright = Math.min(1, Math.max(0, o.bright));
  const s = PLUCK.maxDamping - bright * (PLUCK.maxDamping - PLUCK.minDamping);
  const loop = o.sr / o.hz - s;
  const n = Math.floor(loop - MIN_FRAC);
  if (!Number.isFinite(loop) || n < 2)
    throw new RangeError(`pluck: ${String(o.hz)} Hz cannot ring at ${String(o.sr)} Hz`);
  const frac = loop - n;
  const c = (1 - frac) / (1 + frac);
  const g = Math.exp(-T60_LN / (o.hz * o.decay));
  const length = Math.round(Math.min(o.sec ?? PLUCK.maxSec, PLUCK.maxSec) * o.sr);

  const y = new Float32Array(length);
  // Excitation: one period of seeded noise without its DC (DC would ring as an offset, not a tone).
  const burst = noise(o.seed, n);
  const mean = burst.reduce((sum, v) => sum + v, 0) / n;
  for (let i = 0; i < Math.min(n, length); i++) y[i] = (burst[i] ?? 0) - mean;

  let apIn = 0;
  let apOut = 0;
  for (let i = n; i < length; i++) {
    const lp = (1 - s) * (y[i - n] ?? 0) + s * (y[i - n - 1] ?? 0);
    const ap = c * lp + apIn - c * apOut;
    apIn = lp;
    apOut = ap;
    y[i] = g * ap;
  }

  let peak = 0;
  for (const v of y) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) for (let i = 0; i < length; i++) y[i] = ((y[i] ?? 0) / peak) * PLUCK.peak;
  return fadeTail(y, o.sr, PLUCK.tailMs);
}
