// The dev/test audio hook's contract (`window.__CK_AUDIO__`, `audio/debug.ts`), DOM-free so that the Node tool
// `tools/audio-render.ts` and the e2e specs type what they read. Never in production (`check:dist`: `__CK_[A-Z]+__`).
import type { Metrics } from './dsp/metrics.ts';
import type { Variant } from './song.ts';
import type { SongId } from './songs/index.ts';

export interface RenderRequest {
  readonly song: SongId;
  readonly variant: Variant;
  /** Length of the render (s). */
  readonly sec: number;
  /** SFX to fire in the render (M7-10) and the ambience scene (M7-09): not yet — a request with them is refused. */
  readonly sfx?: readonly string[];
  readonly ambience?: boolean;
  /**
   * The sustained-voices stem: no buffer voices (plucks, bubon), so nothing is masked — the click gate sees a gain
   * step in the flutes, the drone or a bus ramp even where a pluck would hide it in the full render.
   */
  readonly stem?: boolean;
}

export interface RenderResult {
  readonly sampleRate: number;
  readonly channels: number;
  readonly sec: number;
  /** One loop of the song in the variant (s) and where its second pass starts in the render (s). */
  readonly loopSec: number;
  readonly seamSec: number;
  readonly metrics: Metrics;
  /** The click gate's value with other onset masks (ms after each buffer-voice onset). */
  readonly maskSweep: readonly { readonly ms: number; readonly click: number }[];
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
  /** Note-cache PCM made so far (B) and buckets still queued (−1: the song is not loaded yet). */
  readonly bytes: number;
  readonly pending: number;
  /** The scheduler places the song's notes (the bus sounds and the opening's buffers are made). */
  readonly playing: boolean;
}

export interface AudioDebugHandle {
  /** Renders the real music graph (manager buses, limiter, voices, reverb) in an `OfflineAudioContext`. */
  render(request: RenderRequest): Promise<RenderResult>;
  /** The live context and its note cache. */
  live(): LiveAudio;
}
