import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __CK_DEBUG__: 'true', __CK_VERSION__: JSON.stringify('0.0.0-test') },
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    environment: 'node',
    // en is a lazy chunk in the app; unit tests have it loaded up front. FrameArt needs layout: an inert span here.
    setupFiles: ['tests/unit/setup/locales.ts', 'tests/unit/setup/frame-art.ts'],
    // The ESLint boundary test builds a type-aware TS program on first run.
    testTimeout: 30_000,
    // `pnpm test:coverage` (CI, beside the full `pnpm test`): a floor a few points under the measured cover, so a drop
    // fails. Render is checked by screenshots (rules/testing.md): no floor. The run leaves out the 0.1-s-tick
    // simulations, which cover nothing the rest does not and outlast the timeout once instrumented.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text-summary', 'json-summary'],
      thresholds: {
        'src/core/**': { lines: 97, branches: 92 },
        'src/content/**': { lines: 95, branches: 85 },
        'src/ui/**': { lines: 89, branches: 81 },
        'src/platform/**': { lines: 90, branches: 85 },
        'src/audio/**': { lines: 80, branches: 71 },
      },
    },
  },
});
