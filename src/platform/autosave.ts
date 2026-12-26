// Autosave (SPEC §9.5; plan M1-13): every SAVE_EVERY_MS, and at once after an important step — a new tier (a building
// reached a milestone), a hired Cossack, a claimed return, a raid started or claimed (M3-16), a hero joined (M4-04, SPEC
// §9.2: he may come with time, from a beat — the one important event that is not an action).
// A replaced state (an import or a reset, UI-05) is written at once too. Pausing the page saves (lifecycle.ts `onPause`).
// M8 (M8-08, M8-16): the day-bound claims, an ad's reward, pysanky spent and a Play grant — `writeNow` shares the
// write of one state object, so the purchase protocol's own awaited write (store.ts) is this one: grant → save → finish.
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
  // M8-16: a Play grant (store.ts awaits its own `writeNow` of the same state — one write, shared), pysanky spent (every
  // `spendPysanky` caller's event: `DailyRerolled` above, `SinkBought`, `CosmeticSetBought`), and what an ad bought
  // beside its `AdRewarded`.
  'PurchaseGranted',
  'EntitlementsChanged',
  'SinkBought',
  'CosmeticSetBought',
  'RaidHurried',
  'FairStarted',
  // M6-09: the meta's one-time steps (a caught stork, a tapped visitor, an answered news, an achievement).
  'StorkCaught',
  'VisitorTapped',
  'NewsAnswered',
  'AchievementClaimed',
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
