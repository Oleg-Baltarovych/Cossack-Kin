// Strings by area (M5-02, the start budget): a lazy area's table (`src/i18n/locales/<area>.{uk,en}.json`) is registered
// by `src/i18n/areas/<area>.ts` at import, and every source file that names one of its keys imports that module
// itself — never through another module — so a lazy area never renders a raw key, whoever loads it first. The start
// table has none of an area's keys (they are out of the start scripts). On screen: tests/unit/ui/lazy-strings.test.tsx.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AREA_TABLES } from './tables.ts';

vi.spyOn(console, 'warn').mockImplementation(() => undefined);

/** The areas with a module of their own (the settings page registers its table itself, UI-12). */
const AREAS = {
  raids: () => import('../../../src/i18n/areas/raids.ts'),
  culture: () => import('../../../src/i18n/areas/culture.ts'),
  about: () => import('../../../src/i18n/areas/about.ts'),
  'land.velykyi-luh': () => import('../../../src/i18n/areas/land.velykyi-luh.ts'),
  prestige: () => import('../../../src/i18n/areas/prestige.ts'),
  ads: () => import('../../../src/i18n/areas/ads.ts'),
  daily: () => import('../../../src/i18n/areas/daily.ts'),
  shop: () => import('../../../src/i18n/areas/shop.ts'),
  saveRefused: () => import('../../../src/i18n/areas/saveRefused.ts'),
  guests: () => import('../../../src/i18n/areas/guests.ts'),
  meta: () => import('../../../src/i18n/areas/meta.ts'),
  news: () => import('../../../src/i18n/areas/news.ts'),
  notify: () => import('../../../src/i18n/areas/notify.ts'),
  hints: () => import('../../../src/i18n/areas/hints.ts'),
} as const;
type Area = keyof typeof AREAS;
const AREA_IDS = Object.keys(AREAS) as Area[];
const keysOf = (area: Area): string[] => Object.keys(AREA_TABLES[area]?.uk ?? {});

describe('an area module registers its table (M5-02)', () => {
  it.each(AREA_IDS)(
    '%s: none of its keys at start, all of them (uk and en) once the module is imported',
    async (area) => {
      vi.resetModules();
      const { t } = await import('../../../src/i18n/index.ts');
      const keys = keysOf(area);
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.filter((k) => t('uk', k) !== k)).toEqual([]);
      await AREAS[area]();
      expect(keys.filter((k) => t('uk', k) === k)).toEqual([]);
      expect(keys.filter((k) => t('en', k) === k)).toEqual([]);
    },
  );
});

const SRC = 'src';
/**
 * Not code that shows a key: the tables and the area modules; core and content (pure — they define keys, the UI shows
 * them: a key held in a view field reaches only the component that renders it).
 */
const SKIP = /^src[\\/](i18n[\\/](locales|areas)|core|content)[\\/]/;

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.tsx?$/.test(name) && !SKIP.test(path)) yield path;
  }
}

/** Every string literal of a source: quoted, or a template whose `${…}` parts stand for one key segment each. */
function literals(code: string): RegExp[] {
  const out: RegExp[] = [];
  for (const m of code.matchAll(/'([^'\\\n]*)'|"([^"\\\n]*)"|`([^`\\]*)`/g)) {
    const text = m[1] ?? m[2] ?? m[3] ?? '';
    const parts = text.split(/\$\{[^}]*\}/);
    // A key starts with its own words (`raid.…`); `${a}.${b}` names no key of its own.
    if (!/^[a-z]/.test(parts[0] ?? '')) continue;
    out.push(new RegExp(`^${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^.]+')}$`));
  }
  return out;
}

/** The areas whose keys a source names (a literal key, or a template that builds one), and which it imports. */
function usage(path: string): { readonly uses: Area[]; readonly imports: Area[] } {
  const code = readFileSync(path, 'utf8');
  const lits = literals(code);
  const uses = AREA_IDS.filter((area) => keysOf(area).some((k) => lits.some((re) => re.test(k))));
  const imports = AREA_IDS.filter((area) => new RegExp(`i18n/areas/${area}\\.ts['"]`).test(code));
  return { uses, imports };
}

describe('every source that names an area key imports the area itself (M5-02)', () => {
  it('src/**: a literal or templated area key ⇒ a direct import of src/i18n/areas/<area>.ts', () => {
    const missing: string[] = [];
    const users: string[] = [];
    for (const path of sources(SRC)) {
      const { uses, imports } = usage(path);
      for (const area of uses) {
        users.push(`${relative('.', path)} ${area}`);
        if (!imports.includes(area)) missing.push(`${relative('.', path)} names ${area} keys without importing it`);
      }
    }
    expect(missing).toEqual([]);
    // The scan sees the known renderers (a guard against a scan that finds nothing).
    expect(users.length).toBeGreaterThanOrEqual(AREA_IDS.length);
  });

  it('the scan reads a templated key as one segment per `${…}`', () => {
    const [segment] = literals('t(`raid.tier.${o.tier}.short`)');
    expect(segment?.test('raid.tier.h1.short')).toBe(true);
    expect(segment?.test('raid.tier.h1.name')).toBe(false);
    const [target] = literals('`hero.${id}`');
    expect(target?.test('hero.otaman.title')).toBe(false);
  });
});
