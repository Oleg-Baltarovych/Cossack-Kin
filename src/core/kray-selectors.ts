// The «Край» tab's view selectors (SPEC §3.6 «Модель M5», §6.1 «Край у M5»; plan M5-09, §0.1 П1–П3, П5): the land card
// and its Bloom progress with the lowest building (П3), the resettle card — «+N зараз · наступний за X · ≈ час» read
// from the action's own preview (П1, preview = grant) and the «Залишиться / Почнеться заново» lines from `RESETTLE`
// (П2) — the legacy tree «now → after» measured through `meter` (as culture cards are), the lands of the kin with their
// tribute, and the nets block. Pure reads of the state at its own clock (`time.lastSeen`); the UI formats.
// Lazy (ADR 020, UI-09): it imports the lazy reducer modules, so nothing in the start chunk imports it (import-guard
// test); the tab's red dot is `tabMarks` (start), from cheap state facts.
// Row views (`legacyRowView`, `landRowView`, `toneRowView`, `netSlotView`, `krayView`) are flat and tick-stable: a
// per-tick number has its own selector: `resettleNext`, `tributeView`, `tonePreview`. `resettleView` and `landsView`
// are tick-stable too.
import { BLOOM } from '../content/economy.ts';
import { landOf, nextLand, type BuildingId, type LandDef, type VillageId } from '../content/lands.ts';
import { LEGACY_NODE_IDS, LEGACY_NODES, legacyPrice, type LegacyNodeId } from '../content/legacy-tree.ts';
import { PRESTIGE, RESETTLE, type ResettleField, type ResettleRule } from '../content/prestige.ts';
import { RAID_TIER_IDS } from '../content/raids.ts';
import { SICH_BUILDINGS, type SichBuildingId } from '../content/sich.ts';
import { NETS, type ToneId, type WaterLevel } from '../content/villages/velykyi-luh.ts';
import { Big } from './big.ts';
import { meter } from './culture-selectors.ts';
import { timeToAfford } from './hint-selectors.ts';
import { levelOf } from './levels.ts';
import { sichUnlocked } from './modifiers.ts';
import { effectPercent } from './percent.ts';
import type { QuestTarget } from './selectors.ts';
import type { GameState } from './state.ts';
import { bloomSichBuildings, bloomStatus } from './systems/bloom.ts';
import {
  regaliaLifetime,
  regaliaNextAt,
  regaliaNow,
  resettlePreview,
  startPurse,
  tributeGlory,
  tributePool,
} from './systems/prestige.ts';
import { netPreview, type NetPreview } from './systems/village-mechanics/nets-actions.ts';
import { isNetsVillage, stepOf, toneOf, waterAt, waterChanges } from './systems/village-mechanics/nets.ts';

const MS_PER_SEC = 1000;

// ——— The land card and its Bloom (П3) ———

/** The land card and the Bloom's three conditions, each with its lowest building (flat: a tick-stable view). */
export interface KrayView {
  readonly land: VillageId;
  readonly number: number;
  readonly nameKey: string;
  /** The land's passive (the content's own object). */
  readonly passive: LandDef['passive'];
  readonly mechanic: LandDef['mechanic']['kind'];
  readonly farmMet: boolean;
  /** The farm building at the least level (the first in order on a tie). */
  readonly farmLowest: BuildingId;
  readonly farmLowestNameKey: string;
  readonly farmLowestLevel: number;
  readonly farmNeed: number;
  readonly sichMet: boolean;
  /** The Sich building of this land at the least level (a locked one counts its level, 0). */
  readonly sichLowest: SichBuildingId;
  /** Its name (the special is the land's own: `sichSpecial`). */
  readonly sichLowestNameKey: string;
  readonly sichLowestLevel: number;
  readonly sichNeed: number;
  /** The land's own goal (the content's own object) and how far it is. */
  readonly goal: LandDef['bloomGoal'];
  readonly goalHave: number;
  readonly goalMet: boolean;
  readonly reached: boolean;
  /** The land a move leads to; null when the build has none (land 2 in the MVP, Q9). */
  readonly next: VillageId | null;
}

/** The first id of `ids` at the least `level`. */
function lowest<Id>(ids: readonly Id[], level: (id: Id) => number): { readonly id: Id; readonly level: number } {
  let best: { id: Id; level: number } | null = null;
  for (const id of ids) {
    const l = level(id);
    if (best === null || l < best.level) best = { id, level: l };
  }
  if (best === null) throw new Error('kray: an empty building list');
  return best;
}

export function krayView(state: GameState): KrayView {
  const land = landOf(state.village.id);
  const st = bloomStatus(state);
  const farmIds: readonly BuildingId[] = land.buildingIds;
  const farm = lowest(farmIds, (id) => levelOf(state.village, id));
  const sich = lowest(
    bloomSichBuildings(land).map((b) => b.id),
    (id) => state.village.sichLevels[id],
  );
  const m = state.village.mechanic;
  return {
    land: land.id,
    number: land.number,
    nameKey: land.nameKey,
    passive: land.passive,
    mechanic: land.mechanic.kind,
    farmMet: st.farm,
    farmLowest: farm.id,
    farmLowestNameKey: land.buildings.find((b) => b.id === farm.id)?.nameKey ?? '',
    farmLowestLevel: farm.level,
    farmNeed: BLOOM.farmLevel,
    sichMet: st.sich,
    sichLowest: sich.id,
    sichLowestNameKey:
      sich.id === 'special' ? land.sichSpecial.nameKey : (SICH_BUILDINGS.find((b) => b.id === sich.id)?.nameKey ?? ''),
    sichLowestLevel: sich.level,
    sichNeed: BLOOM.sichLevel,
    goal: land.bloomGoal,
    goalHave: m.kind === 'wind' ? m.stormsSurvived : m.catchTotal,
    goalMet: st.goal,
    reached: st.reached,
    next: nextLand(land)?.id ?? null,
  };
}

/**
 * Where a tap on the Bloom progress leads (П3, no dead wall): the lowest farm row while the farm lacks, then the lowest
 * Sich row (with its unlock while closed); null once both are met (the land's goal has no row). Read on the tap.
 */
export function krayTarget(state: GameState): QuestTarget | null {
  const v = krayView(state);
  if (!v.farmMet) return { kind: 'farm', id: v.farmLowest };
  if (v.sichMet) return null;
  const b = SICH_BUILDINGS.find((x) => x.id === v.sichLowest);
  return { kind: 'sich', id: v.sichLowest, locked: b && !sichUnlocked(b, state) ? b.unlock : null };
}

// ——— The resettle card (П1, П2) ———

/** A summary line's side: kept (`carry`, `grow`), begun anew (`reset`), paid out first (`credit`). */
export type ResettleSide = 'stays' | 'resets' | 'credited';

export interface ResettleLine {
  readonly field: ResettleField;
  readonly side: ResettleSide;
}

const SIDE: Readonly<Record<ResettleRule, ResettleSide>> = {
  carry: 'stays',
  grow: 'stays',
  reset: 'resets',
  credit: 'credited',
};

/**
 * Every `RESETTLE` row in its order with its side — the table the action walks (П2). The UI names a line through
 * `ui/resettleRows.ts` and skips a field with no line (bookkeeping).
 */
export const RESETTLE_LINES: readonly ResettleLine[] = (Object.keys(RESETTLE) as ResettleField[]).map((field) => ({
  field,
  side: SIDE[RESETTLE[field].rule],
}));

export interface ResettleView {
  /** `resettle`'s refusal; null — it can be pressed. */
  readonly blocked: 'notBloomed' | 'noNextLand' | null;
  readonly to: VillageId | null;
  /** The regalia a move now gives (when it can be pressed: exactly the action's); moves only at a threshold. */
  readonly regalia: number;
  /** The new land's purse after the move (its start + «Скриня предків»); null while refused. */
  readonly startDucats: Big | null;
  readonly lines: readonly ResettleLine[];
}

/** The resettle card at the state's clock: the action's own preview (preview = grant). Tick-stable. */
export function resettleView(state: GameState): ResettleView {
  const p = resettlePreview(state);
  if (p.ok)
    return {
      blocked: null,
      to: p.to,
      regalia: p.regalia,
      startDucats: p.state.currencies.ducats,
      lines: RESETTLE_LINES,
    };
  return {
    blocked: p.reason,
    to: nextLand(landOf(state.village.id))?.id ?? null,
    regalia: regaliaNow(state),
    startDucats: null,
    lines: RESETTLE_LINES,
  };
}

/** «Наступний клейнод за X · ≈ час» (П1) — per tick. */
export interface ResettleNext {
  /** The land's lifetime at which the next regalia comes; null at `regaliaMax`. */
  readonly nextAt: Big | null;
  /** Ducats still to earn to it. */
  readonly nextShort: Big | null;
  /** ≈ seconds to it on the steady income (`timeToAfford`); null with no income or at the cap. */
  readonly nextInSec: number | null;
}

export function resettleNext(state: GameState): ResettleNext {
  const nextAt = regaliaNextAt(state);
  if (nextAt === null) return { nextAt, nextShort: null, nextInSec: null };
  const lifetime = regaliaLifetime(state);
  // The lifetime grows with the purse: the wait for it is the wait for a purse of that size.
  const asPurse: GameState = { ...state, currencies: { ...state.currencies, ducats: lifetime } };
  return { nextAt, nextShort: nextAt.sub(lifetime), nextInSec: timeToAfford(asPurse, nextAt, 'ducats') };
}

// ——— The legacy tree ———

/** Why «Вивчити» is off — `buyLegacy`'s refusal in its order (null: it can be pressed). */
export type LegacyBlock = 'max' | 'regalia' | null;

/** A node's absolute «now → after» (`after` null at the max), by what its effect moves. */
export type LegacyAmount =
  /**
   * «Слава роду»: its share of the income and the income per second (`meter`); both numbers null while the land earns
   * nothing (a land just entered): «0/с → 0/с» says nothing (M5-16 review). Flat: the row stays tick-stable.
   */
  | {
      readonly unit: 'ducatsPerSec';
      readonly percentNow: number;
      readonly percentAfter: number | null;
      readonly now: Big | null;
      readonly after: Big | null;
    }
  /** «Тиха пристань»: the offline cap in seconds (`meter`). */
  | { readonly unit: 'offlineCapSec'; readonly now: number; readonly after: number | null }
  /**
   * «Скриня предків»: the purse `land` begins with after a move — the next land (`toNext`); with none yet (Q9), this one,
   * counted as the move to a next land would (the card says «with the move», never a start that already happened).
   */
  | {
      readonly unit: 'startDucats';
      readonly land: VillageId;
      readonly toNext: boolean;
      readonly now: Big;
      readonly after: Big | null;
    }
  /** «Господар»: seconds between purchases (null now: no rank yet). */
  | { readonly unit: 'autoBuySec'; readonly now: number | null; readonly after: number | null };

export type LegacyRowView = {
  readonly id: LegacyNodeId;
  readonly nameKey: string;
  readonly textKey: string;
  readonly rank: number;
  readonly maxRank: number;
  /** Regalia for the next rank; null at the max. */
  readonly price: number | null;
  readonly blocked: LegacyBlock;
} & LegacyAmount;

export function legacyRowView(state: GameState, id: LegacyNodeId): LegacyRowView {
  const node = LEGACY_NODES.find((n) => n.id === id);
  if (!node) throw new Error(`kray: no legacy node ${id}`);
  const rank = state.legacyTree[id] ?? 0;
  const to = rank < node.maxRank ? rank + 1 : null;
  const price = to === null ? null : legacyPrice(node, rank);
  const base = {
    id,
    nameKey: node.nameKey,
    textKey: node.textKey,
    rank,
    maxRank: node.maxRank,
    price,
    blocked: price === null ? 'max' : state.currencies.regalia < price ? 'regalia' : null,
  } as const;
  const tier = RAID_TIER_IDS[0];
  const afterMeter = () =>
    to === null ? null : meter({ ...state, legacyTree: { ...state.legacyTree, [id]: to } }, tier);
  const e = node.effect;
  switch (e.kind) {
    case 'income': {
      const now = meter(state, tier).big('ducatsPerSec');
      const after = afterMeter()?.big('ducatsPerSec') ?? null;
      return {
        ...base,
        unit: 'ducatsPerSec',
        percentNow: effectPercent(e.perRank * rank),
        percentAfter: to === null ? null : effectPercent(e.perRank * to),
        ...(now.isZero() && (after === null || after.isZero()) ? { now: null, after: null } : { now, after }),
      };
    }
    case 'offlineCapSec':
      return {
        ...base,
        unit: 'offlineCapSec',
        now: meter(state, tier).num('offlineCapSec'),
        after: afterMeter()?.num('offlineCapSec') ?? null,
      };
    case 'startDucats': {
      // The action's own purse (`startPurse`), on the state now and on the state the rank leaves.
      const here = landOf(state.village.id);
      const next = nextLand(here);
      const land = next ?? here;
      const after = to === null ? null : startPurse({ ...state, legacyTree: { ...state.legacyTree, [id]: to } }, land);
      return {
        ...base,
        unit: 'startDucats',
        land: land.id,
        toNext: next !== null,
        now: startPurse(state, land),
        after,
      };
    }
    case 'autoBuy':
      return {
        ...base,
        unit: 'autoBuySec',
        now: e.everySec[rank - 1] ?? null,
        after: to === null ? null : (e.everySec[to - 1] ?? null),
      };
  }
}

/** A legacy rank the regalia buy now (cheap: ranks and prices only) — the regalia line's gain tone (M5-16 review). */
export function legacyAffordable(state: GameState): boolean {
  return LEGACY_NODES.some((n) => {
    const rank = state.legacyTree[n.id] ?? 0;
    return rank < n.maxRank && legacyPrice(n, rank) <= state.currencies.regalia;
  });
}

export interface LegacyView {
  readonly regalia: number;
  /** The «Господар» switch (`settings.autoBuy`). */
  readonly autoBuy: boolean;
  /** Every node in content order. */
  readonly rows: readonly LegacyRowView[];
}

export function legacyView(state: GameState): LegacyView {
  return {
    regalia: state.currencies.regalia,
    autoBuy: state.settings.autoBuy,
    rows: LEGACY_NODE_IDS.map((id) => legacyRowView(state, id)),
  };
}

// ——— The lands of the kin ———

export interface LandRowView {
  readonly id: VillageId;
  readonly number: number;
  readonly nameKey: string;
  readonly bloomedAt: number;
}

/** The `index`-th land of the kin (in the order they bloomed); null past the last. */
export function landRowView(state: GameState, index: number): LandRowView | null {
  const c = state.completedVillages[index];
  if (!c) return null;
  const land = landOf(c.id);
  return { id: c.id, number: land.number, nameKey: land.nameKey, bloomedAt: c.bloomedAt };
}

export interface LandsView {
  readonly count: number;
  /** The lands' share of all income (source `lands`), as a shown percent. */
  readonly incomePercent: number;
  /** `claimTribute`'s refusal; null — it can be pressed. Rows: `landRowView(state, i)` for i < count. */
  readonly blocked: 'locked' | 'notReady' | null;
}

/** The lands block. Tick-stable (`notReady` turns once, on the first tick after a claim). */
export function landsView(state: GameState): LandsView {
  const count = state.completedVillages.length;
  return {
    count,
    incomePercent: effectPercent(count * PRESTIGE.tributeIncomeShare),
    blocked: count === 0 ? 'locked' : tributeGlory(state).isZero() ? 'notReady' : null,
  };
}

/** The tribute pool — per tick. */
export interface TributeView {
  /** Glory «Забрати» pays now. */
  readonly tribute: Big;
  /** Seconds until the pool stops growing (0: full); null with no land. */
  readonly toCapSec: number | null;
  /** The pool at its cap («до X»), at the income now. */
  readonly atCap: Big;
}

export function tributeView(state: GameState): TributeView {
  const capMs = PRESTIGE.tributeCapSec * MS_PER_SEC;
  const waitedMs = Math.max(0, state.time.lastSeen - state.tribute.claimedAt);
  return {
    ...tributePool(state),
    toCapSec: state.completedVillages.length === 0 ? null : Math.max(0, capMs - waitedMs) / MS_PER_SEC,
  };
}

// ——— The nets (land 2) ———

export interface NetsView {
  /** The mechanic step and the nets it lets stand at once. */
  readonly step: number;
  readonly nets: number;
  readonly catchTotal: number;
  /** The catch at which the next step opens; null at the last. */
  readonly nextStepAt: number | null;
  /** The Bloom's catch goal. */
  readonly goal: number;
  /** Open slots with no net. */
  readonly free: number;
  readonly water: WaterLevel;
  /** The next change of the water within the longest тоня from now; null when it holds that long. */
  readonly waterNext: WaterLevel | null;
  readonly waterNextAt: number | null;
}

/** How far ahead the water forecast looks: the longest тоня (a net set now stands that long at most). */
export const NETS_HORIZON_SEC = Math.max(...NETS.tones.map((t) => t.durationSec));

/** The nets block; null outside a land of the nets. Tick-stable within a water slot. */
export function netsView(state: GameState): NetsView | null {
  const v = state.village;
  if (!isNetsVillage(v)) return null;
  const m = v.mechanic;
  const step = stepOf(m);
  const at = state.time.lastSeen;
  const horizon = NETS_HORIZON_SEC * MS_PER_SEC;
  const change = waterChanges(state.seed, at, at + horizon, step.step)[0];
  const land = landOf(v.id);
  return {
    step: step.step,
    nets: step.nets,
    catchTotal: m.catchTotal,
    nextStepAt: NETS.steps.find((s) => s.step === step.step + 1)?.fromCatch ?? null,
    goal: land.bloomGoal.n,
    free: m.slots.filter((x, i) => i < step.nets && x.kind === 'idle').length,
    water: waterAt(state.seed, at, step.step),
    waterNext: change?.to ?? null,
    waterNextAt: change?.at ?? null,
  };
}

export interface NetSlotView {
  readonly slot: number;
  /** `closed`: past the step's nets. */
  readonly kind: 'closed' | 'idle' | 'set' | 'ready';
  readonly tone: ToneId | null;
  readonly until: number | null;
  /** The catch and ducats fixed at the set (paid on the haul). */
  readonly catch: number | null;
  readonly ducats: Big | null;
}

export function netSlotView(state: GameState, slot: number): NetSlotView {
  const v = state.village;
  const x = isNetsVillage(v) ? v.mechanic.slots[slot] : undefined;
  const open = isNetsVillage(v) && slot < stepOf(v.mechanic).nets;
  if (x === undefined || x.kind === 'idle' || !open)
    return { slot, kind: open ? 'idle' : 'closed', tone: null, until: null, catch: null, ducats: null };
  const n = x.net;
  return { slot, kind: x.kind, tone: n.tone, until: n.until, catch: n.catch, ducats: n.ducats };
}

export interface ToneRowView {
  readonly id: ToneId;
  readonly nameKey: string;
  readonly durationSec: number;
  readonly fromStep: number;
  /** Open at the step (`setNets` refuses a closed тоня as `locked`). */
  readonly open: boolean;
}

export function toneRowView(state: GameState, id: ToneId): ToneRowView {
  const t = toneOf(id);
  if (!t) throw new Error(`kray: no тоня ${id}`);
  const v = state.village;
  const step = isNetsVillage(v) ? stepOf(v.mechanic).step : 0;
  return { id, nameKey: t.nameKey, durationSec: t.durationSec, fromStep: t.fromStep, open: t.fromStep <= step };
}

/** What a net of `id` set now would bring — exactly what `setNets` stores (per tick: the water ahead slides). */
export function tonePreview(state: GameState, id: ToneId): NetPreview {
  return netPreview(state, id);
}
