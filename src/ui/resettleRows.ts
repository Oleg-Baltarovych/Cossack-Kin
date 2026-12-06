// The «Залишиться / Почнеться заново» lines of resettling (SPEC §3.6; plan §0.1 П2, M5-15): the i18n key (area
// `prestige`, lazy) of each `RESETTLE` row, or none for bookkeeping the player never sees. Kept out of content so the
// labels stay out of the start scripts (the core reads `RESETTLE` there; M5-08 review) — only the lazy «Край» tab
// imports this. A new row must say here whether it has a line (`Record` over every field); every `reset` and `credit`
// row has one (test: nothing is lost or paid out unnamed).
import type { ResettleField } from '../content/prestige.ts';
import '../i18n/areas/prestige.ts';

const row = <K extends string>(k: K): `resettle.row.${K}` => `resettle.row.${k}`;

export const RESETTLE_ROW_KEYS: Readonly<Record<ResettleField, string | undefined>> = {
  version: undefined,
  seed: undefined,
  rng: undefined,
  time: undefined,
  'currencies.ducats': row('ducats'),
  'currencies.glory': row('glory'),
  'currencies.regalia': row('regalia'),
  'currencies.pysanky': row('pysanky'),
  village: row('village'),
  army: row('army'),
  returnReport: row('returnReport'),
  stats: undefined,
  story: undefined,
  'quests.chain': row('chain'),
  'quests.chores': undefined,
  raids: row('raids'),
  relics: row('relics'),
  culture: row('culture'),
  heroes: row('heroes'),
  tapWindow: undefined,
  settings: undefined,
  legacyTree: row('legacyTree'),
  completedVillages: row('lands'),
  tribute: row('tribute'),
};
