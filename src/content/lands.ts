// The land registry (SPEC §3.7, ADR 019; plan M5-03, M5-04): every land of the road of the Host in order, and the
// shapes a land's data takes. Core reads a land only through `landOf(state.village.id)`. A land's own data lives in
// `villages/<id>.ts`; this file only lists the lands. Data only.
import { KHORTYTSIA, type KhortytsiaBuildingId, type WindMechanic } from './villages/khortytsia.ts';
import {
  VELYKYI_LUH,
  type CatchGoal,
  type LuhBuildingId,
  type NetsMechanic,
  type OfflinePassive,
} from './villages/velykyi-luh.ts';

/**
 * What differs in type from land to land: its building ids, its mechanic, its passive and its Bloom goal (each a
 * member of the unions below). A new land adds its row here and its record to `BY_ID`.
 */
interface LandTypes {
  readonly khortytsia: {
    readonly building: KhortytsiaBuildingId;
    readonly mechanic: WindMechanic;
    readonly passive: BuildingMultPassive<KhortytsiaBuildingId>;
    readonly bloomGoal: StormsGoal;
  };
  readonly 'velykyi-luh': {
    readonly building: LuhBuildingId;
    readonly mechanic: NetsMechanic;
    readonly passive: OfflinePassive;
    readonly bloomGoal: CatchGoal;
  };
}

/** A land's id (SPEC §9.3 `VillageId`): the lands built so far. */
export type VillageId = keyof LandTypes;
/** The farm/suburb building ids of land `L`. */
export type BuildingIdOf<L extends VillageId> = LandTypes[L]['building'];
/** A farm/suburb building id of any land. */
export type BuildingId = BuildingIdOf<VillageId>;

export type FarmZone = 'farm' | 'suburb';

/** What a building gives beyond its income. */
export type FarmEffect =
  /** +army power per level (share): the smithy, +3 %/level (SPEC §3.2). */
  | { readonly kind: 'armyPower'; readonly perLevel: number }
  /** +glory income per level (share): the tavern, +1 %/level. */
  | { readonly kind: 'glory'; readonly perLevel: number }
  /** Unlocks the «Ярмарковий день» boost (the land's `fairBuilding`; the boost itself comes in M8-06). */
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

/** «Вітряки ×2» (land 1): the income of one of the land's buildings × `mult` (a source of `modifierSources`). */
export interface BuildingMultPassive<B extends BuildingId = BuildingId> {
  readonly kind: 'buildingMult';
  readonly building: B;
  readonly mult: number;
}

/** A land's passive trait (SPEC §3.7 «Пасивна особливість»). */
export type LandPassive = LandTypes[VillageId]['passive'];

/** A land's unique mechanic config (SPEC §3.7). */
export type LandMechanic = LandTypes[VillageId]['mechanic'];

/** Survive `storms` storms with the windmill at ≥ windmillLevel (offline storms count; land 1). */
export interface StormsGoal {
  readonly kind: 'storms';
  readonly storms: number;
  readonly windmillLevel: number;
}

/** A land's own Bloom condition (SPEC §3.6 condition 3, §3.7 «Ціль для Розквіту»). */
export type BloomGoal = LandTypes[VillageId]['bloomGoal'];

interface LandShape<L extends VillageId> {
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
  readonly passive: LandTypes[L]['passive'];
  readonly mechanic: LandTypes[L]['mechanic'];
  readonly bloomGoal: LandTypes[L]['bloomGoal'];
  /** What the land begins with: a new game in land 1, a resettling into it (+ «Скриня предків», M5-05). */
  readonly start: { readonly ducats: number };
  /** The land's own Sich building (SPEC §3.2.1 row 7): the watchtower, the fishing camps. */
  readonly sichSpecial: { readonly nameKey: string; readonly descKey: string };
  /**
   * Where the land's fair day (the rewarded ×2 income boost, SPEC §4.3) is held: a building with the `fairDay` effect
   * (land 1 — the fair; land 2 — «Торговий день» at the fish market, plan M8 Q15).
   */
  readonly fairBuilding: BuildingIdOf<L>;
}

/** Land `L`'s content record; `LandDef` alone is any land (a union: narrowing one field narrows the land). */
export type LandDef<L extends VillageId = VillageId> = L extends VillageId ? LandShape<L> : never;

const BY_ID: { readonly [L in VillageId]: LandDef<L> } = { khortytsia: KHORTYTSIA, 'velykyi-luh': VELYKYI_LUH };

/** Every land, in road order. */
export const LANDS: readonly LandDef[] = Object.values(BY_ID).sort((a, b) => a.number - b.number);

/** Every farm/suburb building id of every land, each once, in road order. */
export const BUILDING_IDS: readonly BuildingId[] = [...new Set(LANDS.flatMap((l) => l.buildingIds))];

/** The land after `land` on the road, if the build has it (Q9: none after land 2 in the MVP). */
export function nextLand(land: Pick<LandDef, 'number'>): LandDef | null {
  return LANDS.find((l) => l.number === land.number + 1) ?? null;
}

/** The content record of land `id`. */
export function landOf<L extends VillageId>(id: L): LandDef<L> {
  return BY_ID[id];
}
