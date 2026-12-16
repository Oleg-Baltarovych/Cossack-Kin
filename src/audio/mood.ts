// The music's mood by day and by night (SPEC §7.1 Q11, plan M7-06): the night plays the same song quieter and wetter
// (its `NightVariant`; the tempo and the muted parts are the scheduler's). `moodControl` drives one playback's level
// and reverb send: preset on new nodes, then only ramps (AC 4). The send stays dry until the reverb's IR is made
// (`reverbReady`), then fades in. A playback has one variant (M7-08): day ↔ night is a crossfade to a new playback
// (`director.ts`), whose level goes from the old one's to its own (`fade`).
import { MUSIC } from './config.ts';
import { applyEnvelope, type EnvPoint } from './dsp/envelope.ts';
import { createGlider } from './glide.ts';
import type { ParamLike } from './manager.ts';
import type { Song, Variant } from './song.ts';

export interface Mood {
  /** Music level against the day (linear). */
  readonly gain: number;
  /** Reverb send (0…1). */
  readonly reverb: number;
}

/** The day: full level, the day send. */
export const DAY_MOOD: Mood = { gain: 1, reverb: MUSIC.reverb.day };

export const moodOf = (song: Pick<Song, 'night'>, variant: Variant): Mood =>
  variant === 'night' ? { gain: song.night.gain, reverb: song.night.reverb } : DAY_MOOD;

export interface MoodControl {
  /** The reverb's IR is in its convolver: fade the send in. */
  readonly reverbReady: () => void;
  /** The level over a crossfade (M7-08): `crossfadePlan` points, anchored at the level the playback holds then. */
  readonly fade: (points: readonly EnvPoint[]) => void;
}

/**
 * `level` and `send` are params of new nodes (nothing sounds through them yet): `level` starts at `start` (default the
 * mood's gain; a crossfade's new playback starts at the old one's), `send` dry until the IR is ready.
 */
export function moodControl(
  now: () => number,
  level: ParamLike,
  send: ParamLike,
  mood: Mood,
  start: number = mood.gain,
): MoodControl {
  const g = createGlider(now);
  let wet = false;
  g.preset(level, start);
  g.preset(send, 0);
  return {
    reverbReady: () => {
      if (wet) return;
      wet = true;
      g.glide(send, mood.reverb, MUSIC.reverb.fadeInMs);
    },
    fade: (points) => {
      applyEnvelope(level, points);
    },
  };
}
