// The scene's conditional pieces (plan M8-14): sprites that stand only while the game says so — the shop's cosmetics
// worn (`shop.equipped`, placed ONLY from their `CosmeticArt` descriptors), the fair day's garlands (the layout's tier
// table) and the pennant of the deal of the day (M6-15, `DEAL_POLES`). Made once per world from its layout; the Ground
// layer draws them after the layout's props (so the light pools' seeds and every older sprite keep their order), the
// post-grade container their night masks. Pure.
import type { BuildingId } from '../content/lands.ts';
import type { CosmeticId } from '../content/monetization.ts';
import { DEAL_POLES } from '../content/villages/guests.layout.ts';
import type {
  BannerArt,
  CosmeticArt,
  OverlayArt,
  Plot,
  PlotBuilding,
  Prop,
  SichBanner,
  TierPart,
  WorldLayout,
} from '../content/villages/khortytsia.layout.ts';
import { tierCount, tierRuns } from '../content/villages/khortytsia.layout.ts';
import { plotShown, type SceneState } from './scene.ts';

/** What a land's world can wear: a descriptor per cosmetic id (render/world.ts `LandWorld.worn`). */
export type WornArt = Readonly<Partial<Record<CosmeticId, CosmeticArt>>>;

/** When a piece stands: a cosmetic is worn, the fair day runs, a building is the day's deal (and its plot stands). */
export type PieceWhen =
  | { readonly kind: 'worn'; readonly id: CosmeticId }
  | { readonly kind: 'fair' }
  | { readonly kind: 'deal'; readonly building: BuildingId };

export interface ScenePiece {
  /** Where and what: a plain prop (world x), its `plot` the host's tier run. */
  readonly prop: Prop;
  /** The frames' animation name (`<sprite>/<anim>/NN`): `still` for a banner's cloth over the gate's painted one. */
  readonly anim: 'idle' | 'still';
  /** Draw order above its ground row (`zIndex = y + z`): a banner's 0.5 (a lifted add-on), an overlay's `OVERLAY_Z`. */
  readonly z: number;
  readonly when: PieceWhen;
}

export interface WorldPieces {
  readonly pieces: readonly ScenePiece[];
  /** The land's own Sich banner stem (`LandWorld.banner`), hidden while a banner cosmetic of this world is worn. */
  readonly banner: SichBanner;
  /** The banner cosmetics this world wears (any one of them worn hides `banner`). */
  readonly bannerIds: ReadonlySet<CosmeticId>;
}

/** The z of a lifted add-on: a prop with `lift` sorts this far in front of its ground row (Ground's `zIndex`). */
export const LIFTED_Z = 0.5;

/** `parts` at a building pivot, each with `plot` (the parts' own `dx`/`dground` from the pivot). */
function placed(
  parts: readonly TierPart[],
  at: { readonly x: number; readonly ground: number },
  plot: Plot | undefined,
): Prop[] {
  return parts.map(({ dx, dground, ...part }) => ({
    ...part,
    x: at.x + (dx ?? 0),
    ground: at.ground + (dground ?? 0),
    ...(plot ? { plot } : {}),
  }));
}

/** Tier i + 1's plot of `building` (the last tier open-ended). */
const tierPlot = (building: PlotBuilding, i: number): Plot =>
  i + 1 < tierCount(building) ? { building, from: i + 1, until: i + 2 } : { building, from: i + 1 };

function overlayPieces(layout: WorldLayout, id: CosmeticId, art: OverlayArt): ScenePiece[] {
  const when: PieceWhen = { kind: 'worn', id };
  const piece = (prop: Prop): ScenePiece => ({ prop, anim: 'idle', z: art.z, when });
  const on = art.on;
  if (on === 'household') {
    // The farmstead's khata: the one plain prop (no plot) with the host frame.
    const host = art.tiers[0]?.host;
    const homes = layout.props.filter((p) => p.sprite === host && p.plot === undefined);
    const home = homes[0];
    if (!home || homes.length !== 1)
      throw new Error(`${id}: ${String(homes.length)} household "${String(host)}" props`);
    return art.tiers.flatMap((t) => placed(t.parts, home, undefined).map(piece));
  }
  const building = layout.tierSprites.find((t) => t.building === on);
  if (!building) throw new Error(`${id}: no "${on}" in this world`);
  return art.tiers.flatMap((t, i) => placed(t.parts, building, tierPlot(on, i)).map(piece));
}

function bannerPieces(layout: WorldLayout, id: CosmeticId, art: BannerArt, banner: SichBanner): ScenePiece[] {
  const when: PieceWhen = { kind: 'worn', id };
  const hung = layout.props
    .filter((p) => p.sprite === banner)
    .map((p): ScenePiece => ({ prop: { ...p, sprite: art.stem }, anim: 'idle', z: p.lift ? LIFTED_Z : 0, when }));
  const walls = layout.tierSprites.find((t) => t.building === art.still.building);
  if (!walls) throw new Error(`${id}: no "${art.still.building}" in this world`);
  const run = tierRuns(walls).find((r) => r.from <= art.still.tier && (r.until === null || art.still.tier < r.until));
  if (!run) throw new Error(`${id}: walls have no tier ${String(art.still.tier)}`);
  const plot: Plot =
    run.until === null
      ? { building: walls.building, from: run.from }
      : { building: walls.building, from: run.from, until: run.until };
  const [cloth] = placed([art.still.part], walls, plot);
  return cloth ? [...hung, { prop: cloth, anim: art.still.anim, z: cloth.lift ? LIFTED_Z : 0, when }] : hung;
}

/** The deal's pennant by every farm building of the land (a building drawn in two parts has one). */
function dealPieces(layout: WorldLayout): ScenePiece[] {
  return (Object.keys(DEAL_POLES) as BuildingId[]).flatMap((building) => {
    const site = layout.tierSprites.find((t) => t.building === building);
    if (!site) return [];
    const { dx, dground } = DEAL_POLES[building];
    const prop: Prop = {
      sprite: 'deal-pennant',
      x: site.x + dx,
      ground: site.ground + dground,
      animate: { kind: 'cycle', frames: 4, fps: 'wind' },
      plot: { building, from: 1 },
    };
    return [{ prop, anim: 'idle', z: 0, when: { kind: 'deal', building } }];
  });
}

/**
 * The pieces of a world: every cosmetic of `worn` (its land's set and the starter set), the fair day's garlands and the
 * deal's pennants. A banner swaps the land's own Sich banner `banner` (`LandWorld.banner`), so the starter banner swaps land 2's
 * `luh-banner` as it swaps land 1's `banner`.
 */
export function worldPieces(layout: WorldLayout, worn: WornArt, banner: SichBanner): WorldPieces {
  if (!layout.props.some((p) => p.sprite === banner)) throw new Error(`no "${banner}" in this world`);
  // `Object.keys` types keys as string; `WornArt` is built only from the `*_COSMETIC_ART` literal tables, whose keys
  // are CosmeticIds (`satisfies`, gen-cosmetics test). Not `COSMETIC_IDS`: a value import of monetization.ts would
  // pull the save-gate chunk into render.
  const entries = (Object.keys(worn) as CosmeticId[]).flatMap((id) => {
    const art = worn[id];
    return art ? [[id, art] as const] : [];
  });
  const banners = entries.filter((e): e is readonly [CosmeticId, BannerArt] => e[1].kind === 'banner');
  const pieces: ScenePiece[] = [];
  for (const [id, art] of entries) {
    if (art.kind === 'overlay') pieces.push(...overlayPieces(layout, id, art));
    else pieces.push(...bannerPieces(layout, id, art, banner));
  }
  const garlands = layout.fair?.garlands;
  if (garlands) {
    garlands.tiers.forEach((look, i) => {
      if (!('parts' in look)) return;
      for (const prop of placed(look.parts, garlands, tierPlot(garlands.building, i)))
        pieces.push({ prop, anim: 'idle', z: 0, when: { kind: 'fair' } });
    });
  }
  pieces.push(...dealPieces(layout));
  return { pieces, banner, bannerIds: new Set(banners.map(([id]) => id)) };
}

/** Whether a piece stands in `scene`: its condition holds and its plot stands; never without a game (`tiers` null). */
export function pieceShown(
  piece: ScenePiece,
  scene: Pick<SceneState, 'tiers' | 'variants' | 'fair' | 'worn' | 'deal'>,
): boolean {
  if (!scene.tiers) return false;
  const { when } = piece;
  const on =
    when.kind === 'fair'
      ? scene.fair === true
      : when.kind === 'deal'
        ? scene.deal === when.building
        : (scene.worn ?? []).includes(when.id);
  return on && plotShown(piece.prop.plot, scene.tiers, scene.variants);
}

/** Whether the land's own banner is swapped now (a banner cosmetic of this world is worn). */
export const bannerSwapped = (w: WorldPieces, worn: readonly CosmeticId[] | undefined): boolean =>
  (worn ?? []).some((id) => w.bannerIds.has(id));

/**
 * Whether a layout prop of `sprite` steps aside for a piece now: the land's own banner while `swapped` (the frame's
 * `bannerSwapped`, computed once). Every other prop stands as its plot says.
 */
export const propSwappedOut = (w: WorldPieces | undefined, swapped: boolean, sprite: Prop['sprite']): boolean =>
  swapped && w !== undefined && sprite === w.banner;
