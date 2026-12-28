// The winter sheets (plan M6-14): every frame is a summer frame turned, so whatever is laid out, tapped or anchored on
// the summer one still holds; nothing green is left; land 2's water does not change; land 1's ice keeps to the river.
import { describe, expect, it } from 'vitest';
import { CAPS } from '../../../assets-src/gen/khortytsia-winter/caps.ts';
import { ICE_BAY_SIZE, ICE_TILE } from '../../../assets-src/gen/khortytsia-winter/ground.ts';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { icePieces } from '../../../src/render/boats.ts';
import { riverRowEnd } from '../../../src/render/zones.ts';
import { buildAtlases, renderGenerator, type FrameImage } from '../../../tools/lib/sprites/atlas.ts';
import { loadGenerators, loadSpritePalettes, SEASON_SHEETS } from '../../../tools/lib/sprites/load.ts';

const palettes = loadSpritePalettes();
const all = await loadGenerators();
const draw = (gens: readonly SpriteGenerator[]): Map<string, FrameImage> => {
  const problems: string[] = [];
  const out = new Map<string, FrameImage>();
  for (const g of gens) for (const f of renderGenerator(g, palettes.forAtlas(g.atlas), problems)) out.set(f.name, f);
  expect(problems).toEqual([]);
  return out;
};
const SHEETS = ['khortytsia-winter', 'velykyi-luh-winter'] as const;
const of = (atlas: string): SpriteGenerator[] => all.filter((g) => g.atlas === atlas);
const summer = draw([...of('khortytsia'), ...of('velykyi-luh'), ...of('people')]);
const winter = new Map(SHEETS.map((s) => [s, draw(of(s))]));
const frames = SHEETS.flatMap((sheet) =>
  [...(winter.get(sheet) ?? [])].map(([name, frame]) => ({ sheet, name, frame })),
);

const twinName = (name: string): string => name.replace(/^winter-(over-)?/, '');
const ICE = /^winter-ice/;
const OVER = /^winter-over-/;
const twin = (name: string): FrameImage => {
  const f = summer.get(twinName(name));
  if (!f) throw new Error(`${name} has no summer frame`);
  return f;
};

/** Ramp of px i, null when transparent. */
const rampOf = (f: FrameImage, atlas: string, i: number): string | null => {
  const d = f.image.data;
  if ((d[i * 4 + 3] ?? 0) === 0) return null;
  const rgb = ((d[i * 4] ?? 0) << 16) | ((d[i * 4 + 1] ?? 0) << 8) | (d[i * 4 + 2] ?? 0);
  return palettes.forAtlas(atlas).colors.get(rgb)?.ramp ?? 'off-palette';
};
const ramps = (f: FrameImage, atlas: string): (string | null)[] =>
  Array.from({ length: f.image.width * f.image.height }, (_, i) => rampOf(f, atlas, i));
const rgba = (f: FrameImage, i: number): string => f.image.data.slice(i * 4, i * 4 + 4).join();

describe('the winter sheets', () => {
  it('there is one per land for each season with art, each a texture any phone takes', () => {
    expect(SEASON_SHEETS).toEqual(['winter']);
    for (const sheet of SHEETS) {
      const out = buildAtlases(of(sheet), palettes.forAtlas(sheet)).find((a) => a.name === sheet);
      expect(out?.json.meta.size.w).toBeLessThanOrEqual(2048);
      expect(out?.json.meta.size.h).toBeLessThanOrEqual(1024);
    }
  });

  it('every frame but the ice redraws a summer frame at its size, so anchors, taps and layouts hold', () => {
    for (const { name, frame } of frames) {
      if (ICE.test(name)) continue;
      const { image, anchor } = twin(name);
      expect([frame.image.width, frame.image.height, frame.anchor], name).toEqual([image.width, image.height, anchor]);
    }
  });

  it('nothing green is left in a frame, cloth aside', () => {
    const green = frames
      // The men's shirts are green cloth.
      .filter(({ name }) => !name.includes('@') && !/selianyn|chumak/.test(name))
      .filter(({ sheet, frame }) => ramps(frame, sheet).some((r) => r === 'grass' || r === 'foliage'))
      .map(({ name }) => name);
    expect(green).toEqual([]);
  });

  it('gilt, рушники and windows show through as in summer', () => {
    let kept = 0;
    for (const { sheet, name, frame } of frames) {
      // The plots are redrawn whole, the kurgan's flowers and the stork are gone.
      if (ICE.test(name) || name.includes('@') || /field|garden|apiary|kurgan|stork/.test(name)) continue;
      const from = twin(name);
      const was = ramps(from, 'khortytsia');
      // A brass barrel takes snow on purpose (its cap table says so).
      const also = CAPS[twinName(name).replace(/^luh-|[./].*$/g, '')]?.also ?? [];
      was.forEach((r, i) => {
        if ((r !== 'gold' && r !== 'crimson') || also.includes(r)) return;
        kept++;
        expect(rgba(frame, i), `${name} (${sheet}) px ${String(i)}`).toBe(rgba(from, i));
      });
    }
    expect(kept).toBeGreaterThan(500);
  });

  it('a gate paints no snow of its own in its passage: what was meadow there is open to the ground behind', () => {
    let meadow = 0;
    for (const { sheet, name, frame } of frames) {
      if (!/^winter-(luh-)?(gate|brama)[./]/.test(name) || name.includes('@')) continue;
      const now = ramps(frame, sheet);
      ramps(twin(name), 'velykyi-luh').forEach((r, i) => {
        if (r !== 'grass') return;
        meadow++;
        expect(now[i], `${name} px ${String(i)}`).toBeNull();
      });
    }
    expect(meadow).toBeGreaterThan(500);
  });

  it('a cellar is white on its crest only: the flanks are withered turf with a broken outline', () => {
    const cellars = frames.filter(({ name }) => /^winter-(luh-)?treasury[./]/.test(name) && !name.includes('@'));
    expect(cellars.length).toBeGreaterThanOrEqual(8);
    for (const { sheet, name, frame } of cellars) {
      const { width: w, height: h } = frame.image;
      const was = ramps(twin(name), 'velykyi-luh');
      const now = ramps(frame, sheet);
      const crest = Math.floor(was.findIndex((r) => r === 'grass') / w);
      let bare = 0;
      let run = 0;
      for (let x = 0; x < w; x++) {
        const top = Array.from({ length: h }, (_, y) => was[y * w + x]).findIndex((r) => r === 'grass');
        const flank = top >= crest + 11;
        run = flank && now[top * w + x] === 'plaster' ? run + 1 : 0;
        expect(run, `${name} x ${String(x)}`).toBeLessThanOrEqual(2);
        for (let y = crest + 11; y < h; y++) {
          if (was[y * w + x] === 'grass' && now[y * w + x] === 'thatch') bare++;
        }
      }
      expect(bare, name).toBeGreaterThan(20);
    }
  });

  it('smoke never darkens past stone 4: over snow a darker puff reads as soot', () => {
    const puffs = frames.filter(({ name }) => name.startsWith('winter-smoke/'));
    expect(puffs).toHaveLength(3);
    const { colors } = palettes.forAtlas('khortytsia-winter');
    for (const { name, frame } of puffs) {
      const { data } = frame.image;
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i + 3] ?? 0) === 0) continue;
        const px = colors.get(((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0));
        if (px?.ramp === 'stone') expect(px.index, name).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('snow over a tile with water leaves the water to the summer tile', () => {
    let wet = 0;
    for (const { sheet, name, frame } of frames) {
      if (!OVER.test(name)) continue;
      const from = ramps(twin(name), 'velykyi-luh');
      ramps(frame, sheet).forEach((r, i) => {
        if (from[i] !== 'water') return;
        wet++;
        expect(r, `${name} px ${String(i)}`).toBeNull();
      });
      expect(
        ramps(frame, sheet).some((r) => r === 'stone'),
        `${name}: snow on its banks`,
      ).toBe(true);
    }
    expect(wet).toBeGreaterThan(1000);
  });

  it('land 2’s water is the same px in every frame that has it; none of it is ice', () => {
    for (const [name, frame] of winter.get('velykyi-luh-winter') ?? []) {
      if (OVER.test(name) || name.includes('@')) continue;
      const from = twin(name);
      ramps(from, 'velykyi-luh').forEach((r, i) => {
        if (r === 'water') expect(rgba(frame, i), `${name} px ${String(i)}`).toBe(rgba(from, i));
      });
    }
  });
});

describe('the ice on the Dnipro', () => {
  const river = KHORTYTSIA_WORLD.river;
  if (!river) throw new Error('land 1 has a river');

  it('its pieces lie side by side from the river’s start to its end, the bay at the end', () => {
    const w = { shelf: ICE_TILE.w, bay: ICE_BAY_SIZE.w };
    const pieces = icePieces(river, w.shelf, w.bay).sort((a, b) => a.x - b.x);
    expect(pieces[0]?.x).toBeLessThanOrEqual(river.x0);
    pieces.slice(1).forEach((p, i) => {
      const before = pieces[i];
      expect(p.x).toBe((before?.x ?? 0) + w[before?.kind ?? 'bay']);
    });
    const last = pieces.at(-1);
    expect(last?.kind).toBe('bay');
    expect((last?.x ?? 0) + w.bay).toBe(river.x1);
    expect(pieces.filter((p) => p.kind === 'bay')).toHaveLength(1);
  });

  it('the bay stops where the river’s own rows end, and leaves open water along the shelf', () => {
    const sheet = winter.get('khortytsia-winter');
    const bay = sheet?.get('winter-ice-bay/idle/00')?.image;
    const shelf = sheet?.get('winter-ice/idle/00')?.image;
    if (!bay || !shelf) throw new Error('no ice frames');
    for (let y = 0; y < bay.height; y++) {
      for (let x = 0; x < bay.width; x++) {
        if ((bay.data[(y * bay.width + x) * 4 + 3] ?? 0) === 0) continue;
        expect(river.x1 - bay.width + x, `bay ${String(x)},${String(y)}`).toBeLessThan(riverRowEnd(river, y));
      }
    }
    const open = Array.from({ length: shelf.width * (shelf.height / 2) }, (_, i) => shelf.data[i * 4 + 3] ?? 0);
    expect(open.every((a) => a === 0)).toBe(true);
  });
});
