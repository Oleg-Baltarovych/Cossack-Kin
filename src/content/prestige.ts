// Resettlement — «Переселення» (SPEC §3.6 «Модель M5»; ADR 018; plan M5-05, Q3, Q4, Q7). Data only: the regalia
// formula's constants, the tribute of the lands of the kin, and `RESETTLE` — what happens to every field of the game
// state when the kin moves on. The action (`resettle`), its preview and the «Залишиться / Почнеться заново» lines all
// read the same table (M5-08, M5-15). Numbers: гіпотеза for M5-10.

const H = 3600; // s per hour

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
  /** Tribute glory piles up for at most this long between claims (SPEC §3.6: 24 h). */
  tributeCapSec: 24 * H,
  /**
   * Glory tribute (Q7): each land of the kin pays this many minutes of steady glory income per hour waited —
   * scale-free, like the rewards of §3.10 (a fixed amount would shrink with each land's `gloryScale`).
   */
  tributeGloryMinPerHour: 5,
} as const;

/**
 * What resettling does to a field (SPEC §3.6 «Таблиця переносу»): `carry` — kept as it is; `reset` — begins anew in
 * the new land; `credit` — paid out first (the return report, the pending tribute), then emptied.
 */
export type ResettleRule = 'carry' | 'reset' | 'credit';

export interface ResettleRow {
  readonly rule: ResettleRule;
  /** The line of «Залишиться / Почнеться заново» (area `prestige`); none for bookkeeping the player never sees. */
  readonly labelKey?: string;
}

const row = (rule: ResettleRule, label?: string): ResettleRow =>
  label === undefined ? { rule } : { rule, labelKey: `resettle.row.${label}` };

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
  version: row('carry'),
  seed: row('carry'),
  rng: row('carry'),
  time: row('carry'),
  'currencies.ducats': row('reset', 'ducats'),
  'currencies.glory': row('carry', 'glory'),
  'currencies.regalia': row('carry', 'regalia'),
  'currencies.pysanky': row('carry', 'pysanky'),
  /** Farm and Sich levels, the lifetime ducats, the land's mechanic: the new land's own, from its `start`. */
  village: row('reset', 'village'),
  /** The squads: the new land's food limit binds new hires only (SPEC §3.6). */
  army: row('carry', 'army'),
  returnReport: row('credit'),
  stats: row('carry'),
  story: row('carry'),
  /** The new land's chain from its first step. */
  'quests.chain': row('reset', 'chain'),
  'quests.chores': row('carry'),
  /** Raid slots as they are (a squad on the road comes back in the new land), the pity, the rumour day. */
  raids: row('carry', 'raids'),
  relics: row('carry', 'relics'),
  culture: row('carry', 'culture'),
  heroes: row('carry', 'heroes'),
  tapWindow: row('carry'),
  settings: row('carry'),
  legacyTree: row('carry', 'legacyTree'),
  /** Grows: resettling appends the land just left (with its levels, for the view mode). */
  completedVillages: row('carry', 'lands'),
  /** The pending tribute glory is paid first; the pool starts again at the move. */
  tribute: row('credit'),
} as const satisfies Readonly<Record<string, ResettleRow>>;

/** A row of `RESETTLE`: a `GameState` field, or `field.part`. */
export type ResettleField = keyof typeof RESETTLE;
