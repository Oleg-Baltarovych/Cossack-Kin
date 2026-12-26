// The pysanky of play (SPEC §3.5, §3.9; plan M6 Q1, Q11): what a raid's loot, the stork and the news bring, with the
// holiday's (Koliada ×2) and the winter share of «Колядки» (M6-10). Purchases, «Дарунок», the calendar, the
// achievements and the daily/weekly quests pay through `earnPysanky` as written (review M6-04 a). Lazy: only the raid
// and meta action groups import it, so the season stays out of the start chunk (`season.ts`).
import { KOLIADKY } from '../../content/season.ts';
import { holidayMultAt, steadyModifiers } from '../modifiers.ts';
import { hash32, hashUnit } from '../rng.ts';
import type { GameState } from '../state.ts';
import { seasonAt } from './season.ts';

/**
 * The pysanky `n` (as rolled) bring at `at` — the action's time `lastSeen`, or the start of the ad it was offered with.
 *
 * The share of 1–5 pysanky is a fraction, so it is rounded by a draw: up with the chance of its fractional part. The
 * draw is a pure function of (seed, pysanky earned so far): a preview equals its grant, a reload re-rolls nothing, no
 * save field is needed, and each gain brings `share × n` on average whatever comes between the gains. A carry read off
 * `pysankyEarned` instead (⌊(E+n)·p⌋ − ⌊E·p⌋) would not: the counter also holds the bonus itself, so gains in a row
 * would pay p / (1 − p) — a node that shows +50 % would pay +100 %.
 */
export function playPysanky(state: GameState, n: number, at = state.time.lastSeen): number {
  const whole = Math.floor(n * holidayMultAt(state, at, 'pysankyMult'));
  if (seasonAt(at, state.settings.tzOffsetMin) !== KOLIADKY.season) return whole;
  const share = steadyModifiers(state).pysankyMult - 1;
  const draw = hashUnit(hash32(state.seed, KOLIADKY.salt), state.stats.pysankyEarned);
  return whole + Math.floor(whole * share + draw);
}
