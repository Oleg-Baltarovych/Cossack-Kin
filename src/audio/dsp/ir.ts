// Algorithmic impulse response for the `ConvolverNode` reverb (ADR 025, quality med/high): decorrelated seeded noise
// per channel under an exponential envelope that falls 60 dB in `rt60` seconds.
import { hash32, hashUnit } from '../../core/rng.ts';
import { IR, T60_LN } from '../config.ts';

export interface IrOptions {
  readonly sr: number;
  /** Reverberation time (s): −60 dB. */
  readonly rt60: number;
  readonly seed: number;
  /** Channels, by default `IR.channels` (stereo). */
  readonly channels?: number;
}

/** The IR as resumable work (M7-05: a 48 kHz stereo IR is ≈ 3–6 ms in Node, too long for one idle slice). */
export interface IrJob {
  /** One `Float32Array` per channel, filled by `run`. */
  readonly out: readonly Float32Array[];
  /** Does about `samples` samples of work; true once `out` is the whole IR. */
  run(samples: number): boolean;
}

export function irJob(o: IrOptions): IrJob {
  const length = Math.round(o.rt60 * IR.lengthPerRt60 * o.sr);
  const k = T60_LN / (o.rt60 * o.sr);
  const out = Array.from({ length: o.channels ?? IR.channels }, () => new Float32Array(length));
  let ch = 0;
  let i = 0;
  return {
    out,
    run: (samples) => {
      let left = samples;
      for (; ch < out.length && left > 0; ch++, i = 0) {
        const x = out[ch];
        if (!x) break;
        const seed = hash32(o.seed, ch);
        const end = Math.min(length, i + left);
        left -= end - i;
        // As `noise`: the uniform sample is stored as float32 first, then shaped.
        for (; i < end; i++) x[i] = Math.fround(hashUnit(seed, i) * 2 - 1) * Math.exp(-k * i);
        if (i < length) return false;
      }
      return ch >= out.length;
    },
  };
}

/** One `Float32Array` per channel, `rt60 · IR.lengthPerRt60` seconds long. */
export function impulseResponse(o: IrOptions): Float32Array[] {
  const job = irJob(o);
  job.run(Number.POSITIVE_INFINITY);
  return [...job.out];
}
