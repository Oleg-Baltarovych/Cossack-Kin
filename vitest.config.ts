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
  },
});
