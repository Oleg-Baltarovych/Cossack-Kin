// Spending pysanky (save v7, ADR 022): the one path every pysanky sink takes (the daily reroll, M8-05; the shop's sinks,
// M8-10) — the held count falls and `stats.pysankySpent` rises by the same amount, so held = earned − spent (the save
// gate's rule) always holds. Lazy: only action groups that spend import it.
import type { GameState } from '../state.ts';

/** `state` with `n` pysanky spent, or null when fewer are held. */
export function spendPysanky(state: GameState, n: number): GameState | null {
  if (state.currencies.pysanky < n) return null;
  return {
    ...state,
    currencies: { ...state.currencies, pysanky: state.currencies.pysanky - n },
    stats: { ...state.stats, pysankySpent: state.stats.pysankySpent + n },
  };
}
