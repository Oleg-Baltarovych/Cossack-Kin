// Percussion buffers (ADR 025: bubon, kettle drums = noise buffers + a sine with a falling pitch). Both start from
// silence through a `PERC.attackMs` attack, fall 60 dB in `decayMs`, and end through a `PERC.tailMs` fade.
import { PERC, T60_LN } from '../config.ts';
import { fadeTail } from './envelope.ts';
import { noise } from './noise.ts';

export interface BurstOptions {
  readonly sr: number;
  readonly seed: number;
  /** Buffer length (ms). */
  readonly ms: number;
  /** T60 of the hit (ms). */
  readonly decayMs: number;
}

export interface ThumpOptions {
  readonly sr: number;
  /** Pitch at the hit (Hz). */
  readonly fromHz: number;
  /** Pitch the body settles to (Hz). */
  readonly toHz: number;
  readonly ms: number;
  readonly decayMs: number;
  /** Time constant of the pitch drop (ms), by default `PERC.dropMs`. */
  readonly dropMs?: number;
}

function checkDecay(decayMs: number): void {
  if (!(decayMs > 0)) throw new RangeError(`perc: decay ${String(decayMs)} ms is not a positive time`);
}

/** Attack × exponential decay at sample i. */
function hitGain(i: number, sr: number, decayMs: number): number {
  const attack = (PERC.attackMs / 1000) * sr;
  return Math.min(1, i / attack) * Math.exp((-T60_LN * i) / ((decayMs / 1000) * sr));
}

/** Seeded noise under a hit envelope: the skin and jingles of a bubon. */
export function noiseBurst(o: BurstOptions): Float32Array {
  checkDecay(o.decayMs);
  const x = noise(o.seed, Math.round((o.ms / 1000) * o.sr));
  for (let i = 0; i < x.length; i++) x[i] = (x[i] ?? 0) * hitGain(i, o.sr, o.decayMs);
  return fadeTail(x, o.sr, PERC.tailMs);
}

/** A sine whose pitch falls exponentially from `fromHz` towards `toHz`: the body of a drum. */
export function thump(o: ThumpOptions): Float32Array {
  checkDecay(o.decayMs);
  const x = new Float32Array(Math.round((o.ms / 1000) * o.sr));
  const tau = ((o.dropMs ?? PERC.dropMs) / 1000) * o.sr;
  let phase = 0;
  for (let i = 0; i < x.length; i++) {
    x[i] = Math.sin(phase) * hitGain(i, o.sr, o.decayMs);
    const hz = o.toHz + (o.fromHz - o.toHz) * Math.exp(-i / tau);
    phase += (2 * Math.PI * hz) / o.sr;
  }
  return fadeTail(x, o.sr, PERC.tailMs);
}
