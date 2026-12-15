// Gain ramps (AC 4 «no clicks»): every gain change on a sounding node is a ramp of at least `MIX.minRampMs`.
// The manager applies a `Ramp` with `linearRampToValueAtTime`; `rampValue` is the same line for buffers and tests.
import { MIX } from '../config.ts';

export interface Ramp {
  readonly from: number;
  readonly to: number;
  /** Duration, never below `MIX.minRampMs`. */
  readonly ms: number;
}

/** A linear ramp from `from` to `to`; a shorter (or non-finite) `ms` is lengthened to `MIX.minRampMs`. */
export function ramp(from: number, to: number, ms: number): Ramp {
  return { from, to, ms: Number.isFinite(ms) ? Math.max(ms, MIX.minRampMs) : MIX.minRampMs };
}

/** The ramp's value `tMs` after its start: `from` before, `to` after. */
export function rampValue(r: Ramp, tMs: number): number {
  if (tMs <= 0) return r.from;
  if (tMs >= r.ms) return r.to;
  return r.from + ((r.to - r.from) * tMs) / r.ms;
}

/** −60 dB as a natural-log amplitude ratio: exp(−T60_LN · t / T60) is 10⁻³ at t = T60. */
export const T60_LN = Math.log(1000);

/** Fades the last `ms` of `x` linearly to exactly 0 (in place), so a buffer that stops never clicks. */
export function fadeTail(x: Float32Array, sr: number, ms: number): Float32Array {
  const n = Math.min(x.length, Math.max(1, Math.round((ms / 1000) * sr)));
  for (let k = 0; k < n; k++) {
    const i = x.length - n + k;
    x[i] = (x[i] ?? 0) * ((n - 1 - k) / n);
  }
  return x;
}
