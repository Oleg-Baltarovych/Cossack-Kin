// M4.5 AC 7 (UI-16): the new shell costs the DOM atlases nothing: `ui` does not grow past its pre-M4.5 sheet (113×56)
// and `nav` fits the plan's 160×40 pixel budget. Sizes come from the generators' own output (renderGenerator through
// buildAtlases), never from `public/atlases/` (CI runs the tests before `pnpm sprites`, rules/testing.md).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPalette } from '../../../assets-src/gen/lib/palette.ts';
import { buildAtlases, DOM_ATLASES } from '../../../tools/lib/sprites/atlas.ts';
import { loadGenerators } from '../../../tools/lib/sprites/load.ts';

const palette = loadPalette(JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')));

/** The pre-M4.5 `ui` sheet and the plan's `nav` budget (plan M4.5 AC 7). */
const UI_SHEET = { w: 113, h: 56 };
const NAV_BUDGET = { w: 160, h: 40 };

/** Used area of an atlas (frames' bounding box) and its PNG size (power-of-two sides for the DOM-only sheets). */
async function measure(atlas: string): Promise<{ used: { w: number; h: number }; png: { w: number; h: number } }> {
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
  return { used: { w, h }, png: out.json.meta.size };
}

describe('DOM atlas budgets (M4.5 AC 7)', () => {
  it('`ui` stays within its 113×56 sheet', async () => {
    const { used } = await measure('ui');
    expect(used.w).toBeLessThanOrEqual(UI_SHEET.w);
    expect(used.h).toBeLessThanOrEqual(UI_SHEET.h);
  });

  it('`nav` fits the 160×40 pixel budget (area: the shelf packer cannot hit 160 wide × 40 tall)', async () => {
    const { used } = await measure('nav');
    expect(used.w * used.h).toBeLessThanOrEqual(NAV_BUDGET.w * NAV_BUDGET.h);
  });

  it('both are DOM-only sheets with power-of-two PNG sides (UI-09: the height decides whether a ×3 icon row splits)', async () => {
    for (const atlas of ['ui', 'nav']) {
      expect(DOM_ATLASES).toContain(atlas);
      const { png } = await measure(atlas);
      for (const side of [png.w, png.h])
        expect(Number.isInteger(Math.log2(side)), `${atlas} ${String(side)}`).toBe(true);
    }
  });
});
