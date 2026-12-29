// The holidays' emblems (plan M6-19): one 24×24 drawing a holiday in a DOM-only sheet that no world loads — binary
// alpha, ≤ 10 colours, a clear 1-px margin (the star's pole alone goes to the bottom edge of the art), an ink line round
// everything — and the DOM reads every one of them.
import { describe, expect, it } from 'vitest';
import emblem, { HOLIDAY_EMBLEMS } from '../../../assets-src/gen/holiday/emblem/index.ts';
import { HOLIDAY_IDS } from '../../../src/content/holidays.ts';
import { WORLD_ATLASES } from '../../../src/render/atlases.ts';
import { EMBLEM_PX, parseEmblems } from '../../../src/ui/holidayEmblems.ts';
import { buildAtlases, DOM_ATLASES, renderGenerator } from '../../../tools/lib/sprites/atlas.ts';
import { colorStats } from '../../../tools/lib/sprites/contact-sheet.ts';
import { loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const palette = loadSpritePalettes().forAtlas('holiday');
const INK = [0x14, 0x0e, 0x17];

describe('holiday emblems (M6-19)', () => {
  it('one a holiday, in a DOM sheet of their own that the DOM reads whole', () => {
    expect([...HOLIDAY_EMBLEMS].sort()).toEqual([...HOLIDAY_IDS].sort());
    expect(DOM_ATLASES).toContain(emblem.atlas);
    expect(WORLD_ATLASES as readonly string[]).not.toContain(emblem.atlas);
    const out = buildAtlases([emblem], palette)[0];
    expect([...parseEmblems(out?.json).frames.keys()].sort()).toEqual([...HOLIDAY_IDS].sort());
  });

  it('a malformed sheet is refused; a frame of another size is no emblem', () => {
    for (const bad of [null, {}, { frames: {}, meta: { image: '../x.png' } }])
      expect(() => parseEmblems(bad)).toThrow();
    const frame = { x: 0, y: 0, w: 18, h: 18 };
    const odd = { frames: { 'holiday-emblem.easter/idle/00': { frame } }, meta: { image: 'holiday.png' } };
    expect(parseEmblems(odd).frames.size).toBe(0);
  });

  it('≤ 10 colours, no soft px, a clear margin, ink wherever the drawing meets the board', () => {
    const problems: string[] = [];
    const frames = renderGenerator(emblem, palette, problems);
    expect(problems).toEqual([]);
    for (const { name, image } of frames) {
      expect([image.width, image.height], name).toEqual([EMBLEM_PX, EMBLEM_PX]);
      expect(colorStats(image, palette).colors, name).toBeLessThanOrEqual(10);
      const alpha = (x: number, y: number): number => image.data[(y * EMBLEM_PX + x) * 4 + 3] ?? 0;
      const last = EMBLEM_PX - 1;
      for (let y = 0; y < EMBLEM_PX; y++)
        for (let x = 0; x < EMBLEM_PX; x++) {
          const at = `${name} (${String(x)},${String(y)})`;
          const edge = x === 0 || y === 0 || x === last || y === last;
          if (edge) {
            expect(alpha(x, y), at).toBe(0);
            continue;
          }
          if (alpha(x, y) === 0) continue;
          expect(alpha(x, y), at).toBe(255);
          const rgb = [0, 1, 2].map((k) => image.data[(y * EMBLEM_PX + x) * 4 + k]);
          const open = alpha(x - 1, y) === 0 || alpha(x + 1, y) === 0 || alpha(x, y - 1) === 0;
          if (open) expect(rgb, at).toEqual(INK);
        }
    }
  });
});
