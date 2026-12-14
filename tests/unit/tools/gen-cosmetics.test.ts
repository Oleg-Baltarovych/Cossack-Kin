// The shop's cosmetics (plan M8-13, SPEC §4.2/§16): every cosmetic has art in its land's atlas; the banners are drop-in
// swaps of the Sich banner (its canvas, anchor and wind frames) and their `still` cloth hides the gate's painted one;
// the overlays' hooks sit on the building's own px on every tier, the layout's numbers are the generators', and each
// piece keeps the prop budget (≤ 16 colours, ≤ 4 ramps, binary alpha).
import { describe, expect, it } from 'vitest';
import { khataRushnyk } from '../../../assets-src/gen/khortytsia/starter-rushnyk/index.ts';
import { tavernRushnyky } from '../../../assets-src/gen/khortytsia/festive-rushnyk/index.ts';
import { windmillWreath } from '../../../assets-src/gen/khortytsia/festive-wreath/index.ts';
import { boatyardRibbons } from '../../../assets-src/gen/velykyi-luh/festive-ribbons/index.ts';
import { ferryWreaths } from '../../../assets-src/gen/velykyi-luh/luh-festive-wreath/index.ts';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';
import { COSMETIC_IDS } from '../../../src/content/monetization.ts';
import {
  GATE_BANNER,
  KHATA_RUSHNYK,
  KHORTYTSIA_COSMETIC_ART,
  TAVERN_RUSHNYKY,
  WINDMILL_WREATHS,
} from '../../../src/content/villages/khortytsia.layout.ts';
import { BOATYARD_RIBBONS, FERRY_WREATHS, LUH_COSMETIC_ART } from '../../../src/content/villages/velykyi-luh.layout.ts';
import type { RgbaImage } from '../../../tools/lib/png.ts';
import { renderGenerator, type FrameImage } from '../../../tools/lib/sprites/atlas.ts';
import { colorStats } from '../../../tools/lib/sprites/contact-sheet.ts';
import { loadGenerators, loadSpritePalettes } from '../../../tools/lib/sprites/load.ts';

const palettes = loadSpritePalettes();
const generators = await loadGenerators();
const TIERS = ['t1', 't2', 't3', 't4', 't5', 't6'] as const;
const cache = new Map<string, Map<string, FrameImage>>();

function framesOf(g: SpriteGenerator): Map<string, FrameImage> {
  const hit = cache.get(g.id);
  if (hit) return hit;
  const problems: string[] = [];
  const out = new Map(renderGenerator(g, palettes.forAtlas(g.atlas), problems).map((f) => [f.name, f]));
  expect(problems).toEqual([]);
  cache.set(g.id, out);
  return out;
}

/** The frame `name` (`<stem>/<anim>/<nn>`) rendered by its generator (the stem's first segment). */
function frame(name: string): FrameImage {
  const id = name.split(/[./@]/)[0] ?? '';
  const g = generators.find((x) => x.id === id);
  if (!g) throw new Error(`no generator ${id}`);
  const f = framesOf(g).get(name);
  if (!f) throw new Error(`no frame ${name}`);
  return f;
}

const pivot = (f: FrameImage): { x: number; y: number } => ({
  x: Math.round(f.anchor.x * f.image.width),
  y: Math.round(f.anchor.y * f.image.height),
});
const alphaAt = (img: RgbaImage, x: number, y: number): number =>
  x < 0 || y < 0 || x >= img.width || y >= img.height ? 0 : (img.data[(y * img.width + x) * 4 + 3] ?? 0);
/** Is the building's px under a part hung `dx` right, `lift` up from its pivot opaque? */
const onBuilding = (building: FrameImage, [dx, lift]: readonly [number, number]): boolean => {
  const p = pivot(building);
  return alphaAt(building.image, p.x + dx, p.y - lift) === 255;
};
const atlasOf = (stem: string): string | undefined =>
  generators.find((g) => g.id === (stem.split('.')[0] ?? ''))?.atlas;

describe('cosmetic art (M8-13)', () => {
  it('every cosmetic has one stem, in the atlas of its land table, with frames', () => {
    const k: Readonly<Record<string, string>> = KHORTYTSIA_COSMETIC_ART;
    const l: Readonly<Record<string, string>> = LUH_COSMETIC_ART;
    for (const id of COSMETIC_IDS) {
      expect(
        [k[id], l[id]].filter((s) => s !== undefined),
        id,
      ).toHaveLength(1);
      const stem = k[id] ?? l[id] ?? '';
      expect(atlasOf(stem), id).toBe(k[id] !== undefined ? 'khortytsia' : 'velykyi-luh');
      expect(frame(`${stem}/idle/00`).image.width, id).toBeGreaterThan(0);
    }
  });

  it('banners swap the Sich banner: its canvas, anchor and 4 wind frames, each frame different', () => {
    const base = frame('banner/idle/00');
    for (const stem of ['festive-banner.starter', 'festive-banner.khortytsia', 'luh-festive-banner']) {
      const seen = new Set<string>();
      for (let n = 0; n < 4; n++) {
        const f = frame(`${stem}/idle/0${String(n)}`);
        expect([f.image.width, f.image.height], stem).toEqual([base.image.width, base.image.height]);
        expect(f.anchor, stem).toEqual(base.anchor);
        seen.add(Buffer.from(f.image.data).toString('base64'));
      }
      expect(seen.size, stem).toBe(4);
      expect(frame(`${stem}/still/00`).anchor, stem).toEqual(base.anchor);
    }
  });

  it("a banner's `still` cloth at GATE_BANNER covers every px of the gate's painted корогва (walls I)", () => {
    for (const [gate, stem] of [
      ['gate', 'festive-banner.starter'],
      ['gate', 'festive-banner.khortytsia'],
      ['luh-gate', 'luh-festive-banner'],
    ] as const) {
      const g = frame(`${gate}/idle/00`);
      const s = frame(`${stem}/still/00`);
      const gp = pivot(g);
      const sp = pivot(s);
      // The painted cloth: right of the 2-px pole from the hoist, 11 × 10 (gate generator `banner(…, 11, 10)`).
      const hoist = { x: gp.x + GATE_BANNER.dx, y: gp.y - GATE_BANNER.lift };
      const bare: string[] = [];
      for (let y = hoist.y; y < hoist.y + 10; y++) {
        for (let x = hoist.x; x < hoist.x + 11; x++) {
          if (alphaAt(g.image, x, y) === 0) continue;
          if (alphaAt(s.image, sp.x + x - hoist.x, sp.y + y - hoist.y) !== 255) bare.push(`${String(x)},${String(y)}`);
        }
      }
      expect(bare, stem).toEqual([]);
    }
  });

  it("the layout's overlay places are the generators' (a redrawn building moves its overlay)", () => {
    expect(KHATA_RUSHNYK).toEqual(khataRushnyk());
    expect(WINDMILL_WREATHS).toEqual(TIERS.map(windmillWreath));
    expect(TAVERN_RUSHNYKY).toEqual(TIERS.map(tavernRushnyky));
    expect(BOATYARD_RIBBONS).toEqual(TIERS.map(boatyardRibbons));
    expect(FERRY_WREATHS).toEqual(TIERS.map(ferryWreaths));
  });

  it("every overlay hangs from a px of its building on every tier (the hook, the knot, the band's corner)", () => {
    const off: string[] = [];
    const check = (building: string, at: readonly [number, number]): void => {
      if (!onBuilding(frame(`${building}/idle/00`), at)) off.push(`${building} ${at.join(',')}`);
    };
    check('khata.t1', [KHATA_RUSHNYK.dx, KHATA_RUSHNYK.lift]);
    TIERS.forEach((t, i) => {
      check(t === 't1' ? 'windmill' : `mill.${t}`, WINDMILL_WREATHS[i] ?? [0, 0]);
      for (const at of TAVERN_RUSHNYKY[i] ?? []) check(`tavern.${t}`, at);
      for (const at of BOATYARD_RIBBONS[i] ?? []) check(`boatyard.${t}`, at);
      for (const at of FERRY_WREATHS[i] ?? []) check(`ferry.${t}`, at);
    });
    expect(off).toEqual([]);
    // Every tier wears something; the ferry's wreaths grow with its gear, the tavern's рушники with its windows.
    for (const table of [TAVERN_RUSHNYKY, BOATYARD_RIBBONS, FERRY_WREATHS]) {
      expect(table).toHaveLength(6);
      for (const tier of table) expect(tier.length).toBeGreaterThan(0);
    }
  });

  it('each piece keeps the prop budget: binary alpha, ≤ 16 colours, ≤ 4 ramps; cloth only (no glow, no shadow)', () => {
    const stems = [...Object.values(KHORTYTSIA_COSMETIC_ART), ...Object.values(LUH_COSMETIC_ART)];
    for (const stem of stems) {
      const g = generators.find((x) => x.id === stem.split('.')[0]);
      if (!g) throw new Error(`no generator for ${stem}`);
      expect(g.layers ?? [], stem).toEqual([]);
      for (const [name, f] of framesOf(g)) {
        if (!name.startsWith(`${stem}/`)) continue;
        for (let i = 3; i < f.image.data.length; i += 4) expect([0, 255], name).toContain(f.image.data[i]);
        const s = colorStats(f.image, palettes.forAtlas(g.atlas));
        expect(s.colors, name).toBeLessThanOrEqual(16);
        expect(s.ramps.length, name).toBeLessThanOrEqual(4);
      }
    }
  });

  it("banners keep to crimson and gold (SPEC §16: the Host's colours, no state symbols)", () => {
    for (const stem of ['festive-banner.starter', 'festive-banner.khortytsia', 'luh-festive-banner']) {
      const g = generators.find((x) => x.id === stem.split('.')[0]);
      const s = colorStats(frame(`${stem}/idle/00`).image, palettes.forAtlas(g?.atlas ?? ''));
      expect([...s.ramps].sort(), stem).toEqual(['crimson', 'gold']);
    }
  });
});
