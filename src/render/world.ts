// A land's world (plan M5-14, ADR 011 follow-up, ADR 019): its layout and the atlases it draws from. Land 1's layout is
// in the render chunk as before (its frames byte for byte); every other land's layout is its own lazy chunk, imported
// only when a game in that land starts the world (a land-1 player never downloads land 2's world).
import type { VillageId } from '../content/lands.ts';
import {
  KHORTYTSIA_BANNER,
  KHORTYTSIA_COSMETIC_ART,
  KHORTYTSIA_WORLD,
  type SichBanner,
  type WorldLayout,
} from '../content/villages/khortytsia.layout.ts';
import type { WornArt } from './pieces.ts';
import { WORLD_ATLASES } from './atlases.ts';

export interface LandWorld {
  readonly land: VillageId;
  readonly layout: WorldLayout;
  /** The atlases the world loads (render/atlases.ts `loadAtlases`); released with the world. */
  readonly atlases: readonly string[];
  /** What the world can wear (M8-14): the land's cosmetic set and the starter set, each by its `CosmeticArt`. */
  readonly worn: WornArt;
  /** The land's own Sich banner: the stem a worn banner cosmetic swaps (`worldPieces`). */
  readonly banner: SichBanner;
}

/**
 * The atlases of each land's world. Land 2 draws its own atlas and still needs land 1's for the shared world pieces
 * (coins, glints, smoke, scaffolds, ripples, cloud shadows, the Sich's ground bands, the khata): moving them into a
 * shared atlas would change land 1's atlas bytes (M5-14 AC) — a later split.
 */
export const LAND_ATLASES: Readonly<Record<VillageId, readonly string[]>> = {
  khortytsia: WORLD_ATLASES,
  'velykyi-luh': ['velykyi-luh', ...WORLD_ATLASES],
};

/** The world of `land`: land 1 at once, any other land through its lazy layout chunk. */
export async function worldOf(land: VillageId): Promise<LandWorld> {
  switch (land) {
    case 'khortytsia':
      return {
        land,
        layout: KHORTYTSIA_WORLD,
        atlases: LAND_ATLASES[land],
        worn: KHORTYTSIA_COSMETIC_ART,
        banner: KHORTYTSIA_BANNER,
      };
    case 'velykyi-luh': {
      const { LUH_BANNER, LUH_WORLD, LUH_WORN } = await import('../content/villages/velykyi-luh.layout.ts');
      return { land, layout: LUH_WORLD, atlases: LAND_ATLASES[land], worn: LUH_WORN, banner: LUH_BANNER };
    }
  }
}

/**
 * Builds the world of `land` with `create` unless `signal` aborts first (M5-14 review): a land change aborts the
 * start under way, so a fast A → B → A leaves one world, not an orphan app holding atlases. Aborted before the app
 * exists → `null`; aborted while it was being made → it is destroyed and `null`.
 */
export async function buildWorld<W extends { readonly destroy: () => void }>(
  land: VillageId,
  create: (world: LandWorld) => Promise<W>,
  signal?: AbortSignal,
): Promise<W | null> {
  const world = await worldOf(land);
  if (signal?.aborted) return null;
  const app = await create(world);
  if (signal?.aborted) {
    app.destroy();
    return null;
  }
  return app;
}
