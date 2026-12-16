// The music's mood by day and by night (SPEC §7.1 Q11, plan M7-06): the night plays the same song quieter and wetter
// (its `NightVariant`; the tempo and the muted parts are the scheduler's). `moodControl` drives the music's level and
// its reverb send: preset on new nodes, then only glides (AC 4). The send stays dry until the reverb's IR is made
// (`reverbReady`), then fades in to the mood of that moment. A variant change glides over `MUSIC.moodGlideMs` from the
// moment it is seen; the crossfade on a bar line with the night boundary's hysteresis is M7-08's.
import { MUSIC } from './config.ts';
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
  /** The mood now (once per scheduler tick): glide to it if it changed. */
  readonly follow: (mood: Mood) => void;
}

/** `level` and `send` are params of new nodes (nothing sounds through them yet). */
export function moodControl(now: () => number, level: ParamLike, send: ParamLike, first: Mood): MoodControl {
  const g = createGlider(now);
  let mood = first;
  let wet = false;
  g.preset(level, first.gain);
  g.preset(send, 0);
  return {
    reverbReady: () => {
      if (wet) return;
      wet = true;
      g.glide(send, mood.reverb, MUSIC.reverb.fadeInMs);
    },
    follow: (next) => {
      if (next.gain === mood.gain && next.reverb === mood.reverb) return;
      mood = next;
      g.glide(level, next.gain, MUSIC.moodGlideMs);
      if (wet) g.glide(send, next.reverb, MUSIC.moodGlideMs);
    },
  };
}
