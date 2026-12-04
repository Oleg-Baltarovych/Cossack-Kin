// @vitest-environment jsdom
// Strings by area (M5-02, the start budget): a lazy area's table (`src/i18n/areas/<area>.ts`) is registered by every
// module that shows one of its keys, at import — so a lazy area never renders a raw key — and the start code alone
// has none of them (they are out of the start scripts). On screen: tests/unit/ui/lazy-strings.test.tsx.
import { describe, expect, it, vi } from 'vitest';
import { AREA_TABLES } from './tables.ts';

vi.spyOn(console, 'warn').mockImplementation(() => undefined);

type Area = 'raids' | 'culture' | 'about';

/** Every module that renders a key of an area (each imports `i18n/areas/<area>.ts`). */
const CONSUMERS: readonly (readonly [string, Area, () => Promise<unknown>])[] = [
  ['Raids.tsx', 'raids', () => import('../../../src/ui/components/Raids.tsx')],
  ['RaidChest.tsx', 'raids', () => import('../../../src/ui/components/RaidChest.tsx')],
  ['RaidMap.tsx', 'raids', () => import('../../../src/ui/components/RaidMap.tsx')],
  ['Treasury.tsx', 'raids', () => import('../../../src/ui/components/Treasury.tsx')],
  ['Culture.tsx', 'culture', () => import('../../../src/ui/components/Culture.tsx')],
  ['CultureTree.tsx', 'culture', () => import('../../../src/ui/components/CultureTree.tsx')],
  ['effectText.ts', 'culture', () => import('../../../src/ui/effectText.ts')],
  ['AboutPage.tsx', 'about', () => import('../../../src/ui/components/AboutPage.tsx')],
];

describe('an area table comes with the module that shows it (M5-02)', () => {
  it.each(CONSUMERS)(
    '%s registers the %s strings at import; the start code alone has none of them',
    async (_, area, load) => {
      vi.resetModules();
      const { t } = await import('../../../src/i18n/index.ts');
      const keys = Object.keys(AREA_TABLES[area]?.uk ?? {});
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.filter((k) => t('uk', k) !== k)).toEqual([]);
      await load();
      expect(keys.filter((k) => t('uk', k) === k)).toEqual([]);
      expect(keys.filter((k) => t('en', k) === k)).toEqual([]);
    },
  );
});
