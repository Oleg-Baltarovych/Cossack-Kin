// Every audio number lives here (ADR 025, SPEC §7): mix, ramps, note cache, reverb, percussion. Not `src/content/` —
// this is not balance, and the module belongs to the lazy `audio` chunk (start code never imports `src/audio/`).
// Data only: no Web Audio, no DOM, so the pure `dsp/` code and its Node tests read the same numbers.
import type { Instrument, Live, Plucked } from './song.ts';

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

/**
 * Theme switching (M7-08, SPEC §7.1, AC 1): a land change, a land view or day ↔ night hands the music from one
 * playback to another on a bar line — the new one starts there, the old one places no more melody and fades out.
 */
export const THEME = {
  /** The crossfade (SPEC §7.1: 1.5 s): the old playback's fade-out, the new one's glide from the old level to its own. */
  crossfadeMs: 1_500,
  /** After the fade, before the old playback's nodes are released (ms of audio time; it is silent by then). */
  releaseMarginMs: 100,
  /**
   * The night boundary's hysteresis (M7-09): a band of minutes around each night edge (the sky's night and dawn keys) —
   * the variant follows the sky only once the time of day is this deep past the edge, so a clock that wobbles around
   * a key (a frame nudged back and forth, a `?time=` at the key) never switches the music.
   */
  nightBandMin: 10,
  /**
   * The hand-over bar: the first bar line not yet placed that no note of these held melodic voices crosses (a note
   * crossing it would overlap the new playback's next one, or be cut), searched this many bars ahead; else the first.
   */
  cleanAcross: ['sopilka', 'reedFlute'],
  maxWaitBars: 4,
  /**
   * Voices the old playback keeps placing through its fade (until the fade ends): the held drone joins its next note
   * instead of releasing under the fade — its 2 s release × the fade would dip (M7-06 review).
   */
  carry: ['drone'],
  /**
   * Song note caches kept resident: the playing theme and the one before it (a land-view round trip does not remake
   * its buffers); the two largest themes together fit `NOTE_CACHE.maxBytes` (test).
   */
  residentSongs: 2,
} as const satisfies {
  readonly cleanAcross: readonly Instrument[];
  readonly carry: readonly Instrument[];
  readonly [k: string]: unknown;
};

/** A land's song chunk: loads tried (the first, then once more on a later gesture if it failed — offline). */
export const SONG_LOAD = { tries: 2 } as const;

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
  /**
   * The song starts once the buckets of its first seconds are made (≈ Khortytsia's intro + the first bar of A); the
   * rest is made meanwhile in order of first use, well before it plays (`@audio-perf`: gesture → music start).
   */
  openingSec: 8,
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

/** Live-node voices' playable MIDI ranges (notes outside are not played; the song tests hold every theme inside). */
export const LIVE_RANGE = {
  sopilka: { low: 67, high: 91 },
  reedFlute: { low: 64, high: 88 },
  drone: { low: 33, high: 57 },
  bubon: { low: 36, high: 60 },
} as const satisfies Record<Live, { readonly low: number; readonly high: number }>;

/** A blown voice (ADR 025): an oscillator of a few harmonics + delayed LFO vibrato + band-passed breath noise. */
export interface FluteTone {
  /** Amplitudes of harmonics 1…n (a `PeriodicWave`). */
  readonly harmonics: readonly number[];
  readonly attackMs: number;
  readonly releaseMs: number;
  readonly vibratoHz: number;
  /** Vibrato depth either way (cents), reached `vibratoDelayMs` + `vibratoRiseMs` into a note. */
  readonly vibratoCents: number;
  readonly vibratoDelayMs: number;
  readonly vibratoRiseMs: number;
  /** Breath noise level against the tone, held through the note. */
  readonly breath: number;
  /** Breath level at the attack («chiff»), falling to `breath` in `chiffMs`. */
  readonly chiff: number;
  readonly chiffMs: number;
  /** Breath band: centre = pitch × `breathAt`, its Q. */
  readonly breathAt: number;
  readonly breathQ: number;
  readonly seed: number;
}

/** First tones (M7-05 sketch); the owner's listening (G1, M7-06/07) tunes them. The reed flute is breathier. */
export const FLUTE = {
  sopilka: {
    harmonics: [1, 0.2, 0.09, 0.035, 0.015],
    attackMs: 45,
    releaseMs: 110,
    vibratoHz: 5.2,
    vibratoCents: 12,
    vibratoDelayMs: 220,
    vibratoRiseMs: 300,
    breath: 0.06,
    chiff: 0.2,
    chiffMs: 70,
    breathAt: 2.5,
    breathQ: 0.9,
    seed: 0x736f70,
  },
  reedFlute: {
    harmonics: [1, 0.12, 0.12, 0.03],
    attackMs: 70,
    releaseMs: 150,
    vibratoHz: 4.6,
    vibratoCents: 9,
    vibratoDelayMs: 260,
    vibratoRiseMs: 400,
    breath: 0.14,
    chiff: 0.28,
    chiffMs: 90,
    breathAt: 2,
    breathQ: 0.7,
    seed: 0x726664,
  },
} as const satisfies Record<'sopilka' | 'reedFlute', FluteTone>;

/** The flutes' breath noise: one seeded loop per tone; a note starts it at an offset that moves with its time. */
export const BREATH = {
  /** Length of the loop (s). */
  loopSec: 1,
  /** Offset into the loop per second of song time (s/s): two notes never breathe the same stretch. */
  offsetPerSec: 0.37,
} as const;

/** The drone: root + fifth saws through a lowpass; one held voice — a note of the same pitch extends it. */
export const DRONE = {
  /** Semitones above the note sounded with it (root, fifth). */
  intervals: [0, 7],
  /** Detune of each oscillator (cents): a slow beat between them, the «bellows». */
  detuneCents: [-3, 4],
  cutoffHz: 420,
  q: 0.7,
  attackMs: 1_500,
  releaseMs: 2_000,
  /** A held drone's glide to the next note's velocity. */
  glideMs: 600,
  /** After the release, before its oscillators stop (ms of audio time). */
  stopMarginMs: 100,
  /** A note this close after the held one's end (s; float slack on the shared step grid) still extends it. */
  joinSec: 1e-6,
} as const;

/** The bubon: a skin noise burst + a pitch-dropping body (`dsp/perc.ts`), buffers made once per pitch. */
export const BUBON = {
  skinMs: 160,
  skinDecayMs: 130,
  skin: 0.35,
  bodyMs: 420,
  bodyDecayMs: 340,
  /** The body's pitch at the hit, as a multiple of the note's. */
  dropFrom: 1.6,
  body: 0.8,
  seed: 0x627562,
} as const;

/** The music mix: each instrument's channel (level × the note's velocity; pan −1…1) and the reverb send. */
export const MUSIC = {
  level: { bandura: 0.5, tsymbaly: 0.45, kobza: 0.5, sopilka: 0.32, reedFlute: 0.3, drone: 0.13, bubon: 0.45 },
  pan: { bandura: -0.2, tsymbaly: -0.15, kobza: -0.2, sopilka: 0.18, reedFlute: 0.18, drone: 0, bubon: 0.05 },
  /** The algorithmic reverb (`dsp/ir.ts`) on the music bus: RT60 (s), the day send (the night's is in its song). */
  reverb: { rt60: 2.4, day: 0.22, seed: 0x726576, fadeInMs: 500 },
} as const satisfies {
  readonly level: Record<Instrument, number>;
  readonly pan: Record<Instrument, number>;
  /** `fadeInMs`: the send's rise once the IR (made in idle slices) is in the convolver. */
  readonly reverb: { readonly rt60: number; readonly day: number; readonly seed: number; readonly fadeInMs: number };
};

/** The offline render (`pnpm audio:render`, debug hook `__CK_AUDIO__.render`): a phone's output format. */
export const RENDER = { sampleRate: 48_000, channels: 2 } as const;

/**
 * The click metric (AC 4): the render through a 4th-order Butterworth high-pass at `hpHz`, then the largest |Δ| between
 * neighbouring samples. Above `hpHz` the sustained voices have almost nothing (the drone is low-passed, the flutes
 * have ≤ 5 harmonics); a gain step has its energy everywhere: a step of a sounding tone measures ≈ 0.52 × its amplitude,
 * the same change as a `MIX.minRampMs` ramp ≈ 0.0002 × (unit test). The plucks' Karplus–Strong excitation is a noise
 * burst, upsampled from 24 kHz with images above 12 kHz: as steep as a click until its highs die out. Measured on the
 * Khortytsia sketch (M7-05): the worst value with the onsets masked 0 / 20 / 60 / 100 ms = 0.155 / 0.064 / 0.020 /
 * 0.0063 (the last one 100 ms after the lowest bass, F2: still a pluck tail); the seam ±100 ms = 0.00015. Hence a
 * 100 ms mask and `maxStep` 0.01 = the clean worst × 1.6: a gain step of a tone from ≈ 0.02 (−34 dBFS) up fails.
 * The mask is on the summed signal, so it would also hide a step in a sustained voice within 100 ms of a pluck: the
 * same threshold is therefore applied, unmasked, to a second render of the sustained voices alone (the stem — flutes,
 * drone, buses, reverb; `RenderRequest.stem`). Together the two gates cover every gain change.
 */
export const CLICK = {
  hpHz: 12_000,
  maxStep: 0.01,
  /** After each buffer-voice onset (pluck, bubon), the stretch the gate leaves out (ms): its noise burst. */
  onsetMs: 100,
  /** The window around a loop seam checked on its own (ms either way). */
  seamMs: 100,
} as const;

/** AC 5 «no overload», checked on the offline render. */
export const LEVELS = { maxPeakDbfs: -1, maxDc: 0.001 } as const;

/**
 * The ambience (M7-09, SPEC §7.2, AC 2): seven layers on the `ambience` bus (the «Звуки» slider, Q4) — the gains are
 * `ambience.ts` `ambienceMix` of what the camera sees; the voices are `ambienceVoices.ts`. `level`: each layer's gain
 * at mix 1 (the layer's share of the bus). Gains in the table are 0…1.
 */
export const AMBIENCE = {
  level: { water: 0.2, reeds: 0.09, birds: 0.16, night: 0.13, rain: 0.16, hubbub: 0.12, fire: 0.22 },
  /** Day light: 0 → 1 over this long from the sky's dawn key (the dusk key → the night key falls 1 → 0). */
  dawnRampMin: 60,
  /** Water by land 2's level (land 1, no level: `mid`). */
  water: { low: 0.55, mid: 0.75, high: 0.88, flood: 1 },
  /** Reeds: the river's share and the farm's (reeds by the yards), × (calm + (1 − calm) × wind). */
  reeds: { river: 0.8, farm: 0.3, calm: 0.25 },
  /** How much each zone in view gives a living layer (the farm is the most alive by day and night). */
  birds: { farm: 1, suburb: 0.7, sich: 0.3 },
  night: { farm: 1, suburb: 0.8, sich: 0.45 },
  /** Hubbub and fire: the Sich in view; by day the fire is lower (the night's level is 1), the hubbub at night. */
  hubbub: { night: 0.55 },
  fire: { day: 0.35 },
  /** Rain: birds, frogs and crickets hush; the fire and the hubbub drop a little. */
  rainHush: { birds: 0.25, night: 0.35, hubbub: 0.7, fire: 0.6 },
  /** A layer below this gain places no grains and starts no noise chain (CPU bound). */
  minGain: 0.01,
  /** A playing noise chain stops only below this (hysteresis: a level hovering at `minGain` does not flap). */
  minGainOff: 0.005,
  /** A change of the scene's mix: each layer glides this long (a pan across a zone border is a crossfade). */
  glideMs: 1_200,
  /** The scene is read this often (SPEC §7.1: `soundScene()` at 4 Hz); grains are placed on every timer tick. */
  sceneEveryMs: 250,
  /** Live grains at most, per layer and over all (AC 8: no node explosion; a grain past the bound is skipped). */
  maxGrains: { birds: 3, night: 4, hubbub: 2, fire: 6 },
  maxGrainsAll: 12,
} as const;

/** The ambience's sound: the shared noise, the noise chains, the grain banks (`ambienceVoices.ts`). */
export const AMBIENCE_VOICE = {
  /** One looping seeded white noise every chain plays at its own offset and rate (s, at the context's rate). */
  noiseSec: 4,
  noiseSeed: 0x616d62,
  /** The grains' seed (their buffers are made at the context's rate: nothing is resampled into images above 12 kHz). */
  seed: 0x677261,
  /** Water: noise → bandpass (centre swept by a slow LFO) → lowpass; a second LFO swells the level (lapping). */
  water: { hz: 520, q: 0.7, sweepHz: 0.07, sweepDepthHz: 220, lowpassHz: 1_600, swellHz: 0.21, swell: 0.3, rate: 1 },
  /**
   * Reeds: noise → highpass → lowpass; gusts — the level moves to a seeded value every `gustSec`, over `gustRampSec`
   * (shorter: each ramp is over before the next one anchors — a cancel never meets a ramp in flight, which in the
   * offline render, scheduled ahead, would drop it: a step).
   */
  reeds: { highpassHz: 1_500, lowpassHz: 5_000, gustSec: 1.4, gustRampSec: 1.1, gustDepth: 0.75, rate: 0.97 },
  /** Rain: noise → highpass → lowpass (a steady hiss under the scene). */
  rain: { highpassHz: 450, lowpassHz: 4_500, rate: 1.03 },
  /** The Sich's murmur under the clatter: noise through a voice-band filter, a slow swell. */
  murmur: { hz: 420, q: 1.6, lowpassHz: 1_200, swellHz: 0.33, swell: 0.4, rate: 0.91, level: 0.55 },
  /** A chain's start / stop: its level glides from / to 0 this long; its nodes stop after the margin. */
  chainFadeMs: 800,
  stopMarginMs: 100,
  /** Grains per second at full gain; birds denser at the dawn chorus (× `chorus` within `chorusMin` of the dawn key). */
  rate: { birds: 0.35, night: 1.4, hubbub: 0.18, fire: 7 },
  chorus: 2,
  chorusMin: 120,
  /** A grain's pitch spread (cents, ±) and pan spread (±). */
  detuneCents: { birds: 200, night: 60, hubbub: 150, fire: 300 },
  pan: { birds: 0.7, night: 0.8, hubbub: 0.35, fire: 0.25 },
  /** A grain's level spread: vel in [1 − spread, 1]. */
  velSpread: 0.45,
  /** Frogs among the night grains (the rest are crickets). */
  frogShare: 0.4,
  /** Variants per grain kind in the bank. */
  variants: 4,
  /**
   * The grains' sound (`dsp/grains.ts`): `[lo, hi]` is a seeded pick in that range (counts: whole numbers in it); `amp`
   * the grain's peak before the clamp to ±1.
   */
  grains: {
    /** A phrase of sine sweeps under sin² windows, each with a quick warble. */
    bird: {
      syllables: [2, 5],
      hz: [2_300, 4_200],
      sweepHz: 1_400,
      syllableMs: [45, 115],
      gapMs: [25, 85],
      warbleHz: 38,
      warbleDepthHz: 120,
      amp: 0.8,
    },
    /** A low buzz (harmonics 1–3 at `partials`) chopped by a pulse train, under a sin² window. */
    frog: { hz: [170, 280], pulseHz: [20, 30], ms: [160, 280], partials: [1, 0.5, 0.3], amp: 0.45 },
    /** Chirps of short tone pulses. */
    cricket: {
      hz: [4_000, 4_900],
      pulses: [3, 4],
      pulseMs: 14,
      pulseGapMs: 12,
      chirps: [2, 3],
      chirpGapMs: 140,
      amp: 0.5,
    },
    /** Inharmonic partials `[× f, level, T60 ms]` struck at once. */
    clink: {
      hz: [1_500, 2_400],
      partials: [
        [1, 1, 120],
        [2.76, 0.5, 70],
        [5.4, 0.25, 40],
      ],
      ms: 220,
      attackMs: 2,
      fadeMs: 10,
      amp: 0.5,
    },
    /** Seeded noise through a one-pole lowpass (`smooth`: its coefficient), a T60 over the grain. */
    crackle: { ms: [6, 26], smooth: [0.35, 0.75], attackSamples: 8, fadeMs: 2, amp: 1.6 },
  },
  /** The seeded gap's draw is capped below 1 (−ln(1 − u) is infinite at 1): the longest gap is −ln(1 − cap) / rate. */
  gapCap: 0.999,
  /**
   * Samples per piece of the bank's work (the noise, a grain): a slice runs pieces while the next one fits its budget
   * (`slicer.ts`). Node (M7-09 review): a maker's cold first piece 0.34 / 0.29 / 0.18 ms at 256 / 128 / 64 samples,
   * the whole bank ≈ 30 ms at any size — hence 64; warm pieces ≤ 0.1 ms, but a JIT tier-up lands on one piece now and
   * then (≤ 1 ms, any size).
   */
  pieceSamples: 64,
  /** A maker's first (cold) piece is estimated at least this (ms): Node's cold piece ≤ 0.18 ms × 4 (CDP throttle) + margin. */
  coldPieceMs: 1,
} as const;
