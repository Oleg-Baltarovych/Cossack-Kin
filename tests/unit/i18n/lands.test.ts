// A land's strings (ADR 019, M5-15): `loadLandStrings(id)` brings every key of the land's own table (`land.<id>`) for
// every land that has one, and resolves at once for a land whose strings are in the start tables (Хортиця).
import { describe, expect, it, vi } from 'vitest';
import { LANDS } from '../../../src/content/lands.ts';
import { AREA_TABLES } from './tables.ts';

vi.spyOn(console, 'warn').mockImplementation(() => undefined);

const LAND_AREAS = Object.keys(AREA_TABLES).filter((a) => a.startsWith('land.'));

describe('loadLandStrings (M5-15)', () => {
  it('every land table belongs to a land', () => {
    const ids = LANDS.map((l) => `land.${l.id}`);
    expect(LAND_AREAS.length).toBeGreaterThan(0);
    expect(LAND_AREAS.filter((a) => !ids.includes(a))).toEqual([]);
  });

  it.each(LANDS.map((l) => l.id))('%s: its table (if any) is readable in uk and en once loaded', async (id) => {
    vi.resetModules();
    const { t } = await import('../../../src/i18n/index.ts');
    const { loadLandStrings } = await import('../../../src/i18n/lands.ts');
    const table = AREA_TABLES[`land.${id}`];
    const keys = Object.keys(table?.uk ?? {});
    expect(keys.filter((k) => t('uk', k) !== k)).toEqual([]);
    await loadLandStrings(id);
    expect(keys.filter((k) => t('uk', k) === k)).toEqual([]);
    expect(keys.filter((k) => t('en', k) === k)).toEqual([]);
  });

  it('a land table on its way re-renders the text: the strings version moves when it arrives', async () => {
    vi.resetModules();
    const { onLangLoaded, stringsShown } = await import('../../../src/i18n/index.ts');
    const { loadLandStrings } = await import('../../../src/i18n/lands.ts');
    const heard = vi.fn();
    onLangLoaded(heard);
    const before = stringsShown();
    await loadLandStrings('velykyi-luh');
    expect(stringsShown()).toBe(before + 1);
    expect(heard).toHaveBeenCalledOnce();
    await loadLandStrings('velykyi-luh');
    expect(heard).toHaveBeenCalledOnce();
  });
});
