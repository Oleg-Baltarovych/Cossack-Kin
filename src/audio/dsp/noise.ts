// Seeded white noise (ADR 025: no `Math.random` in audio — the same seed renders the same buffer in tests, offline
// renders and on the phone). `hash32` is stateless, so sample i never depends on how much noise was drawn before.
import { hash32 } from '../../core/rng.ts';

/** `length` samples of uniform white noise in [-1, 1) for `seed`. */
export function noise(seed: number, length: number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = (hash32(seed, i) / 2 ** 32) * 2 - 1;
  return out;
}
