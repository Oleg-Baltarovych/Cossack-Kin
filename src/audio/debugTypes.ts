// The dev/test audio hook's contract (`window.__CK_AUDIO__`, `audio/debug.ts`), DOM-free so that the Node tool
// `tools/audio-render.ts` and the e2e specs type what they read. Never in production (`check:dist`: `__CK_[A-Z]+__`).
import type { Metrics } from './dsp/metrics.ts';
import type { AmbienceScene, Layer } from './ambience.ts';
import type { SfxId } from './config.ts';
import type { Variant } from './song.ts';
import type { SongId } from './songs/index.ts';

export interface RenderRequest {
  readonly song: SongId;
  readonly variant: Variant;
  /** Length of the render (s). */
  readonly sec: number;
  /**
   * SFX to fire in the render (M7-10), each at `at` s with its pan, gain and rate, through the live player (`sfxVoices.ts`: the pool,
   * the detune). Their onsets are not masked: each sound is shaped to pass the click gate whole (in the stem too).
   */
  readonly sfx?: readonly {
    readonly id: SfxId;
    readonly at: number;
    readonly pan?: number;
    readonly gain?: number;
    readonly rate?: number;
  }[];
  /**
   * The ambience (M7-09) of this scene beside the music: every layer `ambienceMix` gives it, or only `layer` (a layer's
   * stem). Its grains are buffer voices: their onsets join the click gate's mask, and the stem leaves them out.
   */
  readonly ambience?: { readonly scene: AmbienceScene; readonly layer?: Layer };
  /** False: no music (an ambience render alone). Default true. */
  readonly music?: boolean;
  /**
   * The sustained-voices stem: no buffer voices (plucks, bubon, the ambience's grains), so nothing is masked — the click gate sees a gain
   * step in the flutes, the drone or a bus ramp even where a pluck would hide it in the full render.
   */
  readonly stem?: boolean;
  /**
   * A theme switch (M7-08): from `atSec` the scene wants this theme instead — the render runs the live director, so the
   * crossfade lands on the bar line it would choose (a variant change after the night hysteresis).
   */
  readonly to?: { readonly song: SongId; readonly variant: Variant; readonly atSec: number };
}

export interface RenderResult {
  readonly sampleRate: number;
  readonly channels: number;
  readonly sec: number;
  /** One loop of the song in the variant (s) and where its second pass starts in the render (s). */
  readonly loopSec: number;
  /** The loop seam — or, with a switch, the crossfade's bar line — where the seam gate looks (s). */
  readonly seamSec: number;
  /** The switch's crossfade (s in the render): its bar line and its end; null without a switch. */
  readonly crossfade: { readonly at: number; readonly end: number } | null;
  readonly metrics: Metrics;
  /** The click gate's value with other onset masks (ms after each buffer-voice onset). */
  readonly maskSweep: readonly { readonly ms: number; readonly click: number }[];
  /** The ambience's most live noise chains and grains over the render (null: no ambience). */
  readonly ambienceLive: { readonly chains: number; readonly grains: number } | null;
  /** Note-cache PCM the render used (B). */
  readonly cacheBytes: number;
  /** Wall time of the offline render (ms). */
  readonly renderMs: number;
  /** The render as a 16-bit WAV, base64. */
  readonly wav: string;
}

export interface LiveAudio {
  readonly state: string;
  /** The theme being loaded or played (the land on screen, M7-07); null before the world is up. */
  readonly song: SongId | null;
  /** Its variant (M7-08: after the night boundary's hysteresis); null before the first theme. */
  readonly variant: Variant | null;
  /** Note-cache PCM made so far over the resident caches (B) and buckets still queued (−1: no song loaded yet). */
  readonly bytes: number;
  readonly pending: number;
  /** The scheduler places the song's notes (the bus sounds and the opening's buffers are made). */
  readonly playing: boolean;
  /** The scene the sound reads (M7-09, `soundScene()`; after any `pin`); null before a world is up. */
  readonly scene: { readonly land: string; readonly minutes: number; readonly weather: string } | null;
  /** The ambience's live noise chains and grains, and its buffers' bytes. */
  readonly ambience: { readonly chains: number; readonly grains: number; readonly bytes: number };
  /** Main-thread ms of the audio timer's ticks (music + ambience) since the start or `resetTicks()`: mean and max. */
  readonly tickMs: { readonly mean: number; readonly max: number; readonly p95: number };
  /** The longest idle slice the ambience's bank took (ms; AC 8: ≤ 4). */
  readonly bankSliceMs: number;
  /** The SFX bank (M7-10): made, its bytes, its longest idle slice (ms); the sounds played, the last ones. */
  readonly sfx: {
    readonly ready: boolean;
    readonly bytes: number;
    readonly sliceMs: number;
    readonly played: readonly SfxId[];
  };
}

export interface AudioDebugHandle {
  /** Renders the real music graph (manager buses, limiter, voices, reverb) in an `OfflineAudioContext`. */
  render(request: RenderRequest): Promise<RenderResult>;
  /** The live context and its note cache. */
  live(): LiveAudio;
  /** Starts a new window of `LiveAudio.tickMs`. */
  resetTicks(): void;
  /** Pins scene fields over the world's (`minutes`: a day → night switch without a reload); null unpins. */
  pin(
    scene: { readonly minutes?: number; readonly weather?: 'clear' | 'rain' | 'fog'; readonly camX?: number } | null,
  ): void;
}
