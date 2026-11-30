// Every unit test may render or format in en: its table is a lazy chunk in the app (i18n `loadLang`, loaded by
// ui/game.ts and the Settings switch before it shows), so it is loaded here once per file instead of in each test.
// In `beforeAll`, not at the top: a top-level import would load the i18n graph (core, content) before a test file's
// `vi.mock` of a content module applies. The lazy path itself: tests/unit/i18n/lazy-locale.test.ts.
import { beforeAll } from 'vitest';

beforeAll(async () => {
  const { loadLang } = await import('../../../src/i18n/index.ts');
  await loadLang('en');
});
