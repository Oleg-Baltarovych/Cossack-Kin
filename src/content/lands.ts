// The land registry (SPEC §3.7, ADR 019; plan M5-03): every land of the road of the Host in order, and the shapes a
// land's data takes. Core reads a land only through `landOf(state.village.id)`. A land's own data lives in
// `villages/<id>.ts`; this file only lists the lands. Data only.
import { KHORTYTSIA, type KhortytsiaBuildingId, type WindMechanic } from './villages/khortytsia.ts';

/** Building ids of each land (a new land adds its row here and its record to `BY_ID`). */
interface LandBuildingIds {
  readonly khortytsia: KhortytsiaBuildingId;
}

/** A land's id (SPEC §9.3 `VillageId`): the lands built so far. */
export type VillageId = keyof LandBuildingIds;
/** The farm/suburb building ids of land `L`. */
export type BuildingIdOf<L extends VillageId> = LandBuildingIds[L];
/** A farm/suburb building id of any land. */
export type BuildingId = BuildingIdOf<VillageId>;

export type FarmZone = 'farm' | 'suburb';

/** What a building gives beyond its income. */
export type FarmEffect =
  /** +army power per level (share): the smithy, +3 %/level (SPEC §3.2). */
  | { readonly kind: 'armyPower'; readonly perLevel: number }
  /** +glory income per level (share): the tavern, +1 %/level. */
  | { readonly kind: 'glory'; readonly perLevel: number }
  /** Unlocks the «Ярмарковий день» boost (the fair; the boost itself comes in M6). */
  | { readonly kind: 'fairDay' };

export interface FarmBuilding<Id extends BuildingId = BuildingId> {
  readonly id: Id;
  readonly zone: FarmZone;
  /** Ducat cost of level 0 → 1, before scale and modifiers. */
  readonly base: number;
  readonly growth: number;
  /** Ducats per second per level, before scale, milestones and modifiers. */
  readonly baseProd: number;
  /** «Харч» per level (food buildings, SPEC §3.0); absent = not a food building. */
  readonly kharchPerLevel?: number;
  readonly effect?: FarmEffect;
  readonly nameKey: string;
  readonly descKey: string;
}

/** A land's unique mechanic config (SPEC §3.7). */
export type LandMechanic = WindMechanic;

export interface LandDef<L extends VillageId = VillageId> {
  readonly id: L;
  /** Order on the road of the Host (SPEC §3.7): 1, 2, … */
  readonly number: number;
  readonly nameKey: string;
  /** Cost and income scale of the land (×~1000 per land). */
  readonly scale: number;
  /** Glory cost scale of the land's Sich. */
  readonly gloryScale: number;
  /** The ids of `buildings`, in their order. */
  readonly buildingIds: readonly BuildingIdOf<L>[];
  readonly buildings: readonly FarmBuilding<BuildingIdOf<L>>[];
  /** «Вітряки ×2». */
  readonly passive: { readonly kind: 'windmillMult'; readonly mult: number };
  readonly mechanic: LandMechanic;
  /** Bloom goal (SPEC §3.7): survive `storms` storms with the windmill at ≥ windmillLevel (offline storms count). */
  readonly bloomGoal: { readonly kind: 'storms'; readonly storms: number; readonly windmillLevel: number };
  /** The land's own Sich building (SPEC §3.2.1 row 7): the watchtower. */
  readonly sichSpecial: { readonly nameKey: string; readonly descKey: string };
}

const BY_ID: { readonly [L in VillageId]: LandDef<L> } = { khortytsia: KHORTYTSIA };

/** Every land, in road order. */
export const LANDS: readonly LandDef[] = Object.values(BY_ID).sort((a, b) => a.number - b.number);

/** Every farm/suburb building id of every land, each once, in road order. */
export const BUILDING_IDS: readonly BuildingId[] = [...new Set(LANDS.flatMap((l) => l.buildingIds))];

/** The content record of land `id`. */
export function landOf<L extends VillageId>(id: L): LandDef<L> {
  return BY_ID[id];
}
