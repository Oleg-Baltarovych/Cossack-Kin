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

/** Fades the last `ms` of `x` linearly to exactly 0 (in place), so a buffer that stops never clicks. */
export function fadeTail(x: Float32Array, sr: number, ms: number): Float32Array {
  const n = Math.min(x.length, Math.max(1, Math.round((ms / 1000) * sr)));
  for (let k = 0; k < n; k++) {
    const i = x.length - n + k;
    x[i] = (x[i] ?? 0) * ((n - 1 - k) / n);
  }
  return x;
}

/** One automation event of a param: a `setValueAtTime` anchor or the end of a `linearRampToValueAtTime`. */
export type EnvPoint = readonly [kind: 'set' | 'ramp', value: number, t: number];

export interface NoteEnvelopeOptions {
  /** Start (s, audio clock). */
  readonly when: number;
  /** Length (s): the level holds until `when + dur`, or until the attack is over if that is later. */
  readonly dur: number;
  readonly level: number;
  readonly attackMs: number;
  readonly releaseMs: number;
}

/**
 * A live note's gain (AC 4): silent at `when`, a ramp up to `level`, held, a ramp down to exactly 0; both ramps at
 * least `MIX.minRampMs`. A note shorter than its attack still finishes the attack before it falls (a cut ramp would
 * jump). `end` = the time the gain is 0 again: its nodes may stop then.
 */
export function noteEnvelope(o: NoteEnvelopeOptions): { readonly points: readonly EnvPoint[]; readonly end: number } {
  const up = ramp(0, o.level, o.attackMs).ms / 1000;
  const down = ramp(o.level, 0, o.releaseMs).ms / 1000;
  const hold = Math.max(o.when + o.dur, o.when + up);
  return {
    points: [
      ['set', 0, o.when],
      ['ramp', o.level, o.when + up],
      ['set', o.level, hold],
      ['ramp', 0, hold + down],
    ],
    end: hold + down,
  };
}

/** Schedules `points` on a param (a new node's, still silent before the first point). */
export function applyEnvelope(
  p: {
    setValueAtTime(v: number, t: number): unknown;
    linearRampToValueAtTime(v: number, t: number): unknown;
  },
  points: readonly EnvPoint[],
): void {
  for (const [kind, v, t] of points)
    if (kind === 'set') p.setValueAtTime(v, t);
    else p.linearRampToValueAtTime(v, t);
}
