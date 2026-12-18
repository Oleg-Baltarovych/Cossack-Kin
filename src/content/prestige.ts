// Resettlement — «Переселення» (SPEC §3.6 «Модель M5»; ADR 018; plan M5-05, Q3, Q4, Q7). Data only: the regalia
// formula's constants, the tribute of the lands of the kin, and `RESETTLE` — what happens to every field of the game
// state when the kin moves on. The action (`resettle`), its preview and the «Залишиться / Почнеться заново» lines all
// read the same table (M5-08, M5-15; the lines' keys: `ui/resettleRows.ts`). Numbers: гіпотеза for M5-10.

import { OFFLINE } from './economy.ts';

export const PRESTIGE = {
  /**
   * Regalia on resettling: `floor(regaliaMult × sqrt(lifetimeDucats / (land.scale × regaliaBase)))` (SPEC §3.6, Q4: one
   * base for every land — `scale` already normalizes them). Land 1 earns ≈ 1e13 ducats by its Bloom (Σ farm cost to
   * level 50 ≈ 7.7e12), so the first move gives ≈ 50 regalia, and staying longer still pays (√).
   */
  regaliaMult: 10,
  regaliaBase: 4e11,
  /**
   * The most regalia one move gives (a safety bound, far past any play: land 1 gives ≈ 50). Below 2²⁶, so the core's
   * integer root stays exact; a lifetime past any float (a crafted save) gives this, never more.
   */
  regaliaMax: 1_000_000,
  /** Each land of the kin adds this share to all income (source `lands`, SPEC §3.6: +2 %). */
  tributeIncomeShare: 0.02,
  /** Tribute glory piles up for at most this long between claims (SPEC §3.6: 24 h, the offline ceiling). */
  tributeCapSec: OFFLINE.ceilingSec,
  /**
   * Glory tribute (Q7): each land of the kin pays this many minutes of steady glory income per hour waited —
   * scale-free, like the rewards of §3.10 (a fixed amount would shrink with each land's `gloryScale`).
   */
  tributeGloryMinPerHour: 5,
  /** The «Край» tab's red dot lights once the tribute has piled up this long (SPEC §6.1 «Край у M5»: ≥ 1 h). */
  tributeMarkSec: 3600,
} as const;

/**
 * What resettling does to a field (SPEC §3.6 «Таблиця переносу»): `carry` — kept untouched; `grow` — kept, and the
 * action adds to it (`how`); `reset` — begins anew from the new land's fresh state; `credit` — paid out first (into
 * the `grow` currencies), then emptied. `resettle` walks this table (M5-08), so preview = action.
 */
export type ResettleRule = 'carry' | 'grow' | 'reset' | 'credit';

/** How resettling adds to a `grow` field. */
export type ResettleGrowth =
  /** The credits land here: the return report's glory, the pending tribute glory. */
  | 'credits'
  /** + the regalia of the move (`PRESTIGE` formula). */
  | 'regalia'
  /** + the land just left, with its levels (the view mode, Q8). */
  | 'appendLand'
  /** + the move's own counters (resettles, regalia earned; v6). */
  | 'counters';

/**
 * A row's rule. Its «Залишиться / Почнеться заново» line is the UI's (`ui/resettleRows.ts`, lazy — M5-08 review: the
 * labels stay out of the start scripts, where the core reads this table).
 */
export type ResettleRow =
  { readonly rule: 'carry' | 'reset' | 'credit' } | { readonly rule: 'grow'; readonly how: ResettleGrowth };

/**
 * One row per field of `GameState`; a field whose parts differ is ruled part by part (`currencies.ducats`,
 * `quests.chain`). Key order = the order of the summary lines.
 */
export const RESETTLE = {
  version: { rule: 'carry' },
  seed: { rule: 'carry' },
  rng: { rule: 'carry' },
  time: { rule: 'carry' },
  /** The new land's `start` (+ «Скриня предків»); the credited ducats count only toward the regalia. */
  'currencies.ducats': { rule: 'reset' },
  'currencies.glory': { rule: 'grow', how: 'credits' },
  'currencies.regalia': { rule: 'grow', how: 'regalia' },
  'currencies.pysanky': { rule: 'carry' },
  /** Farm and Sich levels, the lifetime ducats, the land's mechanic: the new land's own, from its `start`. */
  village: { rule: 'reset' },
  /** The squads: the new land's food limit binds new hires only (SPEC §3.6). */
  army: { rule: 'carry' },
  returnReport: { rule: 'credit' },
  stats: { rule: 'grow', how: 'counters' },
  story: { rule: 'carry' },
  /** The new land's chain from its first step. */
  'quests.chain': { rule: 'reset' },
  'quests.chores': { rule: 'carry' },
  /** Raid slots as they are (a squad on the road comes back in the new land), the pity, the rumour day. */
  raids: { rule: 'carry' },
  relics: { rule: 'carry' },
  culture: { rule: 'carry' },
  heroes: { rule: 'carry' },
  tapWindow: { rule: 'carry' },
  settings: { rule: 'carry' },
  legacyTree: { rule: 'carry' },
  completedVillages: { rule: 'grow', how: 'appendLand' },
  /** The pending tribute glory is paid first; the pool starts again at the move (`claimedAt = lastSeen`). */
  tribute: { rule: 'credit' },
  // v7 (M8-04, ADR 022): the daily/weekly goals count land-agnostic `stats`, so they go on as they are; the calendar,
  // the day's ad caps, a fair on the go, the shop and the purchases belong to the player, not to the land.
  'quests.daily': { rule: 'carry' },
  'quests.weekly': { rule: 'carry' },
  daily: { rule: 'carry' },
  ads: { rule: 'carry' },
  'boosts.fairUntil': { rule: 'carry' },
  shop: { rule: 'carry' },
  purchases: { rule: 'carry' },
  // v9 (M6-06, ADR 026): the meta ledgers belong to the player; a traveller's buff stays with the land he passed.
  'boosts.visitor': { rule: 'reset' },
  stork: { rule: 'carry' },
  visitors: { rule: 'carry' },
  news: { rule: 'carry' },
  achievements: { rule: 'carry' },
} as const satisfies Readonly<Record<string, ResettleRow>>;

/** A row of `RESETTLE`: a `GameState` field, or `field.part`. */
export type ResettleField = keyof typeof RESETTLE;

/**
 * When the «Край» tab opens in land 1 (SPEC §6.1 «Край у M5», plan Q10): with the church, so the Bloom's progress is seen
 * well before it; in every other land the tab is always open.
 */
export const KRAY_OPENS = { land: 'khortytsia', id: 'church', level: 1 } as const;
