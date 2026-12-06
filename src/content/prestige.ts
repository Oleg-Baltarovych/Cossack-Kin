// Resettlement — «Переселення» (SPEC §3.6 «Модель M5»; ADR 018; plan M5-05, Q3, Q4, Q7). Data only: the regalia
// formula's constants, the tribute of the lands of the kin, and `RESETTLE` — what happens to every field of the game
// state when the kin moves on. The action (`resettle`), its preview and the «Залишиться / Почнеться заново» lines all
// read the same table (M5-08, M5-15). Numbers: гіпотеза for M5-10.

import { OFFLINE } from './economy.ts';

export const PRESTIGE = {
  /**
   * Regalia on resettling: `floor(regaliaMult × sqrt(lifetimeDucats / (land.scale × regaliaBase)))` (SPEC §3.6, Q4: one
   * base for every land — `scale` already normalizes them). Land 1 earns ≈ 1e13 ducats by its Bloom (Σ farm cost to
   * level 50 ≈ 7.7e12), so the first move gives ≈ 50 regalia, and staying longer still pays (√).
   */
  regaliaMult: 10,
  regaliaBase: 4e11,
  /** Each land of the kin adds this share to all income (source `lands`, SPEC §3.6: +2 %). */
  tributeIncomeShare: 0.02,
  /** Tribute glory piles up for at most this long between claims (SPEC §3.6: 24 h, the offline ceiling). */
  tributeCapSec: OFFLINE.ceilingSec,
  /**
   * Glory tribute (Q7): each land of the kin pays this many minutes of steady glory income per hour waited —
   * scale-free, like the rewards of §3.10 (a fixed amount would shrink with each land's `gloryScale`).
   */
  tributeGloryMinPerHour: 5,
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

/** The line of «Залишиться / Почнеться заново» (area `prestige`); bookkeeping the player never sees has none. */
type Label = { readonly labelKey?: string };

export type ResettleRow =
  | ({ readonly rule: 'carry' | 'reset' } & Label)
  | ({ readonly rule: 'grow'; readonly how: ResettleGrowth } & Label)
  /** A credit is always named: the summary says what is paid out first. */
  | { readonly rule: 'credit'; readonly labelKey: string };

const label = <K extends string>(k: K): `resettle.row.${K}` => `resettle.row.${k}`;

/**
 * The save v6 fields this table already rules (ADR 018, 019) that save v5 does not have yet. M5-06 adds them to
 * `GameState` and empties this list: `tests/unit/content/prestige.test.ts` fails, at compile time and at run time,
 * while the list and the state disagree — so a field can never be added to the state without a row here.
 */
export const RESETTLE_PENDING_V6 = ['legacyTree', 'completedVillages', 'tribute'] as const;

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
  'currencies.ducats': { rule: 'reset', labelKey: label('ducats') },
  'currencies.glory': { rule: 'grow', how: 'credits', labelKey: label('glory') },
  'currencies.regalia': { rule: 'grow', how: 'regalia', labelKey: label('regalia') },
  'currencies.pysanky': { rule: 'carry', labelKey: label('pysanky') },
  /** Farm and Sich levels, the lifetime ducats, the land's mechanic: the new land's own, from its `start`. */
  village: { rule: 'reset', labelKey: label('village') },
  /** The squads: the new land's food limit binds new hires only (SPEC §3.6). */
  army: { rule: 'carry', labelKey: label('army') },
  returnReport: { rule: 'credit', labelKey: label('returnReport') },
  stats: { rule: 'grow', how: 'counters' },
  story: { rule: 'carry' },
  /** The new land's chain from its first step. */
  'quests.chain': { rule: 'reset', labelKey: label('chain') },
  'quests.chores': { rule: 'carry' },
  /** Raid slots as they are (a squad on the road comes back in the new land), the pity, the rumour day. */
  raids: { rule: 'carry', labelKey: label('raids') },
  relics: { rule: 'carry', labelKey: label('relics') },
  culture: { rule: 'carry', labelKey: label('culture') },
  heroes: { rule: 'carry', labelKey: label('heroes') },
  tapWindow: { rule: 'carry' },
  settings: { rule: 'carry' },
  legacyTree: { rule: 'carry', labelKey: label('legacyTree') },
  completedVillages: { rule: 'grow', how: 'appendLand', labelKey: label('lands') },
  /** The pending tribute glory is paid first; the pool starts again at the move (`claimedAt = lastSeen`). */
  tribute: { rule: 'credit', labelKey: label('tribute') },
} as const satisfies Readonly<Record<string, ResettleRow>>;

/** A row of `RESETTLE`: a `GameState` field, or `field.part`. */
export type ResettleField = keyof typeof RESETTLE;
