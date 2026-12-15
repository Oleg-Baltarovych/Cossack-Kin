// The shop's cosmetics (plan M8-13, SPEC §4.2/§16): every cosmetic has a descriptor (`CosmeticArt`) in its land's layout
// with art in that land's atlas; the banners are drop-in swaps of the Sich banner (its canvas, anchor and wind frames)
// and their `still` cloth hides the gate's painted one; an overlay's layout numbers are its generator's, one entry per
// tier of its building, its host the building's own frame on that tier, every hook on an opaque px of what it hangs
// on, a рушник wholly on the wall, and no piece over a lit window (the building's `@emissive` draws over anything at
// night); each piece keeps the prop budget. The tiered hosts have no plot variants: one frame per tier is the facade.
import { describe, expect, it } from 'vitest';
import { tavernRushnyky } from '../../../assets-src/gen/khortytsia/festive-rushnyk/index.ts';
import { windmillWreath } from '../../../assets-src/gen/khortytsia/festive-wreath/index.ts';
import { khataRushnyk } from '../../../assets-src/gen/khortytsia/starter-rushnyk/index.ts';
import type { SpriteGenerator } from '../../../assets-src/gen/lib/types.ts';
import { boatyardRibbons } from '../../../assets-src/gen/velykyi-luh/festive-ribbons/index.ts';
import { ferryWreaths } from '../../../assets-src/gen/velykyi-luh/luh-festive-wreath/index.ts';
import { COSMETIC_IDS } from '../../../src/content/monetization.ts';
import {
  GATE_BANNER,
  isTierSprite,
  KHATA_RUSHNYK,
  KHORTYTSIA_BANNER,
  KHORTYTSIA_COSMETIC_ART,
  KHORTYTSIA_FARM,
  KHORTYTSIA_SICH,
  KHORTYTSIA_SUBURB,
  OVERLAY_Z,
  TAVERN_RUSHNYKY,
  tierCount,
  WINDMILL_WREATHS,
  type CosmeticArt,
  type CosmeticPart,
  type OverlayArt,
  type ZoneScene,
} from '../../../src/content/villages/khortytsia.layout.ts';
import {
  BOATYARD_RIBBONS,
  FERRY_WREATHS,
  LUH_BANNER,
  LUH_COSMETIC_ART,
  LUH_FARM,
  LUH_SICH,
  LUH_SUBURB,
  LUH_WORN,
} from '../../../src/content/villages/velykyi-luh.layout.ts';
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

const generatorOf = (stem: string): SpriteGenerator => {
  const id = stem.split(/[./@]/)[0] ?? '';
  const g = generators.find((x) => x.id === id);
  if (!g) throw new Error(`no generator ${id}`);
  return g;
};
/** The frame `name` (`<stem>/<anim>/<nn>`) rendered by its generator (the stem's first segment), if it has one. */
const maybeFrame = (name: string): FrameImage | undefined => framesOf(generatorOf(name)).get(name);
function frame(name: string): FrameImage {
  const f = maybeFrame(name);
  if (!f) throw new Error(`no frame ${name}`);
  return f;
}
/** Every frame of `stem` (all anims), base layer only. */
const framesOfStem = (stem: string): FrameImage[] =>
  [...framesOf(generatorOf(stem))].filter(([n]) => n.startsWith(`${stem}/`)).map(([, f]) => f);

const pivot = (f: FrameImage): { x: number; y: number } => ({
  x: Math.round(f.anchor.x * f.image.width),
  y: Math.round(f.anchor.y * f.image.height),
});
const alphaAt = (img: RgbaImage, x: number, y: number): number =>
  x < 0 || y < 0 || x >= img.width || y >= img.height ? 0 : (img.data[(y * img.width + x) * 4 + 3] ?? 0);
const atlasOf = (stem: string): string => generatorOf(stem).atlas;

const ART: readonly (readonly [string, CosmeticArt])[] = [
  ...Object.entries(KHORTYTSIA_COSMETIC_ART),
  ...Object.entries(LUH_COSMETIC_ART),
];
/**
 * Every banner a land's world can wear (`*_WORN`: the starter banner in both lands) with the land's own banner stem it
 * swaps (`KHORTYTSIA_BANNER`, `LUH_BANNER`) and the gate whose painted cloth its `still` covers.
 */
interface LandBanner {
  readonly banner: string;
  readonly gate: string;
}
const bannersOf = (land: LandBanner, worn: Readonly<Record<string, CosmeticArt>>) =>
  Object.entries(worn).flatMap(([id, art]) =>
    art.kind === 'banner' ? [[land, `${land.banner} ${id}`, art] as const] : [],
  );
const LAND_BANNERS = [
  ...bannersOf({ banner: KHORTYTSIA_BANNER, gate: 'gate' }, KHORTYTSIA_COSMETIC_ART),
  ...bannersOf({ banner: LUH_BANNER, gate: 'luh-gate' }, LUH_WORN),
];
const OVERLAYS = ART.filter((e): e is [string, OverlayArt] => e[1].kind === 'overlay');
const SCENES: readonly ZoneScene[] = [
  KHORTYTSIA_FARM,
  KHORTYTSIA_SUBURB,
  KHORTYTSIA_SICH,
  LUH_FARM,
  LUH_SUBURB,
  LUH_SICH,
];

/** The opaque px of `part`'s frames (every anim frame) in its host frame's coordinates. */
function partPixels(host: FrameImage, part: CosmeticPart): { x: number; y: number; row: number }[] {
  const hp = pivot(host);
  const out: { x: number; y: number; row: number }[] = [];
  for (const f of framesOfStem(part.sprite)) {
    const ap = pivot(f);
    for (let y = 0; y < f.image.height; y++) {
      for (let x = 0; x < f.image.width; x++) {
        if (alphaAt(f.image, x, y) === 0) continue;
        out.push({ x: hp.x + (part.dx ?? 0) + x - ap.x, y: hp.y - (part.lift ?? 0) + y - ap.y, row: y - ap.y });
      }
    }
  }
  return out;
}

describe('cosmetic art (M8-13)', () => {
  it('every cosmetic has one descriptor, in the atlas of its land table, with frames', () => {
    const k: Readonly<Record<string, CosmeticArt>> = KHORTYTSIA_COSMETIC_ART;
    const l: Readonly<Record<string, CosmeticArt>> = LUH_COSMETIC_ART;
    for (const id of COSMETIC_IDS) {
      const found = [k[id], l[id]].filter((a) => a !== undefined);
      expect(found, id).toHaveLength(1);
      const art = found[0];
      if (!art) continue;
      expect(atlasOf(art.stem), id).toBe(k[id] !== undefined ? 'khortytsia' : 'velykyi-luh');
      expect(art.shadow, id).toBe(false);
      const sprites = art.kind === 'banner' ? [art.stem] : art.tiers.flatMap((t) => t.parts.map((p) => p.sprite));
      for (const s of sprites) expect(maybeFrame(`${s}/idle/00`), `${id} ${s}`).toBeDefined();
    }
  });

  it("banners swap each land's Sich banner: its canvas, anchor and 4 wind frames, each frame different", () => {
    for (const [land, id, art] of LAND_BANNERS) {
      const base = frame(`${land.banner}/idle/00`);
      const seen = new Set<string>();
      for (let n = 0; n < 4; n++) {
        const f = frame(`${art.stem}/idle/0${String(n)}`);
        expect([f.image.width, f.image.height], id).toEqual([base.image.width, base.image.height]);
        expect(f.anchor, id).toEqual(base.anchor);
        seen.add(Buffer.from(f.image.data).toString('base64'));
      }
      expect(seen.size, id).toBe(4);
      expect(art.animate, id).toEqual({ kind: 'cycle', frames: 4, fps: 'wind' });
      expect(frame(`${art.stem}/${art.still.anim}/00`).anchor, id).toEqual(base.anchor);
      expect([art.still.part.dx, art.still.part.lift], id).toEqual([GATE_BANNER.dx, GATE_BANNER.lift]);
    }
  });

  it("a banner's `still` cloth at walls I covers every px of the gate's painted корогва", () => {
    for (const [land, id, art] of LAND_BANNERS) {
      const g = frame(`${land.gate}/idle/00`);
      const s = frame(`${art.stem}/still/00`);
      const gp = pivot(g);
      const sp = pivot(s);
      // The painted cloth: right of the 2-px pole from the hoist, 11 × 10 (gate generator `banner(…, 11, 10)`).
      const hoist = { x: gp.x + (art.still.part.dx ?? 0), y: gp.y - (art.still.part.lift ?? 0) };
      const bare: string[] = [];
      for (let y = hoist.y; y < hoist.y + 10; y++) {
        for (let x = hoist.x; x < hoist.x + 11; x++) {
          if (alphaAt(g.image, x, y) === 0) continue;
          if (alphaAt(s.image, sp.x + x - hoist.x, sp.y + y - hoist.y) !== 255) bare.push(`${String(x)},${String(y)}`);
        }
      }
      expect(bare, id).toEqual([]);
    }
  });

  it("the layout's overlay places are the generators' (a redrawn building moves its overlay)", () => {
    expect(KHATA_RUSHNYK).toEqual(khataRushnyk());
    expect(WINDMILL_WREATHS).toEqual(TIERS.map(windmillWreath));
    expect(TAVERN_RUSHNYKY).toEqual(TIERS.map(tavernRushnyky));
    expect(BOATYARD_RIBBONS).toEqual(TIERS.map(boatyardRibbons));
    expect(FERRY_WREATHS).toEqual(TIERS.map(ferryWreaths));
    for (const table of [WINDMILL_WREATHS, TAVERN_RUSHNYKY, BOATYARD_RIBBONS, FERRY_WREATHS])
      expect(table).toHaveLength(tierCount('windmill'));
  });

  it('an overlay has one entry per tier of its building, its host the frame at the building pivot on that tier', () => {
    for (const [id, art] of OVERLAYS) {
      expect(art.z, id).toBe(OVERLAY_Z);
      if (art.on === 'household') {
        // The farmstead's khata: a plain prop at the same place in both lands' farms.
        expect(
          art.tiers.map((t) => t.host),
          id,
        ).toEqual(['khata.t1']);
        for (const farm of [KHORTYTSIA_FARM, LUH_FARM])
          expect(
            farm.props.some((p) => !isTierSprite(p) && p.sprite === 'khata.t1' && p.x === 112),
            id,
          ).toBe(true);
        continue;
      }
      expect(art.tiers, id).toHaveLength(tierCount(art.on));
      const building = SCENES.flatMap((s) => s.props).find((p) => isTierSprite(p) && p.building === art.on);
      if (!building || !isTierSprite(building)) throw new Error(`${id}: no building ${art.on}`);
      art.tiers.forEach((t, i) => {
        const look = building.tiers[i];
        const parts = look && 'parts' in look ? look.parts : [];
        expect(
          parts.some((p) => p.sprite === t.host && (p.dx ?? 0) === 0 && (p.dground ?? 0) === 0),
          `${id} tier ${String(i + 1)}`,
        ).toBe(true);
        // Every tier wears something; every part is still, or cycles at the wind's rate like its descriptor says.
        expect(t.parts.length, `${id} tier ${String(i + 1)}`).toBeGreaterThan(0);
        for (const p of t.parts) expect(p.shadow).toBe(false);
      });
    }
  });

  it('every overlay hangs from an opaque px of what it hangs on: the host frame, or the stake the tier brings', () => {
    const off: string[] = [];
    for (const [id, art] of OVERLAYS) {
      art.tiers.forEach((t, i) => {
        const host = frame(`${t.host}/idle/00`);
        for (const p of t.parts) {
          const at = `${id} tier ${String(i + 1)} ${p.sprite} ${String(p.dx)},${String(p.lift)}`;
          if (p.on === 'ground') {
            if ((p.lift ?? 0) !== 0 || (p.dground ?? 0) !== 0) off.push(`${at}: not on the ground`);
            continue;
          }
          if (p.on === 'host') {
            const hp = pivot(host);
            if (alphaAt(host.image, hp.x + (p.dx ?? 0), hp.y - (p.lift ?? 0)) !== 255) off.push(at);
            continue;
          }
          const stake = t.parts.find((s) => s.on === 'ground' && s.dx === p.dx);
          if (!stake) {
            off.push(`${at}: no stake`);
            continue;
          }
          const sf = frame(`${stake.sprite}/idle/00`);
          const sp = pivot(sf);
          if (alphaAt(sf.image, sp.x, sp.y - (p.lift ?? 0)) !== 255) off.push(`${at}: off its stake`);
        }
      });
    }
    expect(off).toEqual([]);
  });

  it('no piece lies over a lit window, and a рушник lies wholly on the wall (every frame, every tier)', () => {
    const lit: string[] = [];
    const bare: string[] = [];
    for (const [id, art] of OVERLAYS) {
      art.tiers.forEach((t, i) => {
        const host = frame(`${t.host}/idle/00`);
        const glow = maybeFrame(`${t.host}@emissive/idle/00`);
        for (const p of t.parts) {
          if (p.on === 'ground') continue;
          const at = `${id} tier ${String(i + 1)} ${p.sprite} ${String(p.dx)},${String(p.lift)}`;
          for (const px of partPixels(host, p)) {
            if (glow && alphaAt(glow.image, px.x, px.y) !== 0) lit.push(`${at} (${String(px.x)},${String(px.y)})`);
            if (art.anchor === 'band' && alphaAt(host.image, px.x, px.y) !== 255)
              bare.push(`${at} (${String(px.x)},${String(px.y)})`);
          }
        }
      });
    }
    expect(lit).toEqual([]);
    expect(bare).toEqual([]);
  });

  it('each piece keeps the prop budget: binary alpha, ≤ 16 colours, ≤ 4 ramps; no shadow; a glow only a рушник’s spill', () => {
    const stems = new Set(
      ART.flatMap(([, a]) => (a.kind === 'banner' ? [a.stem] : a.tiers.flatMap((t) => t.parts.map((p) => p.sprite)))),
    );
    for (const stem of stems) {
      const g = generatorOf(stem);
      const rushnyk = g.id === 'starter-rushnyk' || g.id === 'festive-rushnyk';
      expect(g.layers ?? [], stem).toEqual(rushnyk ? ['emissive'] : []);
      for (const [name, f] of framesOf(g)) {
        if (!name.startsWith(`${stem}/`) && !name.startsWith(`${stem}@`)) continue;
        for (let i = 3; i < f.image.data.length; i += 4) expect([0, 255], name).toContain(f.image.data[i]);
        const s = colorStats(f.image, palettes.forAtlas(g.atlas));
        expect(s.colors, name).toBeLessThanOrEqual(16);
        expect(s.ramps.length, name).toBeLessThanOrEqual(4);
        // The spill is crimson only, and only on a window's рушник.
        if (name.includes('@emissive')) expect(s.ramps, name).toEqual(stem.endsWith('.door') ? [] : ['crimson']);
      }
    }
  });

  it("banners keep to the Host's colours (SPEC §16): crimson and gold, the streamer's white", () => {
    for (const [id, art] of ART) {
      if (art.kind !== 'banner') continue;
      const pal = palettes.forAtlas(atlasOf(art.stem));
      const streamer = art.stem !== 'festive-banner.starter';
      for (const f of framesOfStem(art.stem)) {
        const s = colorStats(f.image, pal);
        expect([...s.ramps].sort(), id).toEqual(streamer ? ['crimson', 'gold', 'plaster'] : ['crimson', 'gold']);
      }
    }
  });
});
