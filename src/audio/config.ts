// Every audio number lives here (ADR 025, SPEC §7): mix, ramps, note cache, reverb, percussion. Not `src/content/` —
// this is not balance, and the module belongs to the lazy `audio` chunk (start code never imports `src/audio/`).
// Data only: no Web Audio, no DOM, so the pure `dsp/` code and its Node tests read the same numbers.
import type { Plucked } from './song.ts';

/** −60 dB as a natural-log amplitude ratio: exp(−T60_LN · t / T60) is 10⁻³ at t = T60 (a definition, not a tuning). */
export const T60_LN = Math.log(1000);

export const MIX = {
  /** The shortest gain change on a sounding node (AC 4 «no clicks»): every `ramp` lasts at least this long. */
  minRampMs: 25,
  /** A slider step: the bus gain falls this many dB per step below 10 (10 → 0 dB, 7 → −9 dB, 1 → −27 dB; 0 = off). */
  sliderDbPerStep: 3,
  /** The master level under the limiter (headroom for the buses' sum). */
  master: 0.8,
  /** A slider move: the bus glides to its new level. */
  volumeRampMs: 80,
  /** The first sound after the gesture: the master grows from silence (SPEC §7.4, Q5: music grows 3 s). */
  startFadeMs: 3_000,
  /** Back from the background or a hush: the master grows from silence again. */
  resumeFadeMs: 600,
  /** Into the background, both sliders 0 or a hush: the master fades to silence (then the context is suspended). */
  silenceFadeMs: 250,
  /**
   * After a fade to 0, before `suspend()` or a bus `disconnect()`: the timer runs on the wall clock, the ramp on the
   * audio clock (which may lag) — the manager also checks the audio clock reached the ramp's end.
   */
  suspendMarginMs: 50,
} as const;

/**
 * The master limiter (a `DynamicsCompressor` set hard) against clipping (AC 5). Chrome's compressor adds automatic
 * makeup gain (≈ +3 dB at these settings: ceiling ≈ −2.5 dBFS), so it is a safety net, not a brickwall; AC 5 «no clip»
 * is proven by the offline render of the real graph (M7-05 / M7-12), not by these numbers.
 */
export const LIMITER = {
  thresholdDb: -6,
  kneeDb: 0,
  ratio: 20,
  attackSec: 0.002,
  releaseSec: 0.1,
} as const;

/** Karplus–Strong note cache (ADR 025): mono buffers, played by `AudioBufferSourceNode` with `playbackRate`. */
export const PLUCK = {
  /** Sample rate of the note buffers. */
  sampleRate: 24_000,
  /** Longest note buffer (s). */
  maxSec: 1.5,
  /** Peak of a rendered note (|x|), headroom under full scale for the mix. */
  peak: 0.9,
  /** Fade-out at the buffer end, so a string still ringing when the buffer stops does not click (ms). */
  tailMs: 30,
  /** `bright` 0 → the loop lowpass at its warmest (two-point average, the classic KS). */
  maxDamping: 0.5,
  /** `bright` 1 → the least damping that still darkens the string a little. */
  minDamping: 0.05,
  /**
   * Fractional delay the allpass takes, in [minFrac, minFrac + 1): with [0.5, 1.5) its coefficient stays in
   * [−0.2, 0.33], where its phase delay is nearly flat (little dispersion of the harmonics).
   */
  minFrac: 0.5,
  /** Shortest whole delay line (samples): below it the loop cannot hold a period. */
  minLoopSamples: 2,
  /** Loop gain ceiling after the lowpass make-up: always < 1, so the loop never grows. */
  maxLoopGain: 0.99999,
} as const;

/** Algorithmic impulse response for the `ConvolverNode` reverb (quality med/high, Q10). */
export const IR = {
  /** IR length as a multiple of RT60 (past RT60 the tail is under −60 dB). */
  lengthPerRt60: 1.1,
  /** Stereo: one decorrelated noise per channel. */
  channels: 2,
} as const;

/** Percussion buffers: bubon / kettle drum skin noise and the pitch-dropping body. */
export const PERC = {
  /** Attack of a hit (ms): fast enough to be a hit, never a step from silence. */
  attackMs: 1,
  /** Fade-out at the buffer end (ms). */
  tailMs: 10,
  /** Time constant of a thump's pitch drop (ms). */
  dropMs: 60,
} as const;

/**
 * The music look-ahead scheduler (ADR 025): its own timer, notes placed on the audio clock `ctx.currentTime`, so a
 * late or throttled timer only shortens the window ahead — it never moves a note. The look-ahead must outlast the
 * interval with room for a late tick.
 */
export const SCHEDULER = {
  /** Timer period (ms). */
  intervalMs: 50,
  /** How far ahead of the audio clock notes are placed (ms). */
  lookaheadMs: 300,
  /**
   * The earliest a note is placed ahead of the clock (ms): the song's first note, and the first after an idle stretch
   * or a late timer (what fell behind is dropped, never played as a burst).
   */
  leadMs: 30,
} as const;

/** The note cache (ADR 025): one Karplus–Strong buffer per instrument and pitch bucket, made in idle slices. */
export const NOTE_CACHE = {
  /** Semitones per buffer: the bucket's middle pitch is rendered, its neighbours play it at `playbackRate` 2^(±1/12). */
  bucketSemitones: 3,
  /** Main-thread work per slice (ms, SPEC §12.4 AC 8). */
  sliceMs: 4,
  /** `requestIdleCallback` timeout (ms): a busy page still gets its slices. */
  idleTimeoutMs: 200,
  /** All note buffers together (B, SPEC §12.4 «≤ 8 MB»). */
  maxBytes: 8_000_000,
  /**
   * Samples of Karplus–Strong work per piece: a slice runs pieces while the next one fits its budget. A 1.5 s buffer
   * is 3 passes × 36 000 samples (≈ 0.35 ms warm, ≈ 6 ms cold in Node — over a slice, hence the pieces).
   */
  pieceSamples: 2_048,
  /**
   * The cost estimate of the next piece is the dearest recent one, decaying by this factor per piece: one cold (JIT)
   * piece does not keep every later slice at one piece.
   */
  costDecay: 0.9,
} as const;

/** A plucked instrument's string: its playable MIDI range (notes outside are not played) and its Karplus–Strong tone. */
export interface PluckedTone {
  readonly low: number;
  readonly high: number;
  /** T60 of the fundamental (s). */
  readonly decay: number;
  /** 0 warm … 1 bright. */
  readonly bright: number;
  /** Buffer length (s) ≤ `PLUCK.maxSec`. */
  readonly sec: number;
  /** Seed of the instrument's excitation noise (the bucket is added). */
  readonly seed: number;
}

/** First tones, tuned by ear in M7-05 / M7-06 / M7-07. Ranges bound the cache (≈ 5.2 MB for all three). */
export const PLUCKED = {
  bandura: { low: 40, high: 84, decay: 1.4, bright: 0.45, sec: 1.5, seed: 0x6261 },
  tsymbaly: { low: 52, high: 88, decay: 1.0, bright: 0.8, sec: 1.2, seed: 0x7473 },
  kobza: { low: 43, high: 76, decay: 0.9, bright: 0.35, sec: 1.2, seed: 0x6b6f },
} as const satisfies Record<Plucked, PluckedTone>;

/**
 * Seeded per-note variation of the plucks (no two strikes of a bucket identical — no «machine gun»): a detune and a
 * velocity jitter from a hash of the note (its time, part and pitch), so a render is reproducible. Small first values;
 * the M7-05 listening sets them.
 */
export const PLUCK_VARY = {
  /** Largest detune either way (cents). */
  detuneCents: 4,
  /** Largest velocity cut (fraction of the velocity). */
  gainJitter: 0.08,
  seed: 0x766172,
} as const;
