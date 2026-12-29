// The game's clock on the animation clock (plan M2-21, shared since M6-15): the visitors and the bird follow the game's
// time (its timetables are core's), but the game ticks at 10 Hz, so the scene reads it once and runs on the animation
// clock from there, re-anchoring when the two drift apart by more than `rebaseMs` (a resumed tab, a loaded save). Frozen (`?freeze=<s>`): the game's time at the start plus `s`, always.
import { VISITOR_CLOCK } from '../content/visitors.ts';

export interface GameClockFeed {
  readonly gameMs: () => number;
}

/** The game's time (ms) at animation time `seconds`; a new game (another feed) anchors anew. */
export function createGameClock(
  frozen: boolean,
  rebaseMs: number = VISITOR_CLOCK.rebaseMs,
): (feed: GameClockFeed, seconds: number) => number {
  let anchor: { feed: GameClockFeed; ms: number; seconds: number } | null = null;
  return (feed, seconds) => {
    // A frozen clock anchors at animation time 0.
    if (anchor?.feed !== feed) anchor = { feed, ms: feed.gameMs(), seconds: frozen ? 0 : seconds };
    const t = anchor.ms + (seconds - anchor.seconds) * 1000;
    if (frozen) return t;
    const game = feed.gameMs();
    if (Math.abs(t - game) <= rebaseMs) return t;
    anchor = { feed, ms: game, seconds };
    return game;
  };
}
