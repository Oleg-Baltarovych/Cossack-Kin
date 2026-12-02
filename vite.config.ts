import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { isDebugMode } from './src/render/debug/modes.ts';
import { cspPlugin } from './tools/lib/csp.ts';
import { stripDebugAtlasesPlugin } from './tools/lib/vite-atlases.ts';

// `platform/transfer` (UI-05): the dev hook `__CK_GAME__.transfer` imports it, and a module only the debug code imports
// would get a chunk of its own that startup.spec holds back; in production it is the settings page's lazy chunk.
const DEBUG_CHUNK = {
  name: '__debug',
  test: /\/src\/(ui\/debug\/gameDebug|platform\/transfer|render\/(settings|debug\/(params|modes)))\.ts$/,
};

// The version «Про гру» shows (UI-11): the package's own, never a commit or a date (the page has a baseline).
const pkg: unknown = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const version = typeof pkg === 'object' && pkg !== null && 'version' in pkg ? pkg.version : undefined;
if (typeof version !== 'string') throw new Error('package.json has no string "version"');
const VERSION = version;

export default defineConfig(({ mode }) => ({
  // CSP (M0-12): strict meta policy in every build (prod + --mode test), relaxed only for the dev server.
  // Production builds also drop dev/test-only atlases (`debug: true` in public/atlases/index.json).
  plugins: [react(), cspPlugin(), ...(isDebugMode(mode) ? [] : [stripDebugAtlasesPlugin()])],
  // No modulepreload polyfill (≈ 0.7 KB of start script): Chromium (Android WebView) and Safari 17+ preload natively;
  // elsewhere the link is only a hint — the modules still load through their imports.
  build: {
    modulePreload: { polyfill: false },
    // Dev/test builds: the debug code main.tsx awaits before the first render (ui/debug/loader.ts) is one chunk with a
    // fixed name, `__debug-<hash>.js` — startup.spec lets exactly it through. Production has no debug code.
    ...(isDebugMode(mode)
      ? {
          rolldownOptions: {
            output: { codeSplitting: { includeDependenciesRecursively: false, groups: [DEBUG_CHUNK] } },
          },
        }
      : {}),
  },
  define: {
    // Debug params, overlay and window.__CK__ exist only in allowlisted modes: development, test (M0-05/06).
    // A compile-time constant, so production code paths are removed by dead-code elimination.
    __CK_DEBUG__: JSON.stringify(isDebugMode(mode)),
    __CK_VERSION__: JSON.stringify(VERSION),
  },
}));
