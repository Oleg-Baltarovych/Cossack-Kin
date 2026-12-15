// Algorithmic impulse response for the `ConvolverNode` reverb (ADR 025, quality med/high): decorrelated seeded noise
// per channel under an exponential envelope that falls 60 dB in `rt60` seconds.
import { hash32 } from '../../core/rng.ts';
import { IR } from '../config.ts';
import { T60_LN } from './envelope.ts';
import { noise } from './noise.ts';

export interface IrOptions {
  readonly sr: number;
  /** Reverberation time (s): −60 dB. */
  readonly rt60: number;
  readonly seed: number;
  /** Channels, by default `IR.channels` (stereo). */
  readonly channels?: number;
}

/** One `Float32Array` per channel, `rt60 · IR.lengthPerRt60` seconds long. */
export function impulseResponse(o: IrOptions): Float32Array[] {
  const length = Math.round(o.rt60 * IR.lengthPerRt60 * o.sr);
  const k = T60_LN / (o.rt60 * o.sr);
  return Array.from({ length: o.channels ?? IR.channels }, (_, ch) => {
    const x = noise(hash32(o.seed, ch), length);
    for (let i = 0; i < length; i++) x[i] = (x[i] ?? 0) * Math.exp(-k * i);
    return x;
  });
}
