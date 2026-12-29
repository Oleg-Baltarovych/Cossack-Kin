// Import guard for the lazy action groups (ADR 020, plan M5-08b AC 3) and the save-reading chunks (ADR 023): the start chunk is every module `src/main.tsx`
// reaches by static value imports (a module imported by the start goes into it whole); the reducers of the lazy groups
// — `systems/prestige.ts`, `systems/village-mechanics/nets-actions.ts`, `systems/raids-actions.ts`,
// `systems/culture-actions.ts` (M8-02), `systems/daily-actions.ts` (M8-05) and the bot/debug dispatcher `action-groups.ts` — must never be in it. Their callers reach them
// through a dynamic `import()` (lazy UI, the debug chunk) or from tools and tests. `import type` costs no bytes and is
// not followed; `import { type A, b }` is (a value import).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ENTRY = 'src/main.tsx';
const LAZY_REDUCERS = [
  'src/core/systems/prestige.ts',
  'src/core/systems/village-mechanics/nets-actions.ts',
  'src/core/systems/raids-actions.ts',
  'src/core/systems/culture-actions.ts',
  // M8-05: the calendar and daily/weekly quest actions, their views and the one pysanky spend path.
  'src/core/systems/daily-actions.ts',
  'src/core/daily-selectors.ts',
  'src/core/systems/spend.ts',
  // M8-06: the rewarded ads' offers and actions (the start holds only the fair's breakpoint).
  'src/core/systems/ads.ts',
  // M8-10: the shop's sinks, cosmetics and purchases (the start holds only `openSlotCount` and the `shop` source).
  'src/core/systems/shop.ts',
  // M6-08: the stork's and the visitors' actions (the start holds only the buff's multiplier and breakpoint).
  'src/core/systems/meta-actions.ts',
  // M6-09: the news and achievement views, and the pool of news (the start holds only the «Ще» dot, `newsWaiting`).
  'src/core/meta-selectors.ts',
  // M6-15: the breakdown of a number and the day's bonuses (it left the start module culture-selectors.ts).
  'src/core/sources-selectors.ts',
  'src/content/news.ts',
  'src/core/systems/season.ts',
  'src/content/season.ts',
  // M6-10: the pysanky of play read the season («Колядки»); the tree's icons are the lazy tab's.
  'src/core/systems/play-pysanky.ts',
  'src/ui/cultureIcons.ts',
  'src/core/action-groups.ts',
  // The «Край» tab's views import both reducer modules (M5-09).
  'src/core/kray-selectors.ts',
  // The land of the kin on view (M5-19): only its lazy chunk (components/LandView.tsx) reads it.
  'src/core/land-view.ts',
  'src/ui/landViewGame.ts',
  // ADR 023: the code that reads a save is the `save-gate` chunk (decode, the slot choice, the gate, the chain walker)
  // and the `save-migrations` chunk; boot imports them only when a slot holds something.
  'src/core/save/gate.ts',
  'src/core/save/decode.ts',
  'src/core/save/load.ts',
  'src/core/save/migrate.ts',
  ...readdirSync('src/core/save/migrations').map((name) => `src/core/save/migrations/${name}`),
  // ADR 024: the refused-save screen and its way out, the export format (only lazy chunks export).
  'src/ui/components/SaveRefused.tsx',
  'src/platform/refusedSave.ts',
  'src/content/products.ts',
  'src/platform/store.ts',
  'src/platform/playStore.ts',
  'src/platform/playBilling.ts',
  'src/core/save/export.ts',
  'src/ui/download.ts',
];
/** Start-side modules named by ADR 020: they must be in the derived graph, or the scan has lost its way. */
const START_ROOTS = [
  'src/core/actions.ts',
  'src/core/store.ts',
  'src/core/advance.ts',
  'src/core/offline.ts',
  'src/core/state.ts',
  'src/core/tab-selectors.ts',
  'src/core/auto-buy.ts',
  // M8-05: the day/week roll-over runs in advance/applyOffline.
  'src/core/systems/day-roll.ts',
  'src/core/systems/village-mechanics/nets.ts',
  'src/ui/App.tsx',
  // The saver's half of the save format (ADR 023).
  'src/core/save/encode.ts',
  'src/platform/saves.ts',
];

const posix = (p: string): string => normalize(p).split('\\').join('/');

/** The relative specifiers a module imports by value: static `import … from`, `export … from`, bare `import '…'`. */
function staticImports(code: string): string[] {
  const out: string[] = [];
  const noComments = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const m of noComments.matchAll(/^\s*(?:import|export)\s+(type\s+)?[^'";]*?\sfrom\s+['"]([^'"]+)['"]/gm))
    if (m[1] === undefined && m[2] !== undefined) out.push(m[2]);
  for (const m of noComments.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) if (m[1] !== undefined) out.push(m[1]);
  return out.filter((s) => s.startsWith('.'));
}

function resolve(from: string, spec: string): string | null {
  const base = posix(join(dirname(from), spec));
  for (const p of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`])
    if (/\.tsx?$/.test(p) && existsSync(p)) return p;
  return null;
}

/** Every source module reachable from `entry` by static value imports. */
function graph(entry: string): Set<string> {
  const seen = new Set<string>();
  const todo = [entry];
  for (let path = todo.pop(); path !== undefined; path = todo.pop()) {
    if (seen.has(path)) continue;
    seen.add(path);
    for (const spec of staticImports(readFileSync(path, 'utf8'))) {
      const next = resolve(path, spec);
      if (next !== null) todo.push(next);
    }
  }
  return seen;
}

describe('the start chunk never imports a lazy action group (ADR 020) or the save-reading code (ADR 023)', () => {
  const start = graph(ENTRY);

  it('the scan sees the start: the ADR 020 start modules are in it', () => {
    expect(START_ROOTS.filter((p) => !start.has(p))).toEqual([]);
  });

  it('no lazy reducer module is reachable from src/main.tsx by a static import', () => {
    const chains = LAZY_REDUCERS.filter((p) => start.has(p)).map((lazy) => {
      const importers = [...start].filter((p) =>
        staticImports(readFileSync(p, 'utf8')).some((s) => resolve(p, s) === lazy),
      );
      return `${lazy} ← ${importers.map((p) => relative('.', p)).join(', ')}`;
    });
    expect(chains).toEqual([]);
  });

  it('the scanner follows value imports and skips type-only ones and dynamic import()', () => {
    const code = [
      "import { a } from './a.ts';",
      "import {\n  b,\n  type B,\n} from './b.ts';",
      "import type { C } from './c.ts';",
      "export { d } from './d.ts';",
      "export type { E } from './e.ts';",
      "import './f.css';",
      "const g = () => import('./g.ts');",
      "// import { h } from './h.ts';",
      "import { i } from 'pkg';",
    ].join('\n');
    expect(staticImports(code)).toEqual(['./a.ts', './b.ts', './d.ts', './f.css']);
  });
});
