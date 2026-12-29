// M8-14: the scene's conditional pieces — cosmetics placed only from their `CosmeticArt` descriptors, the fair day's
// garlands from the layout's tier table — and when each one shows.
import { describe, expect, it } from 'vitest';
import {
  GATE_BANNER,
  KHATA_RUSHNYK,
  KHORTYTSIA_BANNER,
  KHORTYTSIA_COSMETIC_ART,
  KHORTYTSIA_WORLD,
  OVERLAY_Z,
  WINDMILL_WREATHS,
  type WorldLayout,
} from '../../../src/content/villages/khortytsia.layout.ts';
import { LUH_BANNER, LUH_WORLD, LUH_WORN } from '../../../src/content/villages/velykyi-luh.layout.ts';
import { TIER_LEVELS } from '../../../src/content/economy.ts';
import { BUILDING_IDS, landOf } from '../../../src/content/lands.ts';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import { bannerSwapped, pieceShown, propSwappedOut, worldPieces, type ScenePiece } from '../../../src/render/pieces.ts';
import type { VisualTiers } from '../../../src/core/selectors.ts';

const L1 = worldPieces(KHORTYTSIA_WORLD, KHORTYTSIA_COSMETIC_ART, KHORTYTSIA_BANNER);
const L2 = worldPieces(LUH_WORLD, LUH_WORN, LUH_BANNER);
const tierOf = (layout: WorldLayout, building: string) => {
  const t = layout.tierSprites.find((x) => x.building === building);
  if (!t) throw new Error(building);
  return t;
};
const worn = (w: ReturnType<typeof worldPieces>, id: string): ScenePiece[] =>
  w.pieces.filter((p) => p.when.kind === 'worn' && p.when.id === id);
/** Every building of every land and the Sich at tier `n`. */
function allAt(n: number): VisualTiers {
  const out: Record<string, number> = {};
  for (const id of [...BUILDING_IDS, ...SICH_BUILDING_IDS]) out[id] = n;
  // Every farm id of every land and every Sich id was written above.
  return out as VisualTiers;
}

describe('worldPieces (M8-14)', () => {
  it("names each land's own Sich banner as the one a banner cosmetic swaps", () => {
    expect(L1.banner).toBe('banner');
    expect(L2.banner).toBe('luh-banner');
    expect([...L1.bannerIds].sort()).toEqual(['khortytsia.banner', 'starter.banner']);
    expect([...L2.bannerIds].sort()).toEqual(['starter.banner', 'velykyi-luh.banner']);
  });

  it('a banner hangs its stem wherever the land banner hangs, same place, plot and draw order', () => {
    for (const [w, layout, id, stem] of [
      [L1, KHORTYTSIA_WORLD, 'khortytsia.banner', 'festive-banner.khortytsia'],
      [L2, LUH_WORLD, 'starter.banner', 'festive-banner.starter'],
      [L2, LUH_WORLD, 'velykyi-luh.banner', 'luh-festive-banner'],
    ] as const) {
      const bases = layout.props.filter((p) => p.sprite === w.banner);
      expect(bases.length).toBeGreaterThan(0);
      const hung = worn(w, id).filter((p) => p.anim === 'idle');
      expect(hung.map((p) => [p.prop.sprite, p.prop.x, p.prop.ground, p.prop.lift, p.prop.plot])).toEqual(
        bases.map((b) => [stem, b.x, b.ground, b.lift, b.plot]),
      );
      for (const p of hung) expect(p.z).toBe(0.5);
    }
  });

  it("lays the banner's still cloth over the gate's painted one at walls I only", () => {
    const walls = tierOf(KHORTYTSIA_WORLD, 'walls');
    const still = worn(L1, 'khortytsia.banner').filter((p) => p.anim === 'still');
    expect(still).toHaveLength(1);
    expect(still[0]?.prop).toMatchObject({
      sprite: 'festive-banner.khortytsia',
      x: walls.x + GATE_BANNER.dx,
      ground: walls.ground,
      lift: GATE_BANNER.lift,
      plot: { building: 'walls', from: 1, until: 2 },
    });
  });

  it("in land 2 the starter banner's still cloth lies where the land's own set lays it, on the island gate", () => {
    const walls = tierOf(LUH_WORLD, 'walls');
    for (const id of ['starter.banner', 'velykyi-luh.banner'] as const) {
      const still = worn(L2, id).filter((p) => p.anim === 'still');
      expect(still.map((p) => [p.prop.x, p.prop.ground, p.prop.lift, p.prop.plot])).toEqual([
        [walls.x + GATE_BANNER.dx, walls.ground, GATE_BANNER.lift, { building: 'walls', from: 1, until: 2 }],
      ]);
    }
  });

  it('an overlay follows its host by tier: each tier its parts at the building pivot, at OVERLAY_Z', () => {
    const mill = tierOf(KHORTYTSIA_WORLD, 'windmill');
    const wreaths = worn(L1, 'khortytsia.windmill');
    expect(wreaths).toHaveLength(TIER_LEVELS.farm.length);
    wreaths.forEach((p, i) => {
      const [dx, lift] = WINDMILL_WREATHS[i] ?? [NaN, NaN];
      expect(p.prop).toMatchObject({ sprite: 'festive-wreath', x: mill.x + dx, ground: mill.ground, lift });
      expect(p.prop.plot).toEqual(
        i + 1 < TIER_LEVELS.farm.length
          ? { building: 'windmill', from: i + 1, until: i + 2 }
          : { building: 'windmill', from: i + 1 },
      );
      expect(p.z).toBe(OVERLAY_Z);
    });
  });

  it("hangs the starter рушник on the farmstead's khata in both lands", () => {
    for (const [w, layout] of [
      [L1, KHORTYTSIA_WORLD],
      [L2, LUH_WORLD],
    ] as const) {
      const khata = layout.props.find((p) => p.sprite === 'khata.t1' && p.plot === undefined);
      const [r, ...rest] = worn(w, 'starter.rushnyk');
      expect(rest).toEqual([]);
      expect(r?.prop).toMatchObject({
        sprite: 'starter-rushnyk',
        x: (khata?.x ?? NaN) + KHATA_RUSHNYK.dx,
        ground: khata?.ground,
        lift: KHATA_RUSHNYK.lift,
      });
      expect(r?.prop.plot).toBeUndefined();
    }
  });

  it("shows only the land's own set and the starter set", () => {
    const ids = (w: ReturnType<typeof worldPieces>) =>
      [...new Set(w.pieces.flatMap((p) => (p.when.kind === 'worn' ? [p.when.id] : [])))].sort();
    expect(ids(L1)).toEqual([
      'khortytsia.banner',
      'khortytsia.tavern',
      'khortytsia.windmill',
      'starter.banner',
      'starter.rushnyk',
    ]);
    expect(ids(L2)).toEqual([
      'starter.banner',
      'starter.rushnyk',
      'velykyi-luh.banner',
      'velykyi-luh.boatyard',
      'velykyi-luh.ferry',
    ]);
  });

  it("strings one garland per tier of the land's fair building for the fair day", () => {
    for (const [w, building] of [
      [L1, 'fair'],
      [L2, 'fishmarket'],
    ] as const) {
      const g = w.pieces.filter((p) => p.when.kind === 'fair');
      expect(g.map((p) => p.prop.plot?.from)).toEqual([1, 2, 3, 4, 5, 6]);
      for (const p of g) expect(p.prop.plot?.building).toBe(building);
    }
  });
});

describe('pieceShown (M8-14)', () => {
  const [wreath1] = worn(L1, 'khortytsia.windmill');
  const [garland1] = L1.pieces.filter((p) => p.when.kind === 'fair');

  it('a cosmetic shows only while worn and its tier stands; nothing without a game', () => {
    if (!wreath1) throw new Error('no wreath');
    expect(pieceShown(wreath1, { tiers: allAt(1), variants: null, worn: ['khortytsia.windmill'] })).toBe(true);
    expect(pieceShown(wreath1, { tiers: allAt(2), variants: null, worn: ['khortytsia.windmill'] })).toBe(false);
    expect(pieceShown(wreath1, { tiers: allAt(1), variants: null, worn: ['khortytsia.tavern'] })).toBe(false);
    expect(pieceShown(wreath1, { tiers: null, variants: null })).toBe(false);
  });

  it('a garland shows only while the fair runs and the fair stands at its tier', () => {
    if (!garland1) throw new Error('no garland');
    expect(pieceShown(garland1, { tiers: allAt(1), variants: null, fair: true })).toBe(true);
    expect(pieceShown(garland1, { tiers: allAt(1), variants: null, fair: false })).toBe(false);
    expect(pieceShown(garland1, { tiers: allAt(0), variants: null, fair: true })).toBe(false);
    expect(pieceShown(garland1, { tiers: null, variants: null })).toBe(false);
  });
});

describe('the pennant of the deal of the day (M6-15)', () => {
  const deals = (w: ReturnType<typeof worldPieces>) => w.pieces.filter((p) => p.when.kind === 'deal');

  it('one for every farm building of the land, by its yard and in no other’s, all four frames in the wind', () => {
    for (const [w, layout, ids] of [
      [L1, KHORTYTSIA_WORLD, landOf('khortytsia').buildings],
      [L2, LUH_WORLD, landOf('velykyi-luh').buildings],
    ] as const) {
      const standing = deals(w);
      const all: readonly { readonly id: string }[] = ids;
      expect(standing.map((p) => p.prop.plot?.building).sort()).toEqual(all.map((b) => b.id).sort());
      for (const { prop, when } of standing) {
        expect(prop.sprite).toBe('deal-pennant');
        expect(prop.animate).toEqual({ kind: 'cycle', frames: 4, fps: 'wind' });
        const building = when.kind === 'deal' ? when.building : '';
        const site = tierOf(layout, building);
        expect(Math.abs(prop.x - site.x)).toBeLessThanOrEqual(94);
        expect(prop.ground).toBeGreaterThan(site.ground);
        expect(prop.ground - site.ground).toBeLessThanOrEqual(5);
      }
    }
  });

  it('it stands on the day’s building alone, once that is built; never without a deal or a game', () => {
    const shown = (deal: 'smithy' | null | undefined, tier: number): string[] =>
      L1.pieces
        .filter((p) => p.when.kind === 'deal')
        .filter((p) => pieceShown(p, { tiers: allAt(tier), variants: null, ...(deal === undefined ? {} : { deal }) }))
        .map((p) => p.prop.plot?.building ?? '');
    expect(shown('smithy', 1)).toEqual(['smithy']);
    expect(shown('smithy', 6)).toEqual(['smithy']);
    expect(shown('smithy', 0)).toEqual([]);
    expect(shown(null, 1)).toEqual([]);
    expect(shown(undefined, 1)).toEqual([]);
  });
});

describe('the land banner steps aside for a worn banner (M8-14)', () => {
  it('bannerSwapped: only a banner cosmetic of this world swaps it', () => {
    expect(bannerSwapped(L1, ['starter.banner'])).toBe(true);
    expect(bannerSwapped(L1, ['khortytsia.banner', 'starter.rushnyk'])).toBe(true);
    expect(bannerSwapped(L1, ['khortytsia.windmill'])).toBe(false);
    expect(bannerSwapped(L2, ['velykyi-luh.banner'])).toBe(true);
    expect(bannerSwapped(L2, ['starter.banner'])).toBe(true);
    // Land 1's banner is not worn in land 2 (not in its world).
    expect(bannerSwapped(L2, ['khortytsia.banner'])).toBe(false);
    expect(bannerSwapped(L1, undefined)).toBe(false);
    expect(bannerSwapped(L1, [])).toBe(false);
  });

  it('propSwappedOut hides only the land banner, and only while swapped', () => {
    expect(propSwappedOut(L1, true, 'banner')).toBe(true);
    expect(propSwappedOut(L1, false, 'banner')).toBe(false);
    expect(propSwappedOut(L2, true, 'luh-banner')).toBe(true);
    // Another land's banner stem, the gate, the windmill: never.
    expect(propSwappedOut(L2, true, 'banner')).toBe(false);
    expect(propSwappedOut(L1, true, 'gate')).toBe(false);
    expect(propSwappedOut(undefined, true, 'banner')).toBe(false);
  });

  it('refuses a world without its banner', () => {
    expect(() => worldPieces(KHORTYTSIA_WORLD, KHORTYTSIA_COSMETIC_ART, LUH_BANNER)).toThrow(/luh-banner/u);
  });
});
