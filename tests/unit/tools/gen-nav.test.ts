// Navigation icons (plan M4.5 UI-07, Q5): the five tabs, the gear, «Назад» and «Про гру», 16×16 in 18×18 frames in their
// own DOM-only `nav` atlas (the `ui` sheet does not grow); drawn like the UI icons (binary alpha, ≤ 16 colours and
// ≤ 4 ramps, an ink outline). The DOM knows the same ids and reads the sheet by its own prefix.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import nav, {
  DIM_DARKEST_MAX,
  DIM_PALE_MIN,
  DIM_PALE_RAMPS,
  NAV_ICONS,
} from '../../../assets-src/gen/nav/icon/index.ts';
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

  it('every tab has a `-dim` twin: same shape, ink stays ink, crimson and the darkest fills → stone 1, light plaster/earth → stone 4, others stone 2/3', () => {
    const fs = frames();
    const rgb = (img: { data: Uint8Array | Uint8ClampedArray }, k: number) =>
      ((img.data[k * 4] ?? 0) << 16) | ((img.data[k * 4 + 1] ?? 0) << 8) | (img.data[k * 4 + 2] ?? 0);
    const ramp = (name: string) => palette.ramps.get(name) ?? [];
    const ink = new Set(ramp('ink'));
    const dimTones = new Set([ramp('stone')[2], ramp('stone')[3]]);
    const crimson = new Set(ramp('crimson'));
    // The pale lines and paths (the kobza's strings and pegs, the beads, the steppe road) take the lightest dim tone.
    expect([...DIM_PALE_RAMPS].sort()).toEqual(['earth', 'plaster']);
    const pale = new Set([...DIM_PALE_RAMPS].flatMap((r) => ramp(r).slice(DIM_PALE_MIN)));
    // The darkest fills (UI-08 review: the sheaf's band) of every other ramp.
    const darkest = new Set(
      [...palette.ramps.keys()]
        .filter((r) => r !== 'ink' && r !== 'crimson' && !DIM_PALE_RAMPS.has(r))
        .flatMap((r) => ramp(r).slice(0, DIM_DARKEST_MAX + 1)),
    );
    const tabs = NAV_ICONS.filter((id) => id.startsWith('tab-') && !id.endsWith('-dim'));
    expect(tabs).toHaveLength(5);
    for (const id of tabs) {
      const base = fs.get(id);
      const dim = fs.get(`${id}-dim`);
      if (!base || !dim) throw new Error(`no ${id} or its -dim`);
      for (let k = 0; k < ICON_FRAME * ICON_FRAME; k++) {
        const b = rgb(base, k);
        const d = rgb(dim, k);
        expect(base.data[k * 4 + 3], `${id} alpha at ${String(k)}`).toBe(dim.data[k * 4 + 3]);
        if (base.data[k * 4 + 3] === 0) continue;
        if (ink.has(b)) expect(d, `${id} ink at ${String(k)}`).toBe(b);
        else if (crimson.has(b)) expect(d, `${id} accent at ${String(k)}`).toBe(ramp('stone')[1]);
        else if (pale.has(b)) expect(d, `${id} pale at ${String(k)}`).toBe(ramp('stone')[4]);
        else if (darkest.has(b)) expect(d, `${id} darkest at ${String(k)}`).toBe(ramp('stone')[1]);
        else expect(dimTones.has(d), `${id} fill at ${String(k)}: ${d.toString(16)}`).toBe(true);
      }
    }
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
