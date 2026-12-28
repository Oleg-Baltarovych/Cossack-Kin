// The seasons on the scene (M6-14): which sheets a season asks for, which frame a summer frame becomes, and what the
// season changes around it. Pure parts and the Pixi textures of the wardrobe (no renderer).
import { existsSync } from 'node:fs';
import { Container, Rectangle, Sprite, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_WORLD } from '../../../src/content/villages/velykyi-luh.layout.ts';
import { SMOKE } from '../../../src/render/atmosphere/config.ts';
import {
  createWardrobe,
  groundLight,
  loadSeason,
  SEASON_LOOKS,
  seasonScene,
  seasonSheets,
  shadowLevel,
  type SeasonSheets,
} from '../../../src/render/season.ts';
import { nodeOpen } from '../../../src/render/agents/sim.ts';
import { DEFAULT_SCENE, plotShown, type SceneState } from '../../../src/render/scene.ts';
import type { PlotVariants, VisualTiers } from '../../../src/core/selectors.ts';
import { dayCycle } from '../../../src/render/atmosphere/dayCycle.ts';

const winter = SEASON_LOOKS.winter;
if (!winter?.smoke) throw new Error('winter has a look and its own smoke');
const winterSmoke = winter.smoke;

const texture = (label: string, w = 8, h = 8): Texture =>
  new Texture({ label, source: new TextureSource({ width: 64, height: 64 }), frame: new Rectangle(4, 6, w, h) });
const sheet = (names: readonly string[]): SeasonSheets => ({
  look: winter,
  frames: new Map(names.map((n) => [n, texture(n)])),
  luts: {},
  release: () => undefined,
});

describe('season sheets', () => {
  it('summer asks for none, winter for its land’s, land 2 for both', () => {
    expect(seasonSheets('summer', 'khortytsia')).toEqual([]);
    expect(seasonSheets('winter', 'khortytsia')).toEqual(['khortytsia-winter']);
    expect(seasonSheets('winter', 'velykyi-luh')).toEqual(['khortytsia-winter', 'velykyi-luh-winter']);
  });

  it('every season with a look has its sheet drawn for both lands', () => {
    for (const season of ['autumn', 'winter', 'spring'] as const) {
      const sheets = seasonSheets(season, 'velykyi-luh');
      expect(sheets).toEqual([`khortytsia-${season}`, `velykyi-luh-${season}`]);
      for (const sheet of sheets) expect(existsSync(`assets-src/gen/${sheet}/index.ts`), sheet).toBe(true);
    }
  });

  const golden = new Uint8Array([1, 2, 3, 255]);
  const lut = (): Promise<Uint8Array> => Promise.resolve(golden);

  it('summer loads nothing at all', async () => {
    const load = vi.fn();
    const noLut = vi.fn();
    expect(await loadSeason('summer', 'khortytsia', { load, release: vi.fn(), lut: noLut })).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(noLut).not.toHaveBeenCalled();
  });

  it('a sheet that fails to load means summer, and the one that did load is let go', async () => {
    const release = vi.fn();
    const load = (url: string): Promise<{ textures: Record<string, Texture> }> =>
      url.includes('velykyi-luh') ? Promise.reject(new Error('404')) : Promise.resolve({ textures: {} });
    expect(await loadSeason('winter', 'velykyi-luh', { load, release, lut })).toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
    expect(release.mock.calls[0]?.[0]).toEqual([expect.stringContaining('khortytsia-winter.json')]);
  });

  it('winter brings its golden hour’s LUT; one that does not come costs only itself', async () => {
    const load = (): Promise<{ textures: Record<string, Texture> }> =>
      Promise.resolve({ textures: { 'winter-a/idle/00': texture('x') } });
    const asked: string[] = [];
    const ask = (file: string): Promise<Uint8Array> => {
      asked.push(file);
      return lut();
    };
    expect((await loadSeason('winter', 'khortytsia', { load, release: vi.fn(), lut: ask }))?.luts).toEqual({ golden });
    expect(asked).toEqual(['1930-winter.png']);
    const missing = (): Promise<Uint8Array> => Promise.reject(new Error('404'));
    const worn = await loadSeason('winter', 'khortytsia', { load, release: vi.fn(), lut: missing });
    expect(worn?.luts).toEqual({});
    expect([...(worn?.frames.keys() ?? [])]).toEqual(['winter-a/idle/00']);
  });

  it('gives the frames of every sheet, and lets all of them go once', async () => {
    const release = vi.fn();
    const load = (url: string): Promise<{ textures: Record<string, Texture> }> =>
      Promise.resolve({ textures: { [url.includes('luh') ? 'winter-b/idle/00' : 'winter-a/idle/00']: texture('x') } });
    const loaded = await loadSeason('winter', 'velykyi-luh', { load, release, lut });
    expect([...(loaded?.frames.keys() ?? [])].sort()).toEqual(['winter-a/idle/00', 'winter-b/idle/00']);
    loaded?.release();
    expect(release).toHaveBeenCalledTimes(1);
    expect(release.mock.calls[0]?.[0]).toHaveLength(2);
  });
});

describe('the wardrobe', () => {
  const base = new Map(
    [
      'khata.t1/idle/00',
      'khata.t1@shadow/idle/00',
      'mallows/idle/00',
      'mallows@shadow/idle/00',
      'protoka.mid/idle/01',
    ].map((n) => [n, texture(n)]),
  );
  base.set('divchyna.a/walk/03', texture('girl', 8));
  base.set('selianka.b/walk/03', texture('woman', 10));
  const worn = (
    name: string,
    frames: readonly string[] | null,
  ): { shown: Texture; source: TextureSource | undefined } => {
    const w = createWardrobe(base);
    const shown = w.find(name);
    if (!shown) throw new Error(name);
    const s = frames && sheet(frames);
    w.dress(s, []);
    return { shown, source: s?.frames.get(`winter-${name}`)?.source };
  };

  it('a texture handed out before the season turns shows the season’s frame after, and summer’s again', () => {
    const w = createWardrobe(base);
    const khata = w.find('khata.t1/idle/00');
    const s = sheet(['winter-khata.t1/idle/00']);
    w.dress(s, []);
    expect(khata?.source).toBe(s.frames.get('winter-khata.t1/idle/00')?.source);
    w.dress(null, []);
    expect(khata?.source).toBe(base.get('khata.t1/idle/00')?.source);
    expect(khata?.frame.x).toBe(4);
  });

  it('a texture asked for after the season turned is dressed too', () => {
    const w = createWardrobe(base);
    const s = sheet(['winter-khata.t1/idle/00']);
    w.dress(s, []);
    expect(w.find('khata.t1/idle/00')?.source).toBe(s.frames.get('winter-khata.t1/idle/00')?.source);
  });

  it('a sprite that keeps its texture is drawn at the season’s size, however deep it stands; nothing listens', () => {
    const w = createWardrobe(base);
    const girl = w.find('divchyna.a/walk/03');
    if (!girl) throw new Error('no girl');
    const root = new Container();
    const sprite = new Sprite(girl);
    root.addChild(new Container()).addChild(sprite);
    expect(sprite.getLocalBounds().width).toBe(8);
    w.dress(sheet([]), [root]);
    expect(sprite.texture).toBe(girl);
    expect(sprite.getLocalBounds().width).toBe(10);
    expect(girl.listenerCount('update')).toBe(0);
  });

  it('a frame without a winter one keeps the summer look; the base atlas is never touched', () => {
    const { shown } = worn('khata.t1@shadow/idle/00', ['winter-khata.t1/idle/00']);
    expect(shown.source).toBe(base.get('khata.t1@shadow/idle/00')?.source);
    expect(base.get('khata.t1/idle/00')?.label).toBe('khata.t1/idle/00');
  });

  it('summer’s flowers show nothing, their shadow neither, and keep their size', () => {
    for (const n of ['mallows/idle/00', 'mallows@shadow/idle/00']) {
      const { shown } = worn(n, []);
      expect(shown.source).toBe(Texture.EMPTY.source);
      expect([shown.width, shown.height]).toEqual([8, 8]);
    }
  });

  it('a girl in a flower wreath is drawn as a woman in a headscarf, at that frame’s size', () => {
    const { shown } = worn('divchyna.a/walk/03', []);
    expect(shown.source).toBe(base.get('selianka.b/walk/03')?.source);
    expect(shown.width).toBe(10);
  });

  it('snow to lie over a tile with water: only in the season, by the tile’s name whatever its water frame', () => {
    const w = createWardrobe(base);
    expect(w.over('protoka.mid/idle/01')).toBeNull();
    const s = sheet(['winter-over-protoka.mid/idle/00', 'winter-protoka.mid/idle/01']);
    w.dress(s, []);
    expect(w.over('protoka.mid/idle/01')?.source).toBe(s.frames.get('winter-over-protoka.mid/idle/00')?.source);
    // Its water keeps the summer frame even if another land's sheet has a frozen one.
    expect(w.find('protoka.mid/idle/01')?.source).toBe(base.get('protoka.mid/idle/01')?.source);
  });

  it('an unknown frame is null', () => {
    expect(createWardrobe(base).find('nope/idle/00')).toBeNull();
  });
});

describe('what a season hides and closes', () => {
  const worlds = [KHORTYTSIA_WORLD, LUH_WORLD];
  const looks = Object.entries(SEASON_LOOKS);

  it('only things that stand in a world', () => {
    const stems = new Set<string>(worlds.flatMap((w) => [...w.props, ...w.foreground].map((p) => p.sprite)));
    expect(looks.map(([season]) => season).sort()).toEqual(['autumn', 'spring', 'winter']);
    for (const [season, look] of looks)
      expect(
        [...look.hidden].filter((s) => !stems.has(s)),
        season,
      ).toEqual([]);
  });

  it('no reaping in autumn or spring, but the garden is worked, and the bees’ keeper goes on', () => {
    const tiers = Object.fromEntries(
      worlds.flatMap((w) => w.paths.nodes.flatMap((n) => (n.building ? [[n.building, 6]] : []))),
    ) as VisualTiers;
    for (const season of ['autumn', 'spring'] as const) {
      const open = (building: string): boolean[] =>
        worlds
          .flatMap((w) => w.paths.nodes)
          .filter((n) => n.building === building && n.kind === 'work')
          .map((n) => nodeOpen({ minutes: 780, tiers, closed: SEASON_LOOKS[season]?.closed }, n));
      expect(open('field').length).toBeGreaterThan(0);
      expect(open('field')).not.toContain(true);
      expect(open('hayfield')).not.toContain(true);
      expect(open('garden')).toContain(true);
      expect(open('apiary')).toContain(true);
    }
  });

  it('spring: no ripe wheat, sunflowers, mallows or pumpkins, and the stork is on its nest whatever the seed drew', () => {
    const spring = SEASON_LOOKS.spring;
    for (const s of ['pumpkins', 'plant.sunflowers', 'mallows', 'sheaves']) expect(spring?.hidden.has(s), s).toBe(true);
    const nests = KHORTYTSIA_WORLD.props.filter((p) => p.sprite === 'stork-nest');
    expect(nests.length).toBeGreaterThan(0);
    const all = { ...spring?.variants } as PlotVariants;
    const tiers = { windmill: 1 } as VisualTiers;
    expect(nests.some((p) => plotShown(p.plot, tiers, all))).toBe(true);
  });
});

describe('the scene a season shows', () => {
  const spring = SEASON_LOOKS.spring ?? null;
  const seeded = (windmill: number): SceneState => ({
    ...DEFAULT_SCENE,
    variants: { windmill, garden: 2, potter: 1 } as Partial<PlotVariants> as PlotVariants,
  });

  it('spring puts the nest at the mill whatever the seed drew there, and leaves the other plots alone', () => {
    for (const drawn of [0, 1, 2]) {
      const from = seeded(drawn);
      expect(seasonScene(spring, from)).toEqual({ ...from, variants: { ...from.variants, windmill: 1 } });
      expect(from.variants?.windmill).toBe(drawn);
    }
  });

  it('is one object per scene (the tap order is kept by it), another one for another scene', () => {
    const from = seeded(0);
    expect(seasonScene(spring, from)).toBe(seasonScene(spring, from));
    expect(seasonScene(spring, seeded(2))).not.toBe(seasonScene(spring, from));
  });

  it('is the scene itself in the other seasons, and where no plot has a variant', () => {
    const from = seeded(0);
    for (const look of [null, SEASON_LOOKS.autumn ?? null, winter]) expect(seasonScene(look, from)).toBe(from);
    const none: SceneState = { ...DEFAULT_SCENE, variants: null };
    expect(seasonScene(spring, none)).toBe(none);
  });
});

describe('the winter look', () => {
  it('the ground is dimmed at night, half at dusk, not at all by day', () => {
    const at = (h: number): number => groundLight(winter, dayCycle(h * 60));
    expect(at(13)).toBe(0xffffff);
    expect(at(23)).toBe(0xbdc0c9);
    const dusk = at(21);
    expect(dusk).toBeGreaterThan(0xbdc0c9);
  });

  it('at golden hour the ground is held back in blue, under winter’s own LUT; day flows into it', () => {
    const at = (minutes: number): number[] => {
      const tint = groundLight(winter, dayCycle(minutes));
      return [tint >> 16, (tint >> 8) & 0xff, tint & 0xff];
    };
    const [r = 0, g = 0, b = 0] = at(19.5 * 60);
    expect(b).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(r);
    expect(r).toBeLessThan(0xf0);
    // No jump anywhere in the day: each channel moves by a few steps a minute at most.
    for (let m = 1; m < 24 * 60; m++) {
      const before = at(m - 1);
      at(m).forEach((c, i) => {
        expect(Math.abs(c - (before[i] ?? 0)), `minute ${String(m)}`).toBeLessThanOrEqual(8);
      });
    }
  });

  it('shadows: soft in clear winter, softer in snowfall; fog softens them by its share', () => {
    const mix = { clear: 0, rain: 0, fog: 0, snow: 0 };
    expect(shadowLevel({ ...mix, clear: 1 }, null)).toBe(1);
    expect(shadowLevel({ ...mix, clear: 1 }, winter)).toBeCloseTo(0.6);
    expect(shadowLevel({ ...mix, snow: 1 }, winter)).toBeCloseTo(0.27);
    expect(shadowLevel({ ...mix, fog: 1 }, null)).toBeCloseTo(0.6);
    expect(shadowLevel({ ...mix, clear: 0.5, fog: 0.5 }, null)).toBeCloseTo(0.8);
  });

  it('more smoke, inside the particle budget with every chimney lit on the high tier', () => {
    expect(winterSmoke.rise).toBeGreaterThan(SMOKE.rise);
    for (const world of [KHORTYTSIA_WORLD, LUH_WORLD]) {
      const buildings = new Set(world.props.flatMap((p) => (p.plot ? [p.plot.building] : [])));
      const lit = Math.max(
        ...[1, 2, 3, 4, 5, 6].map((t) => {
          // Every building of the land at this visual tier (`?state=tiers`).
          const tiers = Object.fromEntries([...buildings].map((b) => [b, t])) as VisualTiers;
          return world.props.filter((p) => p.smoke && plotShown(p.plot, tiers, null)).length;
        }),
      );
      expect(lit).toBeGreaterThan(1);
      const fires = 2 * 10;
      const dust = 40;
      expect(lit * winterSmoke.puffs.high + fires + dust).toBeLessThanOrEqual(300);
    }
  });
});
