// The shop's icons (plan M8-13): 16×16 in 18×18 frames in their own DOM-only `shop` atlas (not `ui`, not a world atlas;
// a power-of-two sheet like every DOM sheet), drawn like the UI icons (binary alpha, ≤ 16 colours, ≤ 4 ramps, an ink
// outline); the lazy `shopIcons.ts` knows the same ids and gives every sink, product and cosmetic set its own icon.
import { describe, expect, it } from 'vitest';
import shop, { SHOP_ICONS } from '../../../assets-src/gen/shop/icon/index.ts';
import { ICON_FRAME } from '../../../assets-src/gen/ui/icon/index.ts';
import { SHOP_SINK_IDS } from '../../../src/core/systems/shop.ts';
import { COSMETIC_SET_IDS } from '../../../src/content/monetization.ts';
import { PRODUCT_IDS } from '../../../src/content/products.ts';
import { WORLD_ATLASES } from '../../../src/render/atlases.ts';
import { PRODUCT_ICON, SET_ICON, SHOP_ICON_IDS, SINK_ICON } from '../../../src/ui/shopIcons.ts';
import { buildAtlases, DOM_ATLASES, renderGenerator } from '../../../tools/lib/sprites/atlas.ts';
import { colorStats } from '../../../tools/lib/sprites/contact-sheet.ts';
import { loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const palette = loadSpritePalettes().forAtlas('shop');

function frames() {
  const problems: string[] = [];
  const out = renderGenerator(shop, palette, problems);
  expect(problems).toEqual([]);
  return new Map(out.map((f) => [f.name.replace(/^shop-icon\.|\/idle\/00$/g, ''), f.image]));
}

describe('shop icons (M8-13)', () => {
  it('a DOM-only atlas of their own, one 18×18 frame per id; the DOM knows the same ids', () => {
    expect(shop.atlas).toBe('shop');
    expect(DOM_ATLASES).toContain('shop');
    expect(WORLD_ATLASES as readonly string[]).not.toContain('shop');
    expect([...SHOP_ICON_IDS]).toEqual([...SHOP_ICONS]);
    const fs = frames();
    expect([...fs.keys()]).toEqual([...SHOP_ICONS]);
    for (const img of fs.values()) expect([img.width, img.height]).toEqual([ICON_FRAME, ICON_FRAME]);
  });

  it('binary alpha, ≤ 16 colours, ≤ 4 ramps with ink; 16×16 art inside a clear 1-px margin; all different', () => {
    const fs = frames();
    for (const [id, img] of fs) {
      for (let i = 3; i < img.data.length; i += 4) expect([0, 255], id).toContain(img.data[i]);
      const s = colorStats(img, palette);
      expect(s.colors, id).toBeLessThanOrEqual(16);
      expect(s.ramps.length, id).toBeLessThanOrEqual(4);
      expect(s.ramps, id).toContain('ink');
      for (let y = 0; y < ICON_FRAME; y++)
        for (let x = 0; x < ICON_FRAME; x++)
          if (x === 0 || y === 0 || x === ICON_FRAME - 1 || y === ICON_FRAME - 1)
            expect(img.data[(y * ICON_FRAME + x) * 4 + 3], `${id} (${String(x)},${String(y)})`).toBe(0);
    }
    const keys = [...fs.values()].map((f) => Buffer.from(f.data).toString('base64'));
    expect(new Set(keys).size).toBe(fs.size);
  });

  it('every sink sold in the shop, every Play product and every cosmetic set has its own icon', () => {
    expect(Object.keys(SINK_ICON).sort()).toEqual([...SHOP_SINK_IDS].sort());
    expect(Object.keys(PRODUCT_ICON).sort()).toEqual([...PRODUCT_IDS].sort());
    expect(Object.keys(SET_ICON).sort()).toEqual([...COSMETIC_SET_IDS].sort());
    const used = [...Object.values(SINK_ICON), ...Object.values(PRODUCT_ICON), ...Object.values(SET_ICON)];
    expect(new Set(used).size).toBe(used.length);
  });

  it('ships a 128×64 sheet (power of two), the 12 icons packed 113×37 (6 per row)', () => {
    const out = buildAtlases([shop], palette).find((a) => a.name === 'shop');
    if (!out) throw new Error('no shop atlas built');
    let w = 0;
    let h = 0;
    for (const f of Object.values(out.json.frames)) {
      w = Math.max(w, f.frame.x + f.frame.w);
      h = Math.max(h, f.frame.y + f.frame.h);
    }
    expect(out.json.meta.size).toEqual({ w: 128, h: 64 });
    expect({ w, h }).toEqual({ w: 113, h: 37 });
  });
});
