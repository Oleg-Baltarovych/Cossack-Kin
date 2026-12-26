// Food, defence and the single modifier collector (SPEC §3.0, §3.2, §3.2.1, §9.6; plan M1-06, M4-03; ADR 013). Every
// buff is a `ModSource` of `modifierSources(state)`, and `collectModifiers(state, now)` folds them — systems never read
// buff buildings, relics, culture or heroes directly. Sich effects count only for unlocked buildings, relics only once
// found (plan M3-06), heroes only once they came (M4-05): the save gate does not enforce unlocks, so a crafted save
// with a level on a locked building gains nothing from it (security review M1-04). Learned culture ranks always count
// (SPEC §3.6: never lost on resettling; M5-05) — the branch unlock gates buying only. No cache yet (measure first, plan §0).
import {
  CULTURE_BRANCHES,
  CULTURE_NODES,
  type CultureBranch,
  type CultureNode,
  type CultureNodeId,
} from '../content/culture.ts';
import { ARMY, DEFENCE, FAIR_INCOME_MULT, FARM, FOOD, OFFLINE } from '../content/economy.ts';
import { EFFECT_FLOORS, EFFECT_KINDS, EFFECT_TARGETS, type EffectKind, type RankedEffect } from '../content/effects.ts';
import { HEROES, type HeroId } from '../content/heroes.ts';
import { HOLIDAYS } from '../content/holidays.ts';
import { LEGACY_NODES, type LegacyNodeId } from '../content/legacy-tree.ts';
import {
  DEAL,
  TEMPORARY_MAX,
  VISITOR_LASTING,
  WEATHER,
  WEATHER_IDS,
  type LastingBuff,
  type WeatherEffect,
  type WeatherEffects,
  type WeatherId,
} from '../content/meta-time.ts';
import { PRESTIGE } from '../content/prestige.ts';
import { RELIC_DEFS, type RelicEffect, type RelicId } from '../content/relics.ts';
import { SICH_BUILDINGS, type SichBuilding, type SichBuildingId } from '../content/sich.ts';
import { STORY_BEATS, type StoryBeatId } from '../content/story.ts';
import { landOf, type BuildingId, type FarmEffect, type LandDef, type VillageId } from '../content/lands.ts';
import type { Big } from './big.ts';
import { cost, incomeRate } from './economy.ts';
import { levelOf, type LandVillage } from './levels.ts';
import type { GameState, VisitorBoost } from './state.ts';
import { dealAt, holidayAt, weatherAt } from './systems/meta-time.ts';
import { isWindLand, windLookAt } from './systems/village-mechanics/wind.ts';

export interface Modifiers {
  /** Farm and suburb income (defence: «спокій на хуторах»). */
  readonly incomeMult: number;
  /**
   * Per-building income multiplier (the land passive and the wind on the windmill): one entry per building of the
   * land (`buildingMultOf` reads it).
   */
  readonly buildingMult: Readonly<Partial<Record<BuildingId, number>>>;
  readonly costMult: number;
  /** Culture prices (the Кобзар, «Кобза діда»). A reduction: 1 − Σ share, floored in content. */
  readonly cultureCostMult: number;
  readonly gloryMult: number;
  /** Army power (the smithy, the maidan, …). */
  readonly powerMult: number;
  readonly offlineMult: number;
  readonly offlineCapSec: number;
  /** How many seconds of glory income the store holds (the treasury raises it). */
  readonly gloryCapSec: number;
  /** Raid loot (the treasury, «Порохівниця»); a raid adds its rumour's share on top (systems/raids.ts). */
  readonly lootMult: number;
  /** Relic chance of a raid success (the Характерник, «Купальська ніч»; a relic rumour adds on top). */
  readonly relicChanceMult: number;
  /**
   * Raid duration (the Характерник). Applied once, at a raid's start (`rollRaid`, M4-06): floored at
   * `RAIDS.minTimeMult`, the bound of the v5 gate's `returnAt` window.
   */
  readonly raidTimeMult: number;
  /** The pysanky of play in the winter months («Колядки», M6-10): `playPysanky` alone reads it, and only in season. */
  readonly pysankyMult: number;
  /** × the fair day's own multiplier («Троїсті музики», M6-10): `fairMultAt` alone reads it, only while a fair runs. */
  readonly fairMult: number;
  /**
   * The korobeinyk's buff (M6-08): the building whose next level is the land's cheapest pays `mult` × the whole
   * purchase, on top of `costMult` (`costMultOf`); null without the buff, `id` null when every building is maxed.
   * Time-varying: `collectModifiers` only.
   */
  readonly cheapCut: { readonly id: BuildingId | null; readonly mult: number } | null;
}

/** The scalar `Modifiers` fields (every one but the per-building `buildingMult` and `cheapCut`). */
export type ScalarField = Exclude<keyof Modifiers, 'buildingMult' | 'cheapCut'>;

/**
 * Who gives a share. Culture nodes count only in an open branch, heroes only once they came (M4-05): each ranked
 * effect goes to its field through `EFFECT_TARGETS`.
 */
export type ModSourceRef =
  | { readonly kind: 'farm'; readonly id: BuildingId }
  | { readonly kind: 'sich'; readonly id: SichBuildingId }
  | { readonly kind: 'defence' }
  | { readonly kind: 'relic'; readonly id: RelicId }
  | { readonly kind: 'land'; readonly id: VillageId }
  | { readonly kind: 'culture'; readonly id: CultureNodeId }
  | { readonly kind: 'hero'; readonly id: HeroId }
  /** A legacy node's ranks (M5-08). */
  | { readonly kind: 'legacy'; readonly id: LegacyNodeId }
  /** The lands of the kin: +`tributeIncomeShare` income each (M5-08). */
  | { readonly kind: 'lands' }
  /** The shop's «+1 год офлайн-ліміту» ranks (M8-10). */
  | { readonly kind: 'shop' };

/** One contribution to one field: a share of a multiplier (0.03 = +3 %), seconds for the caps. Never 0. */
export type ModSource = (
  { readonly field: ScalarField } | { readonly field: 'buildingMult'; readonly building: BuildingId }
) & { readonly source: ModSourceRef; readonly share: number };

/** What each scalar field is before any source. */
const BASE: Readonly<Record<ScalarField, number>> = {
  incomeMult: 1,
  costMult: 1,
  cultureCostMult: 1,
  gloryMult: 1,
  powerMult: 1,
  offlineMult: OFFLINE.mult,
  offlineCapSec: OFFLINE.capSec,
  gloryCapSec: ARMY.gloryCapSec,
  lootMult: 1,
  relicChanceMult: 1,
  raidTimeMult: 1,
  pysankyMult: 1,
  fairMult: 1,
};

/** The reducing fields and their floors: `EFFECT_FLOORS` through `EFFECT_TARGETS` (content bounds Σ, ADR 013). */
const FLOOR_LIST: readonly (readonly [ScalarField, number])[] = (() => {
  const byKind: Partial<Record<EffectKind, number>> = EFFECT_FLOORS;
  const floors: [ScalarField, number][] = [];
  for (const kind of EFFECT_KINDS) {
    const floor = byKind[kind];
    if (floor === undefined) continue;
    const target = EFFECT_TARGETS[kind];
    switch (target.to) {
      case 'field':
        floors.push([target.field, floor]);
        break;
      case 'foodBuildings':
        // A content error (content test `culture.test.ts`): a per-building multiplier only grows.
        throw new Error(`reducing effect ${kind} cannot target food buildings`);
      default:
        return unreachable(target);
    }
  }
  return floors;
})();
const REDUCING: ReadonlySet<ScalarField> = new Set(FLOOR_LIST.map(([field]) => field));

/** Whether a field is a reduction (`1 − Σ share`, floored): its sources subtract (the breakdown, M4-07). */
export function reducingField(field: ScalarField): boolean {
  return REDUCING.has(field);
}

function unreachable(x: never): never {
  throw new Error(`unexpected ${JSON.stringify(x)}`);
}

/** The field each ranked farm-building effect raises (`fairDay` is a scene event, no modifier). */
const FARM_EFFECT_FIELD: Readonly<Record<Exclude<FarmEffect['kind'], 'fairDay'>, ScalarField>> = {
  armyPower: 'powerMult',
  glory: 'gloryMult',
};

/** The field each relic effect moves (1:1, `content/relics.ts`); `cultureCostMult` is a reduction (FLOOR_LIST). */
const RELIC_FIELD: Readonly<Record<RelicEffect['kind'], ScalarField>> = {
  power: 'powerMult',
  loot: 'lootMult',
  cultureCost: 'cultureCostMult',
};

/** Whether a Sich building can be bought (and its effects count) in this state. */
export function sichUnlocked(
  b: SichBuilding,
  state: { readonly village: Pick<LandVillage, 'id' | 'levels'> },
): boolean {
  const u = b.unlock;
  switch (u.kind) {
    case 'start':
      return true;
    case 'farmAll':
      return landOf(state.village.id).buildingIds.every((id) => levelOf(state.village, id) >= u.level);
    case 'land':
      return landOf(state.village.id).number >= u.land;
  }
}

/**
 * Whether a culture branch is open for buying in the current land (ADR 013: derived, never stored; the unlock is the
 * land's own, M5-05). A Sich condition also needs the building unlocked: a crafted level on a locked church opens
 * nothing. Learned ranks count whether it is open or not (`modifierSources`).
 */
export function cultureBranchOpen(branch: CultureBranch, state: { readonly village: LandVillage }): boolean {
  const u = branch.unlock[state.village.id];
  switch (u.kind) {
    case 'building':
      return levelOf(state.village, u.id) >= u.level;
    case 'sich': {
      const b = SICH_BUILDINGS.find((x) => x.id === u.id);
      return b !== undefined && sichUnlocked(b, state) && state.village.sichLevels[u.id] >= u.level;
    }
  }
}

/** Each branch by id, built once (`modifierSources` runs on every tick). */
const BRANCH_BY_ID: ReadonlyMap<CultureBranch['id'], CultureBranch> = new Map(CULTURE_BRANCHES.map((b) => [b.id, b]));

/** The branch of `node` is open in the current land: a rank of it can be bought (learned ranks count regardless). */
export function cultureNodeOpen(node: CultureNode, state: GameState): boolean {
  const branch = BRANCH_BY_ID.get(node.branch);
  return branch !== undefined && cultureBranchOpen(branch, state);
}

/** The beat that brings each hero (its `unlock` reward), built once; a hero no beat brings is missing. */
const HERO_BEAT: ReadonlyMap<HeroId, StoryBeatId> = new Map(
  STORY_BEATS.flatMap((b) => (b.reward?.kind === 'unlock' ? [[b.reward.hero, b.id] as const] : [])),
);

/** The beat that brings `id` (undefined while none does): the «Прийде, коли…» condition of his card (M4-07). */
export function heroBeat(id: HeroId): StoryBeatId | undefined {
  return HERO_BEAT.get(id);
}

/**
 * A hero's level in force: 0 until he came — stored and his unlock beat seen (the gate checks it too, but formulas do
 * not rely on the gate, `.claude/rules/core.md`).
 */
export function heroLevel(id: HeroId, state: Pick<GameState, 'heroes' | 'story'>): number {
  const level = state.heroes[id];
  if (level === undefined) return 0;
  const beat = HERO_BEAT.get(id);
  return beat !== undefined && state.story.seen.includes(beat) ? level : 0;
}

/** Sum of `perLevel(b) × level` over the unlocked Sich buildings. */
function sichSum(state: GameState, perLevel: (b: SichBuilding) => number | undefined): number {
  let sum = 0;
  for (const b of SICH_BUILDINGS) {
    const p = perLevel(b);
    if (p !== undefined && sichUnlocked(b, state)) sum += p * state.village.sichLevels[b.id];
  }
  return sum;
}

/** «Харч» (SPEC §3.0): Σ level × kharchPerLevel over the food buildings. */
export function kharch(state: GameState): number {
  let sum = 0;
  for (const b of landOf(state.village.id).buildings) {
    if (b.kharchPerLevel !== undefined) sum += levelOf(state.village, b.id) * b.kharchPerLevel;
  }
  return sum;
}

/** The Cossack limit: what the food feeds plus the kurins' places. */
export function maxCossacks(state: GameState): number {
  return Math.floor(kharch(state) / FOOD.kharchPerCossack) + sichSum(state, (b) => b.effects.cossacksPerLevel);
}

/** «Оборона» points (SPEC §3.0). */
export function defence(state: GameState): number {
  return sichSum(state, (b) => b.effects.defencePerLevel);
}

/** The «+1 год офлайн-ліміту» ranks owned (`offlineHour.<rank>`; the gate keeps them a chain from rank 1). */
export function offlineRanks(shop: Pick<GameState['shop'], 'owned'>): number {
  return shop.owned.filter((id) => id.startsWith('offlineHour.')).length;
}

/**
 * Every share in force (SPEC §9.6, ADR 013) — the one list the engine folds and the UI breakdown reads. Order is
 * part of the result (float sums): farm, Sich, defence, relics, land, culture, heroes, content order within each —
 * the pre-M4-03 order with the M4-05 kinds appended, so a state without culture and heroes folds to the bit as before
 * (golden test). Locked Sich buildings, unfound relics, nodes of a closed branch and heroes not come give nothing;
 * the wind of the moment is no source (it varies with time: `collectModifiers` applies it on top).
 */
export function modifierSources(state: GameState): ModSource[] {
  const village = landOf(state.village.id);
  const out: ModSource[] = [];
  const add = (src: ModSource): void => {
    if (src.share !== 0) out.push(src);
  };
  for (const b of village.buildings) {
    const e = b.effect;
    if (e === undefined) continue;
    switch (e.kind) {
      case 'armyPower':
      case 'glory':
        add({
          field: FARM_EFFECT_FIELD[e.kind],
          source: { kind: 'farm', id: b.id },
          share: e.perLevel * levelOf(state.village, b.id),
        });
        break;
      case 'fairDay':
        break;
      default:
        unreachable(e);
    }
  }
  for (const b of SICH_BUILDINGS) {
    if (!sichUnlocked(b, state)) continue;
    const level = state.village.sichLevels[b.id];
    const source: ModSourceRef = { kind: 'sich', id: b.id };
    const e = b.effects;
    if (e.powerPerLevel !== undefined) add({ field: 'powerMult', source, share: e.powerPerLevel * level });
    if (e.gloryPerLevel !== undefined) add({ field: 'gloryMult', source, share: e.gloryPerLevel * level });
    if (e.gloryCapSecPerLevel !== undefined) {
      add({ field: 'gloryCapSec', source, share: e.gloryCapSecPerLevel * level });
    }
    if (e.lootPerLevel !== undefined) add({ field: 'lootMult', source, share: e.lootPerLevel * level });
  }
  // «Спокій на хуторах»: one source for the defence points of every Sich building (as `defence()` counts them).
  add({ field: 'incomeMult', source: { kind: 'defence' }, share: defence(state) * DEFENCE.incomePerPoint });
  for (const r of RELIC_DEFS) {
    if (!state.relics.includes(r.id)) continue;
    add({ field: RELIC_FIELD[r.effect.kind], source: { kind: 'relic', id: r.id }, share: r.effect.share });
  }
  // The land passive «Вітряки ×N» as the share N − 1 of its building; land 2's «тиха вода» (offline) is at the end of
  // the list (M5-08).
  if (village.passive.kind === 'buildingMult')
    add({
      field: 'buildingMult',
      building: village.passive.building,
      source: { kind: 'land', id: village.id },
      share: village.passive.mult - 1,
    });
  // M4-05, appended last (the fold of the sources above stays bit-exact): culture nodes of open branches, then the
  // heroes that came.
  const ranked = (source: ModSourceRef, effects: readonly RankedEffect[], rank: number): void => {
    if (rank === 0) return;
    for (const e of effects) {
      const share = e.perRank * rank;
      const target = EFFECT_TARGETS[e.kind];
      switch (target.to) {
        case 'field':
          add({ field: target.field, source, share });
          break;
        case 'foodBuildings':
          for (const b of village.buildings)
            if (b.kharchPerLevel !== undefined) add({ field: 'buildingMult', building: b.id, source, share });
          break;
        default:
          unreachable(target);
      }
    }
  };
  // Learned ranks always count (SPEC §3.6: culture is never lost, M5-05); the branch unlock gates buying only.
  for (const n of CULTURE_NODES) ranked({ kind: 'culture', id: n.id }, n.effects, state.culture[n.id] ?? 0);
  for (const h of HEROES) ranked({ kind: 'hero', id: h.id }, h.effects, heroLevel(h.id, state));
  // M5-08, appended last: land 2's «тиха вода», the legacy tree, the lands of the kin.
  if (village.passive.kind === 'offline') {
    const source: ModSourceRef = { kind: 'land', id: village.id };
    add({ field: 'offlineMult', source, share: village.passive.offlineMult - 1 });
    add({ field: 'offlineCapSec', source, share: village.passive.offlineCapSec });
  }
  for (const n of LEGACY_NODES) {
    const e = n.effect;
    if (e.kind === 'income' || e.kind === 'offlineCapSec')
      ranked({ kind: 'legacy', id: n.id }, [e], state.legacyTree[n.id] ?? 0);
  }
  add({
    field: 'incomeMult',
    source: { kind: 'lands' },
    share: PRESTIGE.tributeIncomeShare * state.completedVillages.length,
  });
  // M8-10, appended last: the offline hours bought for pysanky (`offlineHour.<rank>` owned).
  add({ field: 'offlineCapSec', source: { kind: 'shop' }, share: offlineRanks(state.shop) * OFFLINE.shopRankSec });
  return out;
}

/**
 * What a fair day multiplies income by while it runs: `FAIR_INCOME_MULT` × the field `fairMult` («Троїсті музики»,
 * M6-10) — the ad row names it before the fair starts too. Learned ranks change only by an action, so it is constant
 * between the breakpoints of `advance`.
 */
export function fairDayMult(state: GameState, mods: Modifiers = steadyModifiers(state)): number {
  return FAIR_INCOME_MULT * mods.fairMult;
}

/**
 * The fair day's income multiplier at `now` (ms): `fairDayMult` while `boosts.fairUntil` runs, else 1 (SPEC §4.3,
 * M8-06). Like the wind it varies with time, so it is no `ModSource`: `collectModifiers` applies it on top of the
 * fold, `steadyModifiers` never (rewards, raid loot and nets do not double), `advance` cuts at `fairUntil`.
 */
export function fairMultAt(state: GameState, now: number, mods?: Modifiers): number {
  return now < state.boosts.fairUntil ? fairDayMult(state, mods) : 1;
}

// The day's multipliers (M6-07, ADR 026, SPEC §2.6, §3.9): weather, the deal of the day, the holiday — pure functions
// of (seed, time, zone), like the fair applied on top of the fold in `collectModifiers` only; `advance` cuts at their
// boundaries (`weatherChanges`, `dayChanges`). Bonuses only: a weather or holiday without an effect gives × 1.

/** Whether the weather effect `e` lifts building `id` of `land` (every food building, or its one building). */
function lifts(land: LandDef, e: WeatherEffect, id: BuildingId): boolean {
  return e.to === 'building'
    ? e.building === id
    : land.buildings.some((b) => b.id === id && b.kharchPerLevel !== undefined);
}

/** The weather `w`'s multiplier on building `id` of `land` (Q3; fog — the look alone). */
function weatherMultOn(land: LandDef, w: WeatherId, id: BuildingId): number {
  const effects: WeatherEffects = WEATHER.effects[land.id];
  const e = effects[w];
  return e !== undefined && lifts(land, e, id) ? e.mult : 1;
}

/** The weather's multiplier on building `id` at `now` (the sources window's `weather`). */
export function weatherMultAt(state: GameState, now: number, id: BuildingId): number {
  return weatherMultOn(landOf(state.village.id), weatherAt(state.seed, now), id);
}

/** Whether some weather of `land` lifts building `id` (its income then varies with the time). */
export function weatherTouches(land: LandDef, id: BuildingId): boolean {
  return WEATHER_IDS.some((w) => weatherMultOn(land, w, id) !== 1);
}

/** The deal of the day at `now`, or null while the land's fair building does not stand (Q7). */
export function dealBuildingAt(state: GameState, now: number): BuildingId | null {
  const land = landOf(state.village.id);
  if (levelOf(state.village, land.fairBuilding) < 1) return null;
  return dealAt(state.seed, now, state.settings.tzOffsetMin, land.id);
}

/** The deal's multiplier on building `id` at `now` (the sources window's `deal`). */
export function dealMultAt(state: GameState, now: number, id: BuildingId): number {
  return dealBuildingAt(state, now) === id ? DEAL.mult : 1;
}

/**
 * The holiday's multiplier of `kind` at `now` in the player's zone: glory (Kupala, Pokrova — `collectModifiers`) or
 * the pysanky of play (Koliada — `systems/play-pysanky.ts`); 1 on an ordinary day or a holiday of another effect.
 */
export function holidayMultAt(state: GameState, now: number, kind: 'gloryMult' | 'pysankyMult'): number {
  const id = holidayAt(now, state.settings.tzOffsetMin);
  const e = id === null ? null : HOLIDAYS[id].effect;
  return e !== null && e.kind === kind ? e.mult : 1;
}

/** The lasting buffs by visitor (the chumak leaves none). */
const LASTING: Readonly<Partial<Record<VisitorBoost['id'], LastingBuff>>> = VISITOR_LASTING;

/** The visitor buff running at `now` (M6-08: until `boosts.visitor.until`), or null. */
function visitorBuffAt(state: Pick<GameState, 'boosts'>, now: number): LastingBuff | null {
  const v = state.boosts.visitor;
  return v !== null && now < v.until ? (LASTING[v.id] ?? null) : null;
}

/**
 * The visitor buff's multiplier on `field` at `now` (M6-08; the sources window's `visitor`): the potter's income, the
 * kobzar's glory — each kept within `TEMPORARY_MAX` over the day's other multiplier of that field (the fair day as
 * written, without «Троїсті музики»: a learned share never turns the buff into a cut; the holiday) — and the lirnyk's
 * culture prices; 1 elsewhere.
 */
export function visitorMultAt(state: GameState, now: number, field: ScalarField): number {
  const b = visitorBuffAt(state, now);
  if (b?.kind === 'income' && field === 'incomeMult')
    return Math.min(b.mult, TEMPORARY_MAX.income / (now < state.boosts.fairUntil ? FAIR_INCOME_MULT : 1));
  if (b?.kind === 'glory' && field === 'gloryMult')
    return Math.min(b.mult, TEMPORARY_MAX.glory / holidayMultAt(state, now, 'gloryMult'));
  return b?.kind === 'cultureCost' && field === 'cultureCostMult' ? 1 - b.cut : 1;
}

/** The land's building whose next level costs least (below the max; the first on a tie), or null when all are maxed. */
export function cheapestBuilding(state: GameState): BuildingId | null {
  const land = landOf(state.village.id);
  let id: BuildingId | null = null;
  let price: Big | null = null;
  for (const b of land.buildings) {
    const level = levelOf(state.village, b.id);
    if (level >= FARM.levelMax) continue;
    const p = cost(b, level, land.scale);
    if (price === null || p.lt(price)) [id, price] = [b.id, p];
  }
  return id;
}

/** The price multiplier of building `id`'s levels under `mods`: `costMult`, × the korobeinyk's cut on the cheapest. */
export function costMultOf(mods: Modifiers, id: BuildingId): number {
  return mods.costMult * (mods.cheapCut?.id === id ? mods.cheapCut.mult : 1);
}

/**
 * All multipliers in force at `now` (ms) (SPEC §9.6): the wind on the windmill, the fair, the weather, the deal of the
 * day, the holiday and the visitor buff depend on the time.
 */
export function collectModifiers(state: GameState, now: number): Modifiers {
  const land = landOf(state.village.id);
  // A land without wind turns nothing with it: the steady ×1.
  const mods = modifiersUnder(state, isWindLand(land) ? windLookAt(state.seed, now, land).windmillMult : 1);
  const weather = weatherAt(state.seed, now);
  const deal = dealBuildingAt(state, now);
  const buildingMult: Partial<Record<BuildingId, number>> = {};
  for (const id of land.buildingIds)
    buildingMult[id] = buildingMultOf(mods, id) * weatherMultOn(land, weather, id) * (id === deal ? DEAL.mult : 1);
  const b = visitorBuffAt(state, now);
  return {
    ...mods,
    incomeMult: mods.incomeMult * fairMultAt(state, now, mods) * visitorMultAt(state, now, 'incomeMult'),
    gloryMult: mods.gloryMult * holidayMultAt(state, now, 'gloryMult') * visitorMultAt(state, now, 'gloryMult'),
    cultureCostMult: mods.cultureCostMult * visitorMultAt(state, now, 'cultureCostMult'),
    buildingMult,
    cheapCut: b?.kind === 'cheapestCost' ? { id: cheapestBuilding(state), mult: 1 - b.cut } : null,
  };
}

/**
 * The multipliers without the wind of the moment (the windmill at ×1, a breeze) and without the day's multipliers
 * (the fair, the weather, the deal, the holiday): the rate a reward in minutes is measured by, so it does not depend
 * on when it is granted (plan M2-22: online = offline).
 */
export function steadyModifiers(state: GameState): Modifiers {
  return modifiersUnder(state, 1);
}

function modifiersUnder(state: GameState, windmillMult: number): Modifiers {
  return foldSources(modifierSources(state), landOf(state.village.id), windmillMult);
}

/**
 * The fold of sources, then the wind on the windmill: each field is its base ± every share of it in list order (a
 * reduction — a field with a floor — subtracts and never falls below the floor). Fields multiply where the systems
 * combine them.
 */
export function foldSources(sources: readonly ModSource[], land: LandDef, windmillMult: number): Modifiers {
  const fields: Record<ScalarField, number> = { ...BASE };
  const buildingMult: Partial<Record<BuildingId, number>> = {};
  for (const id of land.buildingIds) buildingMult[id] = 1;
  for (const s of sources) {
    if (s.field === 'buildingMult') buildingMult[s.building] = (buildingMult[s.building] ?? 1) + s.share;
    else fields[s.field] += REDUCING.has(s.field) ? -s.share : s.share;
  }
  for (const [field, floor] of FLOOR_LIST) fields[field] = Math.max(floor, fields[field]);
  // SPEC §3.8 (Q9): no source lifts the offline cap past its 24-h ceiling.
  fields.offlineCapSec = Math.min(OFFLINE.ceilingSec, fields.offlineCapSec);
  // The wind of the moment on its building (a land without the wind has none).
  const m = land.mechanic;
  if (m.kind === 'wind') buildingMult[m.building] = (buildingMult[m.building] ?? 1) * windmillMult;
  return { ...fields, buildingMult, cheapCut: null };
}

/** A building's own multiplier under `mods` (1 for a building of another land: it stands nowhere here). */
export function buildingMultOf(mods: Modifiers, id: BuildingId): number {
  return mods.buildingMult[id] ?? 1;
}

/** Ducats per second of the farm and suburb under `mods`. */
export function farmIncomeRate(state: GameState, mods: Modifiers): Big {
  // incomeMult folded into the per-building number product: one Big conversion per call (M1-09 review).
  return incomeRate(state.village.levels, landOf(state.village.id), (id) => buildingMultOf(mods, id) * mods.incomeMult);
}
