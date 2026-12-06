// The «Залишиться / Почнеться заново» lines (plan §0.1 П2, M5-08 review): a key per `RESETTLE` row in the lazy UI map,
// every key in the lazy `prestige` table only, and nothing lost or paid out without a line.
import { describe, expect, it } from 'vitest';
import { RESETTLE } from '../../../src/content/prestige.ts';
import { RESETTLE_ROW_KEYS } from '../../../src/ui/resettleRows.ts';
import { AREA_TABLES, MAIN_TABLES } from '../i18n/tables.ts';

describe('RESETTLE_ROW_KEYS', () => {
  it('rules exactly the rows of RESETTLE', () => {
    expect(Object.keys(RESETTLE_ROW_KEYS).sort()).toEqual(Object.keys(RESETTLE).sort());
  });

  it('every reset and credit row has a line; every line is in uk and en, in the lazy prestige table only', () => {
    for (const [k, r] of Object.entries(RESETTLE))
      if (r.rule === 'reset' || r.rule === 'credit')
        expect(RESETTLE_ROW_KEYS[k as keyof typeof RESETTLE], `${k} has a line`).toBeDefined();
    const keys = Object.values(RESETTLE_ROW_KEYS).filter((k) => k !== undefined);
    expect(keys.length).toBeGreaterThan(0);
    const table = AREA_TABLES.prestige;
    for (const lang of ['uk', 'en'] as const)
      for (const k of keys) {
        expect(typeof table?.[lang][k], `${lang} ${k}`).toBe('string');
        expect(MAIN_TABLES[lang][k], `${lang} ${k} in the start table`).toBeUndefined();
      }
  });
});
