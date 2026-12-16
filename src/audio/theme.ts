// Which theme plays and how one hands over to the next (M7-08, SPEC §7.1/§7.2, AC 1). Pure: the land whose world is on
// screen (a land on view too — Q7) and the phase of the day pick a song and its variant (`themeOf`); the night boundary
// has a hysteresis (`nightGate`); a switch is a crossfade of two playbacks that starts on a bar line (`crossfadePlan`).
import { MIX, THEME } from './config.ts';
import type { EnvPoint } from './dsp/envelope.ts';
import type { Variant } from './song.ts';
import { songOf, type SongId } from './songs/index.ts';

export interface Theme {
  readonly song: SongId;
  readonly variant: Variant;
}

/**
 * The theme of a land at a phase: night → the night variant, dusk and day → the day. No land (no world on screen yet,
 * or between two worlds), a land with no theme, or no phase yet: none — the music playing goes on, or waits (a guessed
 * day at a night start would be latched by the hysteresis and crossfade to the night 8 s later).
 */
export function themeOf(land: string | undefined, phase: string | undefined): Theme | undefined {
  const song = songOf(land);
  return song === undefined || phase === undefined ? undefined : { song, variant: phase === 'night' ? 'night' : 'day' };
}

export const sameTheme = (a: Theme, b: Theme): boolean => a.song === b.song && a.variant === b.variant;

/**
 * The night boundary's hysteresis: the variant follows a new phase only once it has held `holdSec` (on the clock
 * `now`, s); a phase that turns back sooner changes nothing and its hold starts over. The first phase holds at once.
 * The director passes the audio clock, read only on its ticks: the hold counts audio time while the music sounds — a
 * suspended clock stands, and a change seen first after a resume starts its hold on that first tick.
 */
export function nightGate(
  first: Variant,
  holdSec: number = THEME.nightHoldSec,
): (raw: Variant, now: number) => Variant {
  let held = first;
  let since: number | null = null;
  return (raw, now) => {
    if (raw === held) since = null;
    else if (since === null) since = now;
    else if (now - since >= holdSec) {
      held = raw;
      since = null;
    }
    return held;
  };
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
