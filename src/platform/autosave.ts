// Autosave (SPEC §9.5; plan M1-13): every SAVE_EVERY_MS, and at once after an important step — a new tier (a building
// reached a milestone), a hired Cossack, a claimed return, a raid started or claimed (M3-16), a hero joined (M4-04, SPEC
// §9.2: he may come with time, from a beat — the one important event that is not an action).
// A replaced state (an import or a reset, UI-05) is written at once too. Pausing the page saves (lifecycle.ts `onPause`).
import type { GameEvent } from '../core/events.ts';
import type { GameStore } from '../core/store.ts';
import { DAY_CLAIMS, DAY_SPENDS } from './haptics.ts';
import type { Saver } from './saves.ts';

/** SPEC §9.5: every 10 s. */
export const SAVE_EVERY_MS = 10_000;

const IMPORTANT: ReadonlySet<GameEvent['type']> = new Set([
  'TierReached',
  'CossackHired',
  'ReturnClaimed',
  'RaidStarted',
  'RaidClaimed',
  'HeroJoined',
  'StateReplaced',
  // M5-08: a move to a new land, a legacy rank, the tribute and the nets cannot be redone after a closed tab.
  'Resettled',
  'LegacyBought',
  'TributeClaimed',
  'NetsSet',
  'NetsHauled',
  // M8-08: the day-bound claims (haptics.ts) and a reroll paid in pysanky.
  ...DAY_CLAIMS,
  ...DAY_SPENDS,
]);

/** Starts saving `store` through `saver`; returns the stop function. */
export function startAutosave(store: Pick<GameStore, 'getState' | 'onEvents'>, saver: Saver): () => void {
  const save = (): void => {
    saver.save(store.getState());
  };
  const id = setInterval(save, SAVE_EVERY_MS);
  // One write per commit (a claim and a start of «Ще раз» are one): the batch arrives after the state changed, so
  // getState() is the new state.
  const off = store.onEvents((events) => {
    if (events.some((e) => IMPORTANT.has(e.type))) save();
  });
  return () => {
    clearInterval(id);
    off();
  };
}
