// en is its own chunk (start-chunk budget): uk is there from the start, en only after `loadLang`, and a language that
// has not loaded reads wholly in uk — never a mix of keys and text. A fresh module per test: the shared setup
// (tests/unit/setup/locales.ts) has already loaded en into the cached one.
import { afterEach, describe, expect, it, vi } from 'vitest';

const freshI18n = async () => {
  vi.resetModules();
  return import('../../../src/i18n/index.ts');
};

describe('lazy locale tables', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uk is loaded at start, en is not until loadLang resolves', async () => {
    const i18n = await freshI18n();
    expect(i18n.langLoaded('uk')).toBe(true);
    expect(i18n.langLoaded('en')).toBe(false);
    const load = i18n.loadLang('en');
    expect(i18n.langLoaded('en')).toBe(false);
    await load;
    expect(i18n.langLoaded('en')).toBe(true);
    expect(i18n.t('en', 'building.field.name')).toBe('Wheat field');
  });

  it('a language that has not loaded reads in uk (and warns in dev builds), never as raw keys', async () => {
    const i18n = await freshI18n();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(i18n.t('en', 'building.field.name')).toBe('Пшеничне поле');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('concurrent loads share one request; a loaded table resolves at once', async () => {
    const i18n = await freshI18n();
    const a = i18n.loadLang('en');
    expect(i18n.loadLang('en')).toBe(a);
    await a;
    await expect(i18n.loadLang('en')).resolves.toBeUndefined();
    await expect(i18n.loadLang('uk')).resolves.toBeUndefined();
  });
});
