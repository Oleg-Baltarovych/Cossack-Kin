// The «Залишиться / Почнеться заново» lines (plan §0.1 П2, M5-08 review): a key per `RESETTLE` row in the lazy UI map,
// every key in the lazy `prestige` table only, and nothing lost or paid out without a line.
import { describe, expect, it } from 'vitest';
import { RESETTLE } from '../../../src/content/prestige.ts';
import { INTERNAL, RESETTLE_ROW_KEYS } from '../../../src/ui/resettleRows.ts';
import { AREA_TABLES, MAIN_TABLES } from '../i18n/tables.ts';

describe('RESETTLE_ROW_KEYS', () => {
  it('rules exactly the rows of RESETTLE: each field is a line or declared internal (M5-09 input (b))', () => {
    expect(Object.keys(RESETTLE_ROW_KEYS).sort()).toEqual(Object.keys(RESETTLE).sort());
    for (const [field, key] of Object.entries(RESETTLE_ROW_KEYS))
      expect(key === INTERNAL || key.startsWith('resettle.row.'), field).toBe(true);
    // Two fields never share a line: a merged label would hide one of them.
    const keys = Object.values(RESETTLE_ROW_KEYS).filter((k) => k !== INTERNAL);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('every reset and credit row has a line; every line is in uk and en, in the lazy prestige table only', () => {
    for (const [k, r] of Object.entries(RESETTLE))
      if (r.rule === 'reset' || r.rule === 'credit')
        expect(RESETTLE_ROW_KEYS[k as keyof typeof RESETTLE], `${k} has a line`).not.toBe(INTERNAL);
    const keys = Object.values(RESETTLE_ROW_KEYS).filter((k) => k !== INTERNAL);
    expect(keys.length).toBeGreaterThan(0);
    const table = AREA_TABLES.prestige;
    for (const lang of ['uk', 'en'] as const)
      for (const k of keys) {
        expect(typeof table?.[lang][k], `${lang} ${k}`).toBe('string');
        expect(MAIN_TABLES[lang][k], `${lang} ${k} in the start table`).toBeUndefined();
      }
  });
});
