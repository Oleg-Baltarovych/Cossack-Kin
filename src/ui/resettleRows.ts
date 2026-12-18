// The «Залишиться / Почнеться заново» lines of resettling (SPEC §3.6; plan §0.1 П2, M5-15): the i18n key (area
// `prestige`, lazy) of each `RESETTLE` row, or `INTERNAL` — declared bookkeeping the player never sees (never a row
// that silently drops out of the list). Kept out of content so the
// labels stay out of the start scripts (the core reads `RESETTLE` there; M5-08 review) — only the lazy «Край» tab
// imports this. A new row must say here whether it has a line (`Record` over every field); every `reset` and `credit`
// row has one (test: nothing is lost or paid out unnamed).
import type { ResettleField } from '../content/prestige.ts';
import '../i18n/areas/prestige.ts';

const row = <K extends string>(k: K): `resettle.row.${K}` => `resettle.row.${k}`;

/** A field the summary does not name (the save's version, clocks, counters, settings). */
export const INTERNAL = 'internal';

export const RESETTLE_ROW_KEYS: Readonly<Record<ResettleField, `resettle.row.${string}` | typeof INTERNAL>> = {
  version: INTERNAL,
  seed: INTERNAL,
  rng: INTERNAL,
  time: INTERNAL,
  'currencies.ducats': row('ducats'),
  'currencies.glory': row('glory'),
  'currencies.regalia': row('regalia'),
  'currencies.pysanky': row('pysanky'),
  village: row('village'),
  army: row('army'),
  returnReport: row('returnReport'),
  stats: INTERNAL,
  story: INTERNAL,
  'quests.chain': row('chain'),
  'quests.chores': INTERNAL,
  raids: row('raids'),
  relics: row('relics'),
  culture: row('culture'),
  heroes: row('heroes'),
  tapWindow: INTERNAL,
  settings: INTERNAL,
  legacyTree: row('legacyTree'),
  completedVillages: row('lands'),
  tribute: row('tribute'),
  // v7 (M8-04): kept as they are; the summary names them when their pages exist (M8-08, M8-12).
  'quests.daily': INTERNAL,
  'quests.weekly': INTERNAL,
  daily: INTERNAL,
  ads: INTERNAL,
  'boosts.fairUntil': INTERNAL,
  shop: INTERNAL,
  purchases: INTERNAL,
  // v9 (M6-06): the buff running ends with the move; the ledgers are kept unnamed.
  'boosts.visitor': row('visitorBuff'),
  stork: INTERNAL,
  visitors: INTERNAL,
  news: INTERNAL,
  achievements: INTERNAL,
};
