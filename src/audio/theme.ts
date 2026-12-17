// Which theme plays and how one hands over to the next (M7-08, SPEC §7.1/§7.2, AC 1). Pure: the land whose world is on
// screen (a land on view too — Q7) and the time of day pick a song and its variant (`themeOf`, `variantAt`: the night
// edges have a band of minutes as hysteresis); a switch is a crossfade of two playbacks that starts on a bar line
// (`crossfadePlan`).
import { MIX, THEME } from './config.ts';
import type { EnvPoint } from './dsp/envelope.ts';
import type { Variant } from './song.ts';
import { songOf, type SongId } from './songs/index.ts';
import type { SoundSky } from '../render/scene.ts';

export interface Theme {
  readonly song: SongId;
  readonly variant: Variant;
}

/**
 * The theme of a land in a variant. No land (no world on screen yet, or between two worlds), a land with no theme, or
 * no variant yet: none — the music playing goes on, or waits.
 */
export function themeOf(land: string | undefined, variant: Variant | undefined): Theme | undefined {
  const song = songOf(land);
  return song === undefined || variant === undefined ? undefined : { song, variant };
}

export const sameTheme = (a: Theme, b: Theme): boolean => a.song === b.song && a.variant === b.variant;

const DAY_MIN = 1440;

const wrap = (m: number): number => ((m % DAY_MIN) + DAY_MIN) % DAY_MIN;

/** Minutes from `a` forward to `b` around midnight (0…1439). */
export const minutesTo = (a: number, b: number): number => wrap(b - a);

/** The sky is in its night (its night key up to its dawn key). */
export const isNight = (minutes: number, sky: SoundSky): boolean =>
  minutesTo(sky.night, minutes) < minutesTo(sky.night, sky.dawn);

/** Minutes from `m` to the nearer night edge (the night key, the dawn key), around midnight. */
function edgeDistance(m: number, sky: SoundSky): number {
  let best = DAY_MIN;
  for (const e of [sky.night, sky.dawn]) {
    const d = minutesTo(e, m);
    best = Math.min(best, d, DAY_MIN - d);
  }
  return best;
}

/**
 * The music's variant at the time of day `minutes` (the render clock: what the sky shows): night in the sky's night
 * (from its night key to its dawn key), day otherwise (dusk too). The edges have a hysteresis band
 * (`THEME.nightBandMin`): a variant `held` changes only once the time is at least the band past an edge into the other
 * side, so a time wobbling around a key keeps it. Nothing held yet (the first read): the sky's side at once — a night
 * start plays the night.
 */
export function variantAt(
  minutes: number,
  sky: SoundSky,
  held: Variant | undefined,
  bandMin: number = THEME.nightBandMin,
): Variant {
  const raw: Variant = isNight(minutes, sky) ? 'night' : 'day';
  if (held === undefined || raw === held) return raw;
  return edgeDistance(minutes, sky) >= bandMin ? raw : held;
}

export interface Crossfade {
  /** The bar line (audio clock, s): the new playback starts here and both level changes begin. */
  readonly at: number;
  /** Both level changes end; the old playback places nothing from here on. */
  readonly end: number;
  /** The old playback's nodes are released (silent since `end`). */
  readonly release: number;
  /** The old playback's level: from where it is to 0. */
  readonly out: readonly EnvPoint[];
  /** The new playback's level: from the old one's to its own (no step in loudness at the bar line). */
  readonly in: readonly EnvPoint[];
}

/**
 * A crossfade starting on the bar line `nextBar` (audio clock, s; not before `now`): the old playback's level falls
 * from `levels.from` to 0 over `THEME.crossfadeMs` (its held notes and ringing tails fade), the new one's moves from
 * `levels.from` to `levels.to` over the same time. Each is an anchor at the level it already has, then a ramp of at least
 * `MIX.minRampMs` (AC 4).
 */
export function crossfadePlan(
  now: number,
  nextBar: number,
  levels: { readonly from: number; readonly to: number },
): Crossfade {
  if (!(nextBar >= now)) throw new RangeError(`crossfade: bar line ${String(nextBar)} before now ${String(now)}`);
  const end = nextBar + Math.max(THEME.crossfadeMs, MIX.minRampMs) / 1000;
  return {
    at: nextBar,
    end,
    release: end + THEME.releaseMarginMs / 1000,
    out: [
      ['set', levels.from, nextBar],
      ['ramp', 0, end],
    ],
    in: [
      ['set', levels.from, nextBar],
      ['ramp', levels.to, end],
    ],
  };
}
