import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { isDebugMode } from './src/render/debug/modes.ts';
import { cspPlugin } from './tools/lib/csp.ts';
import { stripDebugAtlasesPlugin } from './tools/lib/vite-atlases.ts';

// A module only the debug code imports statically would get a chunk of its own that startup.spec holds back, so it
// joins this chunk: the lazy action groups' reducers (ADR 020: `systems/prestige`, `village-mechanics/nets-actions`,
// M8-02: `systems/raids-actions`, `systems/culture-actions`; M8-05: `systems/daily-actions` + `systems/spend`) and their
// dispatcher `core/action-groups` — the hook's
// `dispatch` routes every action; in production they go with the «Край»/«Сіті»/«Походи»/«Культура» chunks.
// `content/monetization` too (M8-05): `daily-actions` reads it, and left to `save-gate` (which takes its dependencies)
// it would make the debug chunk import the gate chunk on every test-build boot.
// `platform/transfer` is not here (ADR 023): it reads saves, so the hook imports it lazily — in this chunk it would pull
// the save chunks into every test-build start.
const DEBUG_CHUNK = {
  name: '__debug',
  test: /\/src\/(content\/(monetization|products|meta|news|season|visitors|world-time)|ui\/debug\/gameDebug|render\/(settings|debug\/(params|modes))|core\/(action-groups|systems\/(prestige|raids-actions|culture-actions|daily-actions|spend|ads|shop|meta-actions|play-pysanky|season|stork|visitors|world-time|village-mechanics\/nets-actions)))\.ts$/,
  // Only these modules: with their dependencies the group would swallow core into a start-preloaded chunk.
  includeDependenciesRecursively: false,
  // First, as before the save groups came (ADR 023): a debug module the start imports stays in this chunk.
  priority: 3,
};

// ADR 023: the code that reads a save — decode, the slot choice, the gate and the chain walker — and the migration
// steps are two lazy chunks with fixed names (`check:dist` budgets the gate, startup.spec pins which boots fetch
// which). They take their own dependencies (the gate's content: `monetization.ts`…), but at a lower priority than the
// start: a module the start imports stays in the start (else the start would preload a save chunk).
const SAVE_GATE_CHUNK = {
  name: 'save-gate',
  test: /\/src\/core\/save\/(gate|decode|load|migrate)\.ts$/,
  priority: 1,
};
const SAVE_MIGRATIONS_CHUNK = {
  name: 'save-migrations',
  test: /\/src\/core\/save\/migrations\//,
  priority: 1,
};

// Small pieces that the gate and other lazy chunks share, in one chunk ahead of the gate's group — left to that group
// they would make a chunk of the world or of a tab import `save-gate`, so a fresh game would fetch it (the test build
// hides it: DEBUG_CHUNK takes them first; `check:dist` walks what a boot fetches, `checkBootGraph`):
//   the visitors' timetable (M6-06) with the world's clock (ADR 031), the season (M6-13) and the stork's (M6-15) — the world draws by them, the gate
//   bounds what a save says of them;
//   the shop's and the ads' numbers (M6-15 review) — the gate checks a save against them, the ad buttons offer by them,
//   and «Походи», fetched once the world is up, has such a button.
// One chunk, not one each: every name goes into the start's preload map. The two one-line steps of the pysanky, shared by
// most action groups, ride along for the same reason.
const SHARED_CHUNK = {
  name: 'shared',
  test: /\/src\/(content\/(visitors|world-time|season|meta|monetization|products)|core\/systems\/(visitors|world-time|season|stork|spend|play-pysanky))\.ts$/,
  priority: 1,
};

// What Pixi's renderers (each a lazy chunk of Pixi's own) share with the world: one chunk instead of nine, all of them
// fetched with the world anyway — nine names in the start's preload map and eight requests less (M6-15 review).
const PIXI_CHUNK = { name: 'pixi', test: /\/node_modules\/pixi\.js\//, minShareCount: 2 };

// See `build.rolldownOptions`: the modules the entry imports statically (Rolldown's `$initial` tag), in one chunk.
const START_CHUNK = { name: 'start', tags: ['$initial' as const], priority: 2 };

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
    // Every module the first frame imports goes in ONE start chunk (M5-02). Left to itself, Rolldown splits each module
    // a lazy chunk shares with the start code into a chunk of its own: more start bytes (each chunk's import/export
    // glue) and their CSS as separate sheets linked before index.css — the cascade order the skin relies on (its sheet
    // after the modules', ui.md) would change. One start chunk keeps the start CSS in module order, as before.
    // Dev/test builds: the debug code main.tsx awaits before the first render (ui/debug/loader.ts) is one chunk with a
    // fixed name, `__debug-<hash>.js` — startup.spec lets exactly it through. Production has no debug code.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            ...(isDebugMode(mode) ? [DEBUG_CHUNK] : []),
            SHARED_CHUNK,
            SAVE_GATE_CHUNK,
            SAVE_MIGRATIONS_CHUNK,
            PIXI_CHUNK,
            START_CHUNK,
          ],
        },
      },
    },
  },
  define: {
    // Debug params, overlay and window.__CK__ exist only in allowlisted modes: development, test (M0-05/06).
    // A compile-time constant, so production code paths are removed by dead-code elimination.
    __CK_DEBUG__: JSON.stringify(isDebugMode(mode)),
    __CK_VERSION__: JSON.stringify(VERSION),
  },
}));
