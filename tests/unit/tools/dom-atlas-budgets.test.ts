// M4.5 AC 7 (UI-16): the new shell costs the DOM atlases nothing beyond what M4.5 accepted. The budget is the exact
// sheet the game ships — the PNG `meta.size`, power-of-two sides for every DOM-only sheet since UI-09 (`DOM_ATLASES`) —
// plus the exact area the shelf packer fills inside it, so any new frame or bigger icon turns this red and must be
// accepted here on purpose. AC 7's «`nav` ≤ 160×40» was superseded by the UI-07 deviation (113×56 packed: the shared
// shelf packer cannot give 160×40) and UI-09's (every DOM sheet a power-of-two PNG). Sizes come from the
// generators' own output (buildAtlases), never from `public/atlases/` (CI runs the tests before `pnpm sprites`).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPalette } from '../../../assets-src/gen/lib/palette.ts';
import { buildAtlases, DOM_ATLASES } from '../../../tools/lib/sprites/atlas.ts';
import { loadGenerators } from '../../../tools/lib/sprites/load.ts';

const palette = loadPalette(JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')));

interface Size {
  readonly w: number;
  readonly h: number;
}

/** The accepted sheets (plan M4.5 UI-07/UI-09 «Результат», UI-16): the shipped PNG and the packed frames in it. */
const ACCEPTED: Readonly<Record<'ui' | 'nav', { readonly png: Size; readonly packed: Size }>> = {
  // Unchanged by M4.5 (Q5: new icons went to `nav`); the PNG is 128×64 since UI-09's power-of-two rule.
  ui: { png: { w: 128, h: 64 }, packed: { w: 113, h: 37 } },
  // UI-07: 8 icons, UI-09: `power` — 9 frames (the dim twins went with ADR 029).
  nav: { png: { w: 64, h: 64 }, packed: { w: 56, h: 56 } },
};

/** The built sheet's PNG size and the bounding box of its frames. */
async function measure(atlas: string): Promise<{ packed: Size; png: Size }> {
  const generators = (await loadGenerators()).filter((g) => g.atlas === atlas);
  expect(generators.length, `generators of ${atlas}`).toBeGreaterThan(0);
  const out = buildAtlases(generators, palette).find((a) => a.name === atlas);
  if (!out) throw new Error(`no ${atlas} atlas built`);
  let w = 0;
  let h = 0;
  for (const f of Object.values(out.json.frames)) {
    w = Math.max(w, f.frame.x + f.frame.w);
    h = Math.max(h, f.frame.y + f.frame.h);
  }
  return { packed: { w, h }, png: { w: out.json.meta.size.w, h: out.json.meta.size.h } };
}

describe('DOM atlas budgets (M4.5 AC 7)', () => {
  for (const atlas of ['ui', 'nav'] as const)
    it(`\`${atlas}\` ships exactly its accepted ${String(ACCEPTED[atlas].png.w)}×${String(ACCEPTED[atlas].png.h)} sheet`, async () => {
      expect(DOM_ATLASES).toContain(atlas);
      const { png, packed } = await measure(atlas);
      expect(png, `${atlas}: the shipped PNG`).toEqual(ACCEPTED[atlas].png);
      expect(packed, `${atlas}: the frames packed in it`).toEqual(ACCEPTED[atlas].packed);
    });
});
