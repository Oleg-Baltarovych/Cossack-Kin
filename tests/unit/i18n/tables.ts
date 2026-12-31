// Every string table of the game (M5-02): the start tables (`uk`, `en`) and each lazy area's own (`addStrings` in its
// chunk: «Налаштування», the raids, «Культура», «Про гру»; a land's, ADR 019). Content tests read a key wherever it lives.
import enAds from '../../../src/i18n/locales/ads.en.json';
import ukAds from '../../../src/i18n/locales/ads.uk.json';
import enDaily from '../../../src/i18n/locales/daily.en.json';
import ukDaily from '../../../src/i18n/locales/daily.uk.json';
import enAbout from '../../../src/i18n/locales/about.en.json';
import ukAbout from '../../../src/i18n/locales/about.uk.json';
import enCulture from '../../../src/i18n/locales/culture.en.json';
import ukCulture from '../../../src/i18n/locales/culture.uk.json';
import enGuests from '../../../src/i18n/locales/guests.en.json';
import ukGuests from '../../../src/i18n/locales/guests.uk.json';
import enHints from '../../../src/i18n/locales/hints.en.json';
import ukHints from '../../../src/i18n/locales/hints.uk.json';
import enLuh from '../../../src/i18n/locales/land.velykyi-luh.en.json';
import ukLuh from '../../../src/i18n/locales/land.velykyi-luh.uk.json';
import enMeta from '../../../src/i18n/locales/meta.en.json';
import ukMeta from '../../../src/i18n/locales/meta.uk.json';
import enNews from '../../../src/i18n/locales/news.en.json';
import ukNews from '../../../src/i18n/locales/news.uk.json';
import enNotify from '../../../src/i18n/locales/notify.en.json';
import ukNotify from '../../../src/i18n/locales/notify.uk.json';
import enPrestige from '../../../src/i18n/locales/prestige.en.json';
import ukPrestige from '../../../src/i18n/locales/prestige.uk.json';
import enTable from '../../../src/i18n/locales/en.json';
import enRaids from '../../../src/i18n/locales/raids.en.json';
import ukRaids from '../../../src/i18n/locales/raids.uk.json';
import enSaveRefused from '../../../src/i18n/locales/saveRefused.en.json';
import ukSaveRefused from '../../../src/i18n/locales/saveRefused.uk.json';
import enShop from '../../../src/i18n/locales/shop.en.json';
import ukShop from '../../../src/i18n/locales/shop.uk.json';
import enSettings from '../../../src/i18n/locales/settings.en.json';
import ukSettings from '../../../src/i18n/locales/settings.uk.json';
import ukTable from '../../../src/i18n/locales/uk.json';

type Table = Readonly<Record<string, unknown>>;

export const MAIN_TABLES: Readonly<Record<'uk' | 'en', Table>> = { uk: ukTable, en: enTable };

/** Each lazy area's own table, uk and en, by the area's name (`src/i18n/areas/<area>.ts` registers it). */
export const AREA_TABLES: Readonly<Record<string, Readonly<Record<'uk' | 'en', Table>>>> = {
  settings: { uk: ukSettings, en: enSettings },
  raids: { uk: ukRaids, en: enRaids },
  culture: { uk: ukCulture, en: enCulture },
  about: { uk: ukAbout, en: enAbout },
  // M5-04 (ADR 019): land 2's own strings.
  'land.velykyi-luh': { uk: ukLuh, en: enLuh },
  // M5-05 (ADR 018): the legacy tree and the resettle summary rows (the lazy «Край» tab).
  prestige: { uk: ukPrestige, en: enPrestige },
  // M8-03: daily/weekly quest titles (the lazy «Календар» and quest sections) and the lazy «Крамниця».
  ads: { uk: ukAds, en: enAds },
  daily: { uk: ukDaily, en: enDaily },
  shop: { uk: ukShop, en: enShop },
  // M8-04b (ADR 024): the refused-save boot screen (the lazy `save-refused` chunk).
  saveRefused: { uk: ukSaveRefused, en: enSaveRefused },
  // M6-15: the bird, the visitors and the deal of the day.
  guests: { uk: ukGuests, en: enGuests },
  // M6-04: achievements, holiday banners (the lazy meta views).
  meta: { uk: ukMeta, en: enMeta },
  // M6-05: «Вісті дня» (the lazy news card, M6-15).
  news: { uk: ukNews, en: enNews },
  // M6-12: the notifications' question (in the raid chest's chunk) and the Android channel's name (native).
  notify: { uk: ukNotify, en: enNotify },
  // M9-06: the onboarding arrow's words.
  hints: { uk: ukHints, en: enHints },
};

/** One language's every string: the start table and all area tables. */
export function allStrings(lang: 'uk' | 'en'): Table {
  const all: Record<string, unknown> = { ...MAIN_TABLES[lang] };
  for (const area of Object.values(AREA_TABLES)) Object.assign(all, area[lang]);
  return all;
}
