// Navigation icons (plan M4.5 UI-07, Q5): the five tabs, the gear, «Назад» and «Про гру», 16×16 in 18×18 frames in their
// own DOM-only `nav` atlas (the `ui` sheet does not grow); drawn like the UI icons (binary alpha, ≤ 16 colours and
// ≤ 4 ramps, an ink outline). The DOM knows the same ids and reads the sheet by its own prefix.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import nav, { NAV_ICONS } from '../../../assets-src/gen/nav/icon/index.ts';
import { ICON_FRAME } from '../../../assets-src/gen/ui/icon/index.ts';
import { loadPalette } from '../../../assets-src/gen/lib/palette.ts';
import { NAV_ICON_IDS, parseIconAtlas } from '../../../src/ui/icons.ts';
import { WORLD_ATLASES } from '../../../src/render/atlases.ts';
import { renderGenerator } from '../../../tools/lib/sprites/atlas.ts';
import { colorStats } from '../../../tools/lib/sprites/contact-sheet.ts';

const palette = loadPalette(JSON.parse(readFileSync('assets-src/palettes/master.json', 'utf8')));

function frames() {
  const problems: string[] = [];
  const out = renderGenerator(nav, palette, problems);
  expect(problems).toEqual([]);
  return new Map(out.map((f) => [f.name.replace(/^nav-icon\.|\/idle\/00$/g, ''), f.image]));
}

describe('nav icons (UI-07)', () => {
  it('a DOM-only atlas of their own, one 18×18 frame per id; the DOM knows the same ids', () => {
    expect(nav.atlas).toBe('nav');
    expect(WORLD_ATLASES as readonly string[]).not.toContain('nav');
    expect([...NAV_ICON_IDS]).toEqual([...NAV_ICONS]);
    const fs = frames();
    expect([...fs.keys()]).toEqual([...NAV_ICONS]);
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

  it('no gold in any nav icon (ADR 014: gold = buy/claim only)', () => {
    for (const [id, img] of frames()) expect(colorStats(img, palette).ramps, id).not.toContain('gold');
  });

  it('the DOM reads the sheet by its own generator prefix', () => {
    const a = parseIconAtlas(
      {
        frames: {
          'nav-icon.gear/idle/00': { frame: { x: 0, y: 0, w: 18, h: 18 } },
          'icon.back/idle/00': { frame: { x: 19, y: 0, w: 18, h: 18 } },
        },
        meta: { image: 'nav.png', size: { w: 56, h: 56 } },
      },
      '/atlases/',
      NAV_ICON_IDS,
      'nav-icon',
    );
    expect([...a.frames.keys()]).toEqual(['gear']);
    expect(a.missing).toContain('back');
  });
});
