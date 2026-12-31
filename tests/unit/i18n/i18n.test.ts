import { afterEach, describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import {
  addStrings,
  formatBig,
  formatDuration,
  formatPrice,
  formatShortDuration,
  NBSP,
  PRICE_MAX_CHARS,
  romanTier,
  t,
} from '../../../src/i18n/index.ts';
import enTable from '../../../src/i18n/locales/en.json';
import ukTable from '../../../src/i18n/locales/uk.json';
// The lazy areas' tables, registered as their chunks do (M5-02), so `t` reads every key below.
import '../../../src/i18n/areas/about.ts';
import '../../../src/i18n/areas/culture.ts';
import '../../../src/i18n/areas/raids.ts';
import '../../../src/i18n/areas/land.velykyi-luh.ts';
import enSettings from '../../../src/i18n/locales/settings.en.json';
import ukSettings from '../../../src/i18n/locales/settings.uk.json';
import { AREA_TABLES, allStrings } from './tables.ts';

addStrings({ uk: ukSettings, en: enSettings });
import { SICH_BUILDINGS } from '../../../src/content/sich.ts';
import { KHORTYTSIA } from '../../../src/content/villages/khortytsia.ts';
import { LANGS, type Lang } from '../../../src/core/state.ts';

const TABLES = { uk: ukTable, en: enTable } as const;
/** Each lazy area's own table (UI-12 «Налаштування», M5-02 the raids, «Культура», «Про гру»), uk and en. */
const PAGE_TABLES = AREA_TABLES;
/** The expected text with a no-break space between each number and the word after it (a count and its unit). */
const nb = (s: string): string => s.replace(/(\d) /gu, `$1${NBSP}`);

const big = (s: string): Big => Big.fromString(s) ?? Big.ZERO;

describe('t(): keys, params, plurals (M1-16, SPEC §11)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('looks up a key per language', () => {
    expect(t('uk', 'building.field.name')).toBe('Пшеничне поле');
    expect(t('en', 'building.field.name')).toBe('Wheat field');
  });

  it('Ukrainian plurals follow CLDR one/few/many: 1 година, 2 години, 5 годин, 11 годин, 21 година', () => {
    expect([1, 2, 5, 11, 21, 22, 25, 111].map((n) => t('uk', 'time.hours', { count: n }))).toEqual([
      nb('1 година'),
      nb('2 години'),
      nb('5 годин'),
      nb('11 годин'),
      nb('21 година'),
      nb('22 години'),
      nb('25 годин'),
      nb('111 годин'),
    ]);
    expect([1, 2, 5].map((n) => t('en', 'time.hours', { count: n }))).toEqual([
      nb('1 hour'),
      nb('2 hours'),
      nb('5 hours'),
    ]);
  });

  it('a missing key returns the key itself and warns (dev builds)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(t('uk', 'no.such.key')).toBe('no.such.key');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('fills {params} and leaves unknown placeholders visible', () => {
    expect(t('en', 'time.hours', { count: 3 })).toBe(nb('3 hours'));
    expect(t('uk', 'return.away', { time: '2 години' })).toBe('Час відсутності: 2 години');
  });
});

describe('formatBig (M1-16, SPEC §11)', () => {
  it('small numbers as they are (up to 3 significant digits after the point while < 10)', () => {
    expect(formatBig(Big.from(0), 'uk', 'words')).toBe('0');
    expect(formatBig(Big.from(9.5), 'en', 'short')).toBe('9.5');
    expect(formatBig(Big.from(9.5), 'uk', 'words')).toBe('9,5');
    expect(formatBig(Big.from(999), 'uk', 'words')).toBe('999');
    expect(formatBig(Big.from(999.4), 'en', 'short')).toBe('999');
  });

  it('thousands and up: words in uk (тис., млн, …), K/M/B in short and in en', () => {
    expect(formatBig(Big.from(1500), 'uk', 'words')).toBe('1,5 тис.');
    expect(formatBig(Big.from(1500), 'en', 'words')).toBe('1.5K');
    expect(formatBig(Big.from(1500), 'uk', 'short')).toBe('1,5K');
    expect(formatBig(Big.from(15_200), 'en', 'short')).toBe('15.2K');
    expect(formatBig(Big.from(152_000), 'en', 'short')).toBe('152K');
    expect(formatBig(Big.from(2.5e6), 'uk', 'words')).toBe('2,5 млн');
    expect(formatBig(big('1e15'), 'uk', 'words')).toBe('1 квдрлн');
    expect(formatBig(big('1e15'), 'en', 'short')).toBe('1Qa');
  });

  it('rounds into the next tier instead of printing 1000K', () => {
    expect(formatBig(Big.from(999_999), 'en', 'short')).toBe('1M');
    expect(formatBig(Big.from(999_999), 'uk', 'words')).toBe('1 млн');
    expect(formatBig(Big.from(999.7), 'en', 'short')).toBe('1K');
    expect(formatBig(Big.from(999.7), 'uk', 'words')).toBe('1 тис.');
  });

  it('past the named tiers: scientific, for any size Big can hold', () => {
    expect(formatBig(big('1e308'), 'en', 'short')).toBe('1e308');
    expect(formatBig(big('2.5e308'), 'uk', 'words')).toBe('2,5e308');
    expect(formatBig(big('1e1000'), 'en', 'words')).toBe('1e1000');
    expect(formatBig(big('4.567e1000'), 'en', 'short')).toBe('4.57e1000');
  });
});

describe('keys built at run time exist in both languages (M1-17 review)', () => {
  const dynamic = [
    ...(['ducats', 'glory', 'max', 'kharch'] as const).map((r) => `ui.block.${r}`),
    ...KHORTYTSIA.mechanic.levels.map((l) => l.nameKey),
    ...LANGS.map((l) => `lang.${l}`),
    ...['farm', 'sich', 'more'].map((tab) => `ui.tab.${tab}`),
    'ui.unlock.farmAll',
    'ui.unlock.land',
    'ui.price.none',
    ...KHORTYTSIA.buildings.flatMap((b) => [b.nameKey, b.descKey]),
    ...SICH_BUILDINGS.flatMap((b) => [b.nameKey, b.descKey]),
    KHORTYTSIA.sichSpecial.nameKey,
    KHORTYTSIA.sichSpecial.descKey,
  ];

  it('every dynamic key is present in uk and en', () => {
    for (const [lang, table] of Object.entries(TABLES)) {
      expect(
        dynamic.filter((k) => !(k in table)),
        lang,
      ).toEqual([]);
    }
  });

  it('uk and en have the same key set', () => {
    expect(Object.keys(enTable).sort()).toEqual(Object.keys(ukTable).sort());
  });

  /** A key's {placeholders}, plural forms together (a plural key is an object of forms). */
  const placeholders = (v: unknown): string => {
    const texts = typeof v === 'string' ? [v] : Object.values(v as Record<string, string>);
    return [...new Set(texts.flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort().join(',');
  };

  it('a page table: uk and en have the same keys and {placeholders}; none shadows a main key or another page', () => {
    const seen = new Map<string, string>();
    for (const [page, { uk, en }] of Object.entries(PAGE_TABLES)) {
      expect(Object.keys(en).sort(), page).toEqual(Object.keys(uk).sort());
      const ukT = uk as Record<string, unknown>;
      const enT = en as Record<string, unknown>;
      expect(
        Object.keys(ukT).filter((k) => placeholders(ukT[k]) !== placeholders(enT[k])),
        page,
      ).toEqual([]);
      expect(
        Object.keys(ukT).filter((k) => k in ukTable || k in enTable),
        page,
      ).toEqual([]);
      for (const k of Object.keys(ukT)) {
        expect(seen.get(k), `${k} in ${page}`).toBeUndefined();
        seen.set(k, page);
      }
    }
  });

  it('every key has the same {placeholders} in uk and en (plural forms together)', () => {
    const uk = ukTable as Record<string, unknown>;
    const en = enTable as Record<string, unknown>;
    const differ = Object.keys(uk).filter((k) => k in en && placeholders(uk[k]) !== placeholders(en[k]));
    expect(differ).toEqual([]);
  });
});

describe('English typography and words (M9-07)', () => {
  const lines = Object.entries(allStrings('en')).flatMap(([key, v]) =>
    (typeof v === 'string' ? [v] : Object.values(v as Record<string, string>)).map((text) => `${key}: ${text}`),
  );

  it('curly quotes and apostrophes, never «» or straight ones; no Ukrainian letters but the language’s own name', () => {
    expect(lines.length).toBeGreaterThan(900);
    expect(lines.filter((l) => /[«»„'"]/u.test(l))).toEqual([]);
    expect(lines.filter((l) => /\p{Script=Cyrillic}/u.test(l))).toEqual(['lang.uk: Українська']);
  });

  it('one word per thing: a reward is claimed, the army is the Host, a duma’s plural is dumas', () => {
    expect(lines.filter((l) => /: .*(\bcollect\b|\bKish\b|\bdumy\b|\bprovisions?\b|starter set)/iu.test(l))).toEqual(
      [],
    );
  });
});

describe('formatDuration (M1-18)', () => {
  it('minutes under an hour, with plurals', () => {
    expect(formatDuration('uk', 60)).toBe(nb('1 хвилина'));
    expect(formatDuration('uk', 120)).toBe(nb('2 хвилини'));
    expect(formatDuration('uk', 5 * 60 + 59)).toBe(nb('5 хвилин'));
    expect(formatDuration('en', 60)).toBe(nb('1 minute'));
  });

  it('hours and minutes; whole hours alone', () => {
    expect(formatDuration('uk', 3 * 3600 + 21 * 60)).toBe(nb('3 години 21 хвилина'));
    expect(formatDuration('uk', 8 * 3600)).toBe(nb('8 годин'));
    expect(formatDuration('en', 2 * 3600 + 60)).toBe(nb('2 hours 1 minute'));
  });

  it('days and hours past a day (minutes dropped)', () => {
    expect(formatDuration('uk', 86400 * 2 + 3600 * 5 + 59 * 60)).toBe(nb('2 дні 5 годин'));
    expect(formatDuration('uk', 86400 * 11)).toBe(nb('11 днів'));
    expect(formatDuration('en', 86400)).toBe(nb('1 day'));
  });

  it('under a minute and nonsense input read as 0 minutes', () => {
    expect(formatDuration('uk', 0)).toBe(nb('0 хвилин'));
    expect(formatDuration('uk', 59)).toBe(nb('0 хвилин'));
    expect(formatDuration('en', Number.NaN)).toBe(nb('0 minutes'));
  });
});

describe('formatShortDuration (UI-10: «Бракує N · ≈ 3 хв»)', () => {
  it('abbreviated units, no plurals; each number glued to its unit, two units at most', () => {
    expect(formatShortDuration('uk', 180)).toBe(nb('3 хв'));
    expect(formatShortDuration('uk', 3600 + 20 * 60)).toBe(`${nb('1 год')} ${nb('20 хв')}`);
    expect(formatShortDuration('uk', 8 * 3600)).toBe(nb('8 год'));
    expect(formatShortDuration('en', 2 * 3600 + 60)).toBe(`${nb('2 h')} ${nb('1 min')}`);
    expect(formatShortDuration('en', 59 * 60)).toBe(nb('59 min'));
  });

  it('past a day: days and hours, as formatDuration', () => {
    expect(formatShortDuration('uk', 86400 + 3 * 3600 + 120)).toBe(`${nb('1 дн')} ${nb('3 год')}`);
  });
});

describe('tier banner (M2-12)', () => {
  it('tiers are Roman numerals I–VI; the banner text takes the name and the numeral as params in both languages', () => {
    expect([1, 2, 3, 4, 5, 6].map(romanTier)).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI']);
    expect(t('uk', 'ui.tier.reached', { name: 'Пасіка', tier: romanTier(2) })).toBe(`Пасіка —${NBSP}тір${NBSP}II`);
    expect(t('en', 'ui.tier.reached', { name: 'Apiary', tier: romanTier(5) })).toBe(`Apiary —${NBSP}tier${NBSP}V`);
    // UI-13 art review: the banner breaks in the name, never before «тір» or its numeral (no lone «III»).
  });
});

describe('formatPrice: button prices (M2-14 review)', () => {
  it('reads like the HUD: uk words without the space, en and the short format K/M/B', () => {
    expect(formatPrice(Big.from(950), 'uk', 'words')).toBe('950');
    expect(formatPrice(Big.from(10_500), 'uk', 'words')).toBe('10,5тис.');
    expect(formatPrice(Big.from(2.5e9), 'uk', 'words')).toBe('2,5млрд');
    expect(formatPrice(Big.from(1.23e12), 'uk', 'words')).toBe('1,23трлн');
    expect(formatPrice(Big.from(10_500), 'uk', 'short')).toBe('10,5K');
    expect(formatPrice(Big.from(10_500), 'en', 'words')).toBe('10.5K');
  });

  it('never takes more than PRICE_MAX_CHARS, however large the price', () => {
    for (const s of ['1.23e15', '4.56e21', '7.89e33', '1.23e308', '9.87e1234', '5e99999'])
      for (const lang of LANGS)
        for (const format of ['words', 'short'] as const) {
          const out = formatPrice(big(s), lang, format);
          expect(out.length, `${s} ${lang} ${format} → ${out}`).toBeLessThanOrEqual(PRICE_MAX_CHARS);
        }
    // Past трлн the uk words are too long for a button: the letters stand in.
    expect(formatPrice(big('1.23e15'), 'uk', 'words')).toBe('1,23Qa');
  });
});

describe('a count and the word it counts never part (NBSP, plan M4 «Відкладено» #2)', () => {
  const _ = NBSP;
  // One count per CLDR form: uk one/few/many/other (1.5 → other), en one/other.
  const COUNTS: Readonly<Record<Lang, readonly number[]>> = { uk: [1, 2, 5, 1.5, 21, 59], en: [1, 2, 59] };
  const UNITS = ['time.seconds', 'time.minutes', 'time.hours', 'time.days'] as const;

  it.each(LANGS)('%s: every duration unit in every plural form reads «N<NBSP>unit»', (lang) => {
    for (const key of UNITS)
      for (const count of COUNTS[lang]) {
        const text = t(lang, key, { count });
        const [num, unit, ...rest] = text.split(_);
        expect([num, rest], `${key} ${String(count)}: ${text}`).toEqual([String(count), []]);
        expect(unit, `${key} ${String(count)}`).toMatch(/^[\p{L}]+$/u);
      }
  });

  it('every plural form in both tables: its {count} is glued to the next word', () => {
    const loose: string[] = [];
    for (const lang of LANGS)
      for (const [key, entry] of Object.entries(allStrings(lang)))
        if (typeof entry === 'object')
          for (const count of COUNTS[lang]) {
            const text = t(lang, key, { count, price: 'X', regions: 'R', back: 'B', min: 1, chance: 'C', value: 'V' });
            if (text.includes(`${String(count)} `)) loose.push(`${lang} ${key} ${String(count)}: ${text}`);
          }
    expect(loose).toEqual([]);
  });

  it('two units keep a breakable space between them; only number–unit is glued', () => {
    expect(formatDuration('uk', 3 * 3600 + 21 * 60)).toBe(`3${_}години 21${_}хвилина`);
    expect(formatDuration('en', 86400 * 2 + 3600)).toBe(`2${_}days 1${_}hour`);
  });

  it('a count outside a plural form stays breakable («Вивчено 0 з 1», «Рів. 10»)', () => {
    expect(t('uk', 'ui.culture.learned', { count: 0, total: 1 })).toBe('Вивчено 0 з 1');
    expect(t('uk', 'ui.row.level', { level: 10 })).toBe('Рів. 10');
  });
});
