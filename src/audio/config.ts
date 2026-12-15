// Every audio number lives here (ADR 025, SPEC §7): mix, ramps, note cache, reverb, percussion. Not `src/content/` —
// this is not balance, and the module belongs to the lazy `audio` chunk (start code never imports `src/audio/`).
// Data only: no Web Audio, no DOM, so the pure `dsp/` code and its Node tests read the same numbers.

/** −60 dB as a natural-log amplitude ratio: exp(−T60_LN · t / T60) is 10⁻³ at t = T60 (a definition, not a tuning). */
export const T60_LN = Math.log(1000);

export const MIX = {
  /** The shortest gain change on a sounding node (AC 4 «no clicks»): every `ramp` lasts at least this long. */
  minRampMs: 25,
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
