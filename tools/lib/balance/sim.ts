// The balance simulator (SPEC §12.3; plan M1-14, Q10). A greedy bot plays the real core — no copy of any formula — on
// the session rhythm of src/content/pacing.ts: two 7-minute sessions a day, a tap every 2 s, offline between sessions.
// Each step it presses MAX on the best target (for ducats the core's `bestBuy` of ×1 — the «Найвигідніше» mark, soonest
// payback incl. the wait for the price on the steady income, UI-02; the lowest open Sich building for glory)
// and hires Cossacks while they are cheap. After every step and press it claims each finished quest — the step of
// «Наказ кошового» and the chore — through the real `claimQuest` action (M2-27; a quest claim is not an «дія», SPEC
// §12.3, so it is counted apart). Raids (M3-08): at every step it claims what came back before its purchases
// (`claimRaid`; «Забрати все» = `claimAllRaids` when two or more are back) and, after them, fills each free slot with
// the offer of the highest expected loot (`bestRaid`: the hires of the step count). «Ще раз» is immediate, like the real
// button (claim + the same tier in one tap): taken at the claim, before the purchases, when the tier that came back is
// the best at that moment — by design, not an ordering slip. A raid start and a raid claim are actions (SPEC §12.3),
// counted apart from the economy's (owner 2026-11-24: the 5–15 corridor is purchases and hires; raids have their own cap).
// Culture and heroes (M4-09): after the raids and before the Sich it buys the rank / level of the best payback in
// «glory minutes» (culture-policy.ts) — an economy action, counted in the 5–15 (SPEC §12.3).
// Lands 1–2 (M5-10, plan Q18; `resettle: true`): on the first step with the Bloom it moves to the next land
// (`applyPrestige`), spends the regalia on the legacy tree by payback in days (legacy-policy.ts) and plays on; in land 2
// it hauls the ready nets and sets the longest тоня that is back before the next session (`netTone`), and «Господар»
// (once learned) buys on its store cadence while a session is open — a store step, not a player action (counted apart).
// Net sets/hauls are counted apart from the economy actions, like the raids'. Land 1's numbers do not depend on it.
// It logs actions, «відчутні» purchases and novelties (SPEC §2.4: story beats, chain steps, plan Q6; the first raid,
// each relic, each raid tier), milestone times, bloom and the raid ledger. Deterministic: the same options give the
// same result, byte for byte.
// Monetization (M8-09, plan Q6/Q16): with `daily` it claims the calendar and the daily/weekly sets (bonus, chest) as a
// session opens and before it closes, through the real actions (not «дії»: claims). Both profiles spend the pysanky
// they earned on the sinks by Q6's order (`sinks`, monetization-policy.ts; `buySink`, so the preview is the grant);
// profile `ads` also watches every rewarded placement as far as two sessions a day allow (`adReward`, proof `rewarded`, rights `noAds: false`):
// the return window's ×2 and a raid's ×2 at their claims, the rest one per step as cooldowns let it. Sink purchases and
// ads are counted apart from every action corridor. The 3rd slot opens the raid action gate to 2 × slots (Q6).
import { CULTURE_BRANCHES, CULTURE_NODES } from '../../../src/content/culture.ts';
import { HEROES, type HeroId } from '../../../src/content/heroes.ts';
import { FARM, SICH } from '../../../src/content/economy.ts';
import { landOf, nextLand, type VillageId } from '../../../src/content/lands.ts';
import { LEGACY_NODES, legacyPrice, type LegacyNodeId } from '../../../src/content/legacy-tree.ts';
import { NETS, type ToneId } from '../../../src/content/villages/velykyi-luh.ts';
import { PACING, type NoveltyKind } from '../../../src/content/pacing.ts';
import { RAID_TIER_IDS, type RaidTierId } from '../../../src/content/raids.ts';
import { ADS, type AdPlacement, type SinkId } from '../../../src/content/monetization.ts';
import type { RelicId } from '../../../src/content/relics.ts';
import { SICH_BUILDINGS } from '../../../src/content/sich.ts';
import { autoBuyEveryMs, autoBuyStep } from '../../../src/core/auto-buy.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { applyAction, type Action } from '../../../src/core/actions.ts';
import type { Big } from '../../../src/core/big.ts';
import { bulkCost, cost, tier, type Priced } from '../../../src/core/economy.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import {
  collectModifiers,
  cultureBranchOpen,
  dealBuildingAt,
  sichUnlocked,
  steadyModifiers,
  type Modifiers,
  type ScalarField,
  weatherMultAt,
} from '../../../src/core/modifiers.ts';
import { cultureAsked, cultureChoice, dayValue, expectedLoot, flavourChoice } from './culture-policy.ts';
import { emptySplit, sampleAway, sampleOnline, type IncomeSplit } from './income-split.ts';
import { claimable, flightToCatch, newsPick, visitToTap } from './meta-policy.ts';
import { STORK } from '../../../src/content/meta.ts';
import { newsView } from '../../../src/core/meta-selectors.ts';
import { newsWaiting } from '../../../src/core/systems/daily.ts';
import { newsRef } from '../../../src/core/systems/meta-actions.ts';
import { legacyChoice, type LegacyContext } from './legacy-policy.ts';
import { bestOffer } from '../../../src/core/hint-selectors.ts';
import { tick } from '../../../src/core/offline.ts';
import { visibleSichIds } from '../../../src/core/selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { canHire } from '../../../src/core/systems/army.ts';
import { bloomStatus } from '../../../src/core/systems/bloom.ts';
import { chainQuest, choreQuest, questRef } from '../../../src/core/systems/quests.ts';
import { culturePrice, heroPrice } from '../../../src/core/systems/culture.ts';
import { regaliaLifetime } from '../../../src/core/systems/prestige.ts';
import { canStart, openSlotCount, previewRaid } from '../../../src/core/systems/raids.ts';
import {
  BOT_RIGHTS,
  DAILY_CLAIMS,
  newsAdMode,
  nextAd,
  PAYER_BASKET,
  payerPurchases,
  pysankyKey,
  raidAdMode,
  returnAdMode,
  sinkChoice,
  watchesAds,
  type PysankyKey,
  type Profile,
} from './monetization-policy.ts';
import { isNetsVillage, netsStepAt } from '../../../src/core/systems/village-mechanics/nets.ts';
import { isWindLand, quietSeed, stormStarts } from '../../../src/core/systems/village-mechanics/wind.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { hash32 } from '../../../src/core/rng.ts';

const MS = 1000;
/** The income split is sampled once per this many seconds of a session. */
const SPLIT_EVERY_SEC = 60;

/** Whether the weather of the state's time lifts a building that stands (the bot «sees» its first weather bonus). */
const weatherSeen = (s: GameState): boolean =>
  landOf(s.village.id).buildingIds.some(
    (id) => levelOf(s.village, id) > 0 && weatherMultAt(s, s.time.lastSeen, id) > 1,
  );

const HOUR_MS = 3600 * MS;

const DAY_MS = 24 * HOUR_MS;
/** The bot hires while the Cossacks cost at most this share of its ducats (keeps the farm growing first). */
const HIRE_SHARE = 0.25;
/** Safety bound on presses per 2-s step (each press is one action; the loop ends when nothing is affordable). */
const MAX_PRESSES_PER_STEP = 40;
/**
 * Monday 2026-03-02 00:00 UTC: day 0 of a run by default — no holiday within the run's 18 days, and not winter (so
 * «Колядки» is off). `--start-date` moves it; the schedules (wind, weather, stork, visitors) follow the date.
 */
export const DEFAULT_EPOCH = Date.UTC(2026, 2, 2);
/** Thursday 2026-12-24 (Святвечір): the worst case for the pysanky — Koliada's ×2 for two weeks, winter. */
export const KOLIADA_EPOCH = Date.UTC(2026, 11, 24);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `--start-date YYYY-MM-DD` as UTC midnight; throws on anything that is no date. */
export function parseStartDate(text: string): number {
  const t = ISO_DATE.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== text)
    throw new Error(`start-date: «${text}» is not a YYYY-MM-DD date`);
  return t;
}

export interface SimOptions {
  readonly seed: number;
  readonly days: number;
  readonly epoch?: number;
  /** Tap during sessions (default true). */
  readonly taps?: boolean;
  /** Start from this state at its `lastSeen` (tests); default: a new game at the first session. */
  readonly initial?: GameState;
  /** Stop at the end of the session in which the last land's bloom is reached (the first land's without `resettle`). */
  readonly stopAtBloom?: boolean;
  /** Move to the next land on the first session with the Bloom (M5-10, plan Q18); default false (land 1 only). */
  readonly resettle?: boolean;
  /**
   * Sessions the bot waits after the Bloom before it moves (default 0: the move at the step the Bloom is reached;
   * 2 = «якби чекав день»: the regalia of a longer land 1 against a day lost).
   */
  readonly resettleDelaySessions?: number;
  /** The legacy tree: by payback in days (default), none, or a fixed order of nodes (a measurement lever). */
  readonly legacy?: 'best' | 'none' | readonly LegacyNodeId[];
  /** «Господар» buys while a session is open (default true; false = a measurement lever). */
  readonly autoBuy?: boolean;
  /** Who plays (M8-09, M8-15): `free` (default), `ads` (every rewarded placement at its limit) or `payer` (ads + purchases). */
  readonly profile?: Profile;
  /** Claim the calendar and the daily/weekly sets as sessions open and close (default true; false = a lever). */
  readonly daily?: boolean;
  /** Spend the pysanky on the sinks by Q6's order, in every profile (default true; false = a lever). */
  readonly sinks?: boolean;
  /**
   * Play M6's meta (default true; false = a lever): catch the stork, tap the visitors, answer the news, claim the
   * achievements (and, with ads, watch their placements). The weather, the deal and the holidays are the core's.
   */
  readonly meta?: boolean;
}

/** The M6 records of SPEC §2.4: what the run first met, by the session it met it in (report only). */
export type MetaFirst = 'stork' | 'weather' | 'visitor' | 'deal' | 'news' | 'achievement';

export interface Novelty {
  readonly session: number;
  /** Seconds since the start of the run. */
  readonly t: number;
  readonly kind: NoveltyKind;
  readonly ref: string;
}

export interface SessionLog {
  readonly index: number;
  /** Seconds since the start of the run. */
  readonly start: number;
  /**
   * Economy actions: purchase presses, hires and culture / hero presses (the 5–15 corridor, SPEC §2.3, §12.3). Raid
   * actions are in `raids`.
   */
  readonly actions: number;
  /** Of `actions`: culture ranks and hero presses (M4-09). */
  readonly culture: number;
  /** Hero presses by hero (at most one each: the picker, once a session). */
  readonly heroPresses: Readonly<Partial<Record<HeroId, number>>>;
  readonly noticeable: number;
  /** Noticeable purchases made at the session's first step, i.e. from what the offline time brought. */
  readonly noticeableAtOpen: number;
  /** Quests claimed (`claimQuest`); not counted in `actions`. */
  readonly claims: { readonly chain: number; readonly chore: number };
  /** Chore claims that paid a reward (the rest, past CHORES.maxClaimsPerDay, only move the counter). */
  readonly choreRewards: number;
  /**
   * Raid actions (SPEC §12.3; not in `actions`): starts and claims (a «Забрати все» counts one per slot); `again` —
   * starts by «Ще раз» (the claimed slot sent to the same tier), `claimAll` — taps of «Забрати все».
   */
  readonly raids: {
    readonly starts: number;
    readonly claims: number;
    readonly again: number;
    readonly claimAll: number;
  };
  /** Nets set and hauled in land 2 (apart from `actions`, like the raids). */
  readonly nets: { readonly sets: number; readonly hauls: number };
  /** Purchases of «Господар» (a store step while the session is open; not in `actions`). */
  readonly auto: number;
  /** Raid slots open at the session's end (3 once the slot is bought: the raid action gate is 2 × slots, Q6). */
  readonly openSlots: number;
  /** Rewarded ads watched (profile `ads`); not in `actions`. */
  readonly ads: number;
}

/** A land the run lived in. */
export interface LandLog {
  readonly id: VillageId;
  /** Seconds since the start of the run the land was entered (0: land 1). */
  readonly enteredSec: number;
  /** The session (1-based) it was entered in. */
  readonly enteredSession: number;
  readonly bloomSec: number | null;
  readonly bloomSession: number | null;
  /** Ducats earned in the land from its entry up to its Bloom (to the run's end without one): its own lifetime. */
  readonly earnedDucats: number;
  /** Raid loot (ducats) claimed in the land over the same span. */
  readonly raidDucats: number;
}

/** One move between lands. */
export interface ResettleLog {
  readonly session: number;
  readonly sec: number;
  readonly from: VillageId;
  readonly to: VillageId;
  /** The regalia the move gave. */
  readonly regalia: number;
  /** The lifetime ducats of the land left (with the waiting return report). */
  readonly lifetime: number;
}

/** One legacy rank bought. */
export interface LegacyLog {
  readonly session: number;
  readonly sec: number;
  readonly id: LegacyNodeId;
  readonly to: number;
  readonly price: number;
}

/** One claim of the tribute glory of the lands of the kin (M5-10; the bot claims it when a session opens). */
export interface TributeLog {
  readonly session: number;
  readonly sec: number;
  readonly glory: number;
}

/** One raid claimed by the bot. */
export interface RaidClaimLog {
  readonly session: number;
  /** Seconds since the start of the run. */
  readonly t: number;
  readonly slot: number;
  readonly tier: RaidTierId;
  readonly success: boolean;
  readonly ducats: number;
  readonly glory: number;
  readonly pysanky: number;
  readonly relic: RelicId | null;
}

/** One day of the run (its sessions and the offline time before them), sampled at the end of its last session. */
export interface DayLog {
  readonly day: number;
  /** The land the day closed in (a move day counts to the land entered). */
  readonly land: VillageId;
  /** Ducats earned that day (lifetime: income, offline returns, rewards, loot). */
  readonly earnedDucats: number;
  readonly raidDucats: number;
  readonly raidsClaimed: number;
  readonly raidsWon: number;
  readonly pysanky: number;
  /** Steady modifiers at the end of the day: loot grows with both (a raid is «seconds of income» × lootMult). */
  readonly lootMult: number;
  readonly incomeMult: number;
  /** Glory paid that day for culture ranks, hero levels and Sich levels (their prices, M4-09). */
  readonly glorySpent: { readonly culture: number; readonly heroes: number; readonly sich: number };
  /** Every scalar steady modifier at the end of the day (the M4 sources shown by day, SPEC §12.3). */
  readonly modifiers: Readonly<Record<ScalarField, number>>;
  /** Pysanky by source (> 0) and by sink (< 0) that day (M8-09); `other` — story beats and the rest. */
  readonly pysankyBy: Readonly<Partial<Record<PysankyKey, number>>>;
  /** Pysanky held at the end of the day. */
  readonly pysankyHeld: number;
  /** Rewarded ads watched that day, by placement. */
  readonly ads: Readonly<Partial<Record<AdPlacement, number>>>;
  /** Storks caught that day. */
  readonly storks: number;
  /** Of the pysanky of play (raids, stork, news): what the holiday and «Колядки» added. */
  readonly seasonPysanky: number;
}

/** One sink bought (M8-09). */
export interface SinkLog {
  readonly session: number;
  readonly sec: number;
  readonly id: SinkId;
  readonly pysanky: number;
}

export interface SimResult {
  readonly seed: number;
  readonly profile: Profile;
  /** Whether the bot spent its pysanky on the sinks (free with `sinks`): the pysanky gates hold only then. */
  readonly spends: boolean;
  readonly days: number;
  readonly firstPurchaseSec: number | null;
  readonly firstRaidSec: number | null;
  readonly bloomSec: number | null;
  readonly bloomSession: number | null;
  readonly sessions: readonly SessionLog[];
  readonly novelties: readonly Novelty[];
  /** `<building>@<level>` → seconds since start when that milestone level was first reached. */
  readonly milestones: Readonly<Record<string, number>>;
  /** Share of all ducats earned that came from offline returns (0..1). */
  readonly offlineShare: number;
  /** Every raid the bot claimed, in order. */
  readonly raidClaims: readonly RaidClaimLog[];
  readonly dayLog: readonly DayLog[];
  /** The lands lived in, in order (one without `resettle`). */
  readonly lands: readonly LandLog[];
  readonly resettles: readonly ResettleLog[];
  readonly legacy: readonly LegacyLog[];
  readonly tribute: readonly TributeLog[];
  /** Every sink bought, in order (M8-09). */
  readonly sinks: readonly SinkLog[];
  /** Session (1-based) of the first of each M6 system the run met. */
  readonly metaFirsts: Readonly<Partial<Record<MetaFirst, number>>>;
  /** Passive income and glory and what the temporary multipliers added to them. */
  readonly income: Readonly<IncomeSplit>;
  /** The game at the end of the run (save fixtures are captured from it: tools/capture-save.ts). */
  readonly final: GameState;
}

/** Session start times (ms) for `days` days from `epoch`, on the pacing hours. */
export function sessionStarts(epoch: number, days: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < days; d += 1)
    for (const h of PACING.sessionStartHours) out.push(epoch + d * DAY_MS + h * HOUR_MS);
  return out;
}

/** The session (1-based) a novelty at time `t` belongs to: the one running at `t`, or the next one (an offline event is
 * seen when the player comes back). */
export function sessionOf(t: number, starts: readonly number[]): number {
  const sessionMs = PACING.sessionSec * MS;
  for (let i = 0; i < starts.length; i += 1) {
    const s = starts[i] ?? 0;
    if (t < s + sessionMs) return i + 1;
  }
  return starts.length + 1;
}

const FARM_TIERS = FARM.milestones.map((m) => m.level);

/**
 * The milestone levels a press from `from` to `to` crossed, by the core's tier rule (`TierReached` names only the
 * top one: 9 → 26 crosses 10 and 25). A tier is a novelty once it is seen, skipped or not.
 */
export function crossedTiers(from: number, to: number, milestoneLevels: readonly number[]): number[] {
  const out: number[] = [];
  for (let t = tier(from, milestoneLevels) + 1; t <= tier(to, milestoneLevels); t += 1) {
    const level = milestoneLevels[t - 1];
    if (level !== undefined) out.push(level);
  }
  return out;
}

const isNoticeable = (e: GameEvent): boolean =>
  (e.type === 'BuildingUpgraded' && e.from === 0) ||
  (e.type === 'SichUpgraded' && e.from === 0) ||
  e.type === 'TierReached' ||
  (e.type === 'CossackHired' && e.total === e.n);

/**
 * Glory or ducat price of the next level of a building, cached per building, level, scale and price multiplier for
 * the whole run (M4-09 perf: the full row views priced every candidate in `Big` on every press). The same `bulkCost`
 * the row view's ×1 offer shows, so the bot ranks by the very numbers the player sees: as a plain number where it is
 * finite, the `Big` kept for the compare past a double (later lands).
 */
interface NextPrice {
  readonly n: number;
  readonly big: Big;
}
type PriceCache = Map<string, NextPrice>;
function nextPrice(cache: PriceCache, b: Priced, id: string, level: number, scale: number, mult: number): NextPrice {
  const key = `${id}@${String(level)}×${String(scale)}×${String(mult)}`;
  let p = cache.get(key);
  if (p === undefined) {
    const big = bulkCost(b, level, 1, scale, mult);
    p = { n: big.toNumber(), big };
    cache.set(key, p);
  }
  return p;
}

/** Orders two prices: as numbers while both are finite, else through `Big` (a double overflows to Infinity). */
function priceCmp(a: NextPrice, b: NextPrice): number {
  return Number.isFinite(a.n) && Number.isFinite(b.n) ? a.n - b.n : a.big.cmp(b.big);
}

/**
 * Most Cossacks the bot hires now: as many as food allows, while they cost ≤ HIRE_SHARE of the ducats. The first
 * Cossack, while the chain asks for him («Найми першого козака», SPEC §2.4), is hired as soon as he is paid for: a
 * guided player follows the highlighted step, and the scouting raid waits on him (first raid < 3 min, SPEC §2.3; M3-08).
 */
function hireCount(s: GameState, now: number): number {
  const q = chainQuest(s);
  const asks = q !== null && !q.done && q.goal.kind === 'count' && q.goal.stat === 'hires';
  const first = s.army.infantry === 0 && asks;
  // Past land 1 the Cossacks carried over make every hire dear (price × the land's scale): a step that asks for hires is
  // followed as soon as they are paid for, not held back by the budget share (the guided player), or it stalls the chain.
  const left = asks && landOf(s.village.id).number > 1 ? q.target - q.progress : 0;
  const asked = first ? 1 : left;
  const budget = s.currencies.ducats.mul(HIRE_SHARE);
  let n = 0;
  for (;;) {
    const c = canHire(s, n + 1, now);
    if (!c.ok || (c.cost.gt(budget) && n + 1 > asked)) return n;
    n += 1;
  }
}

/**
 * The raid the bot sends from `slot` (null: none can start): the offer of the highest expected loot, chance ×
 * success + (1 − chance) × failure (`previewRaid`: the card's numbers, rumour included), ducats and glory each in
 * units of the 5-minute success. One raid per slot «till the next session» (SPEC §12.3): every tier (≤ 8 h) is back
 * before the next session (≈ 12 h later), so the biggest expected loot is the biggest of one raid. Relics are left out
 * of the value: the pity brings them on the raids ≥ 30 min the loot picks anyway.
 */
export function bestRaid(s: GameState, slot: number): RaidTierId | null {
  const [scout] = RAID_TIER_IDS;
  const ref = previewRaid(s, scout).success;
  // A currency whose reference is 0 has no unit to weigh it by: it is left out (the REWARD floor keeps both > 0 today).
  const refD = ref.ducats.toNumber();
  const refG = ref.glory.toNumber();
  let best: RaidTierId | null = null;
  let bestValue = -Infinity;
  for (const id of RAID_TIER_IDS) {
    if (!canStart(s, slot, id).ok) continue;
    const p = previewRaid(s, id);
    const ev = (k: 'ducats' | 'glory'): number => expectedLoot(p, k);
    const value = (refD > 0 ? ev('ducats') / refD : 0) + (refG > 0 ? ev('glory') / refG : 0);
    if (value > bestValue) {
      bestValue = value;
      best = id;
    }
  }
  return best;
}

/**
 * The тоня the bot sets (null: none fits): the longest one open at the mechanic's step (`catchTotal`) that is back before
 * the next session, `untilNextMs` away — a net is hauled once per session, so a longer тоня is a bigger haul (plan M5-10).
 */
export function netTone(catchTotal: number, untilNextMs: number): ToneId | null {
  const step = netsStepAt(NETS, catchTotal).step;
  let best: { id: ToneId; durationSec: number } | null = null;
  for (const t of NETS.tones)
    if (t.fromStep <= step && t.durationSec * MS <= untilNextMs && (!best || t.durationSec > best.durationSec))
      best = t;
  return best?.id ?? null;
}

/** A raid's ×2 by an ad (its ducats and glory, logged as claimed). */
const RAIDS_DOUBLE_MULT = ADS.placements.raidDouble.reward.mult;

/** `by` with `other` = what the day's change `total` holds beyond the booked actions (ticks, «Господар», beats). */
function withOther(by: Partial<Record<PysankyKey, number>>, total: number): Partial<Record<PysankyKey, number>> {
  const booked = Object.values(by).reduce((a, b) => a + b, 0);
  const other = total - booked + (by.other ?? 0);
  return other === 0 ? by : { ...by, other };
}

/** The scalar fields of `mods` (all but the per-building multipliers). */
function scalarFields(mods: Modifiers): Record<ScalarField, number> {
  // Rebuilt from the scalar fields' list, so a new field is a compile error here (per building: not a scalar).
  const fields: Record<ScalarField, number> = {
    incomeMult: mods.incomeMult,
    costMult: mods.costMult,
    cultureCostMult: mods.cultureCostMult,
    gloryMult: mods.gloryMult,
    powerMult: mods.powerMult,
    offlineMult: mods.offlineMult,
    offlineCapSec: mods.offlineCapSec,
    gloryCapSec: mods.gloryCapSec,
    lootMult: mods.lootMult,
    relicChanceMult: mods.relicChanceMult,
    raidTimeMult: mods.raidTimeMult,
    pysankyMult: mods.pysankyMult,
    fairMult: mods.fairMult,
  };
  return fields;
}

/**
 * The next press of the bot, or null when nothing is worth pressing now; culture and heroes only on `reviewCulture`.
 * The modifiers are folded once per press, and MAX is pressed only when it buys a level: money ≥ the next level's
 * price (what MAX's `maxAffordable` > 0 means).
 */
function nextAction(
  s: GameState,
  now: number,
  prices: PriceCache,
  reviewCulture: boolean,
  heroesPressed: ReadonlySet<HeroId>,
  /** Buy the M6-10 nodes by their rule (`flavourChoice`), and whether the land has bloomed. */
  meta: boolean,
  bloomed: boolean,
): Action | null {
  const hire = hireCount(s, now);
  if (hire > 0) return { type: 'hire', n: hire };
  // Culture and heroes after the raids (claimed before the presses) and before the Sich (culture-policy.ts).
  const culture = reviewCulture ? cultureChoice(s, heroesPressed) : null;
  if (culture) return culture.action;
  const flavour = reviewCulture && meta ? flavourChoice(s, bloomed) : null;
  if (flavour) return flavour;
  const village = landOf(s.village.id);
  // Glory: level the open Sich evenly (bloom wants all of them at 25), the cheaper first on a tie.
  const open = visibleSichIds(s)
    .flatMap((id) => {
      const b = SICH_BUILDINGS.find((x) => x.id === id);
      const level = s.village.sichLevels[id];
      if (!b || !sichUnlocked(b, s) || level >= SICH.levelMax) return [];
      return [{ b, level, price: nextPrice(prices, b, b.id, level, village.gloryScale, 1) }];
    })
    .sort((a, c) => a.level - c.level || priceCmp(a.price, c.price));
  const sich = open[0];
  if (sich && s.currencies.glory.gte(cost(sich.b, sich.level, village.gloryScale)))
    return { type: 'buySich', id: sich.b.id, mode: 'max' };
  // Ducats: the «Найвигідніше» mark of the ×1 picker (core `bestOffer`, UI-02) — the soonest payback of the next level
  // counting the wait for its price; MAX is pressed only once that level is affordable.
  const farm = bestOffer(s, 1);
  if (farm?.affordable) return { type: 'buyBuilding', id: farm.id, mode: 'max' };
  return null;
}

/** The seeds a player's device would draw one after another, the run's own first. */
function drawsOf(seed: number): () => number {
  let n = 0;
  return () => (n++ === 0 ? seed : hash32(seed, n));
}

export function simulate(options: SimOptions): SimResult {
  const taps = options.taps ?? true;
  const epoch = options.initial
    ? options.initial.time.lastSeen - PACING.sessionStartHours[0] * HOUR_MS
    : (options.epoch ?? DEFAULT_EPOCH);
  const starts = sessionStarts(epoch, options.days);
  const t0 = starts[0] ?? epoch;
  let state = options.initial ?? createInitialState({ seed: quietSeed(drawsOf(options.seed), t0), now: t0 });
  const church = SICH_BUILDINGS.find((b) => b.id === 'church');
  const sec = (t: number): number => Math.round((t - t0) / MS);
  const delaySessions = options.resettleDelaySessions ?? 0;
  const gapSec = DAY_MS / PACING.sessionsPerDay / MS;
  const profile = options.profile ?? 'free';
  const daily = options.daily ?? true;
  const sinks = options.sinks ?? true;
  const ads = watchesAds(profile);
  const spendAll = profile === 'payer';
  const meta = options.meta ?? true;
  const metaFirsts: Partial<Record<MetaFirst, number>> = {};
  const income = emptySplit();
  /** The day's storks caught and the pysanky the holiday and «Колядки» added. */
  let dayStorks = 0;
  let daySeason = 0;
  const first = (id: MetaFirst, t: number): void => {
    metaFirsts[id] ??= sessionOf(t, starts);
  };
  let lastBasketAt: number | null = null;

  const novelties: Novelty[] = [];
  const prices: PriceCache = new Map();
  const seen = new Set<string>();
  const milestones: Record<string, number> = {};
  const sessions: SessionLog[] = [];
  let firstPurchase: number | null = null;
  let firstRaid: number | null = null;
  const raidClaims: RaidClaimLog[] = [];
  const dayLog: DayLog[] = [];
  // `carried`: the day's ducats earned in a land left that day (the move resets the lifetime, M6-02).
  const day = {
    lifetime: state.village.lifetimeDucats.toNumber(),
    carried: 0,
    raidDucats: 0,
    claimed: 0,
    won: 0,
    pysanky: 0,
  };
  // The day's pysanky ledger (by action), the pysanky held as it began, and the ads it watched.
  let pysankyBy: Partial<Record<PysankyKey, number>> = {};
  let pysankyAtDay = state.currencies.pysanky;
  let adsBy: Partial<Record<AdPlacement, number>> = {};
  let sessionAds = 0;
  const sinkLog: SinkLog[] = [];
  const spent = { culture: 0, heroes: 0, sich: 0 };
  let bloom: number | null = null;
  let bloomSession: number | null = null;
  interface MutableLand {
    id: VillageId;
    enteredSec: number;
    enteredSession: number;
    bloomSec: number | null;
    bloomSession: number | null;
    earnedDucats: number;
    raidDucats: number;
  }
  const lands: MutableLand[] = [
    {
      id: state.village.id,
      enteredSec: 0,
      enteredSession: 1,
      bloomSec: null,
      bloomSession: null,
      earnedDucats: 0,
      raidDucats: 0,
    },
  ];
  const resettles: ResettleLog[] = [];
  const legacy: LegacyLog[] = [];
  const tribute: TributeLog[] = [];
  const here = (): MutableLand => {
    const l = lands.at(-1);
    if (!l) throw new Error('sim: no land');
    return l;
  };
  /** The run is over for `stopAtBloom`: the last land's Bloom (the first's without `resettle`). */
  const finished = (): boolean =>
    options.resettle === true
      ? here().bloomSec !== null && nextLand(landOf(state.village.id)) === null
      : bloom !== null;
  let offlineDucats = 0;
  // Ducats earned in the lands left behind, and the lifetime the land at hand began with (the move resets it).
  let earnedPrior = 0;
  let landBase = state.village.lifetimeDucats.toNumber();

  const note = (t: number, kind: NoveltyKind, ref = ''): void => {
    const key = `${kind}:${ref}`;
    if (seen.has(key)) return;
    seen.add(key);
    novelties.push({ session: sessionOf(t, starts), t: sec(t), kind, ref });
  };

  /** Logs the events of one core call; returns how many of them were noticeable purchases. */
  const record = (events: readonly GameEvent[], t: number): number => {
    let noticeable = 0;
    for (const e of events) {
      if (isNoticeable(e)) noticeable += 1;
      switch (e.type) {
        case 'BuildingUpgraded':
          if (firstPurchase === null) {
            firstPurchase = sec(t);
            note(t, 'firstPurchase');
          }
          if (e.from === 0) note(t, 'building', e.id);
          for (const level of crossedTiers(e.from, e.to, FARM_TIERS)) {
            milestones[`${e.id}@${String(level)}`] ??= sec(t);
            note(t, 'tier', `${e.id}@${String(level)}`);
          }
          break;
        case 'SichUpgraded':
          if (e.from === 0) note(t, 'sichBuilding', e.id);
          for (const level of crossedTiers(e.from, e.to, SICH.milestones))
            note(t, 'sichTier', `${e.id}@${String(level)}`);
          break;
        case 'CossackHired':
          if (e.total === e.n) note(t, 'firstHire');
          break;
        case 'StoryBeatReached':
          note(t, 'storyBeat', e.id);
          break;
        case 'RaidStarted':
          if (firstRaid === null) {
            firstRaid = sec(t);
            note(t, 'firstRaid');
          }
          note(t, 'raidTier', e.tier);
          break;
        case 'RelicFound':
          note(t, 'firstRelic', e.id);
          break;
        case 'HeroJoined':
          note(t, 'heroJoined', e.id);
          break;
        case 'CultureBought':
          if (e.from === 0) note(t, 'cultureNode', e.id);
          break;
        case 'LegacyBought':
          if (e.from === 0) note(t, 'legacyNode', e.id);
          break;
        case 'NetsSet':
          note(t, 'netsFirst');
          break;
        case 'NetsHauled': {
          const v = state.village;
          if (isNetsVillage(v)) note(t, 'mechanicStep', `step${String(netsStepAt(NETS, v.mechanic.catchTotal).step)}`);
          break;
        }
        default:
      }
    }
    return noticeable;
  };

  const afterStep = (t: number): void => {
    if (church && sichUnlocked(church, state)) note(t, 'churchOpen');
    for (const b of CULTURE_BRANCHES) if (cultureBranchOpen(b, state)) note(t, 'cultureBranch', b.id);
    const land = here();
    if (land.bloomSec === null && bloomStatus(state).reached) {
      land.bloomSec = sec(t);
      land.bloomSession = sessionOf(t, starts);
      land.earnedDucats = state.village.lifetimeDucats.toNumber() - landBase;
      if (lands.length === 1) {
        bloom = land.bloomSec;
        bloomSession = land.bloomSession;
      }
      note(t, 'bloom', lands.length === 1 ? '' : land.id);
    }
  };

  const advanceTo = (t: number): number => {
    // A storm seen with a windmill standing (on- or offline) is a novelty of the session it is seen in.
    const land = landOf(state.village.id);
    if (!seen.has('firstStorm:') && isWindLand(land) && levelOf(state.village, land.mechanic.building) > 0) {
      const storms = stormStarts(state.seed, state.time.lastSeen, t, land);
      const first = storms[0];
      if (first !== undefined) note(first, 'firstStorm');
    }
    const r = tick(state, t);
    state = r.state;
    return record(r.events, t);
  };

  /** Adds the glory prices of the culture, hero and Sich levels in `events` (bought on `before`) to the day. */
  const logSpent = (before: GameState, events: readonly GameEvent[]): void => {
    const v = landOf(before.village.id);
    for (const e of events) {
      if (e.type === 'CultureBought') {
        const node = CULTURE_NODES.find((n) => n.id === e.id);
        if (node)
          spent.culture += culturePrice(
            node,
            e.from,
            v.gloryScale,
            collectModifiers(before, before.time.lastSeen).cultureCostMult,
          ).toNumber();
      } else if (e.type === 'HeroLevelled') {
        const hero = HEROES.find((h) => h.id === e.id);
        if (hero) spent.heroes += heroPrice(hero, e.from, e.to - e.from, v.gloryScale).toNumber();
      } else if (e.type === 'SichUpgraded') {
        const b = SICH_BUILDINGS.find((x) => x.id === e.id);
        if (b) spent.sich += bulkCost(b, e.from, e.to - e.from, v.gloryScale).toNumber();
      }
    }
  };

  /** The pysanky `next` holds over `state`, booked to `action`'s key. */
  const book = (action: Action, next: GameState): void => {
    const d = next.currencies.pysanky - state.currencies.pysanky;
    if (d === 0) return;
    const key = pysankyKey(action);
    pysankyBy[key] = (pysankyBy[key] ?? 0) + d;
  };

  /** The pysanky each slot's last claim granted (`RaidClaimed`: the holiday and «Колядки» counted). */
  const claimedPysanky = new Map<number, number>();

  const act = (action: Action, t: number): { ok: boolean; noticeable: number } => {
    const r = applyAny(state, action, t, BOT_RIGHTS);
    if (r.events.some((e) => e.type === 'ActionRejected')) return { ok: false, noticeable: 0 };
    logSpent(state, r.events);
    book(action, r.state);
    state = r.state;
    for (const e of r.events)
      if (e.type === 'RaidClaimed') claimedPysanky.set(e.slot, e.granted.pysanky);
      else if (e.type === 'StorkCaught') {
        dayStorks += 1;
        first('stork', t);
        if (e.granted.currency === 'pysanky') daySeason += e.granted.amount - STORK.pysanky;
      } else if (e.type === 'VisitorTapped') first('visitor', t);
      else if (e.type === 'NewsAnswered') {
        first('news', t);
        const mult = action.type === 'adReward' ? ADS.placements.news.reward.mult : 1;
        if (e.granted?.currency === 'pysanky') daySeason += e.granted.amount - mult;
      } else if (e.type === 'AchievementClaimed') first('achievement', t);
      else if (e.type === 'AdRewarded') {
        adsBy[e.placement] = (adsBy[e.placement] ?? 0) + 1;
        sessionAds += 1;
      } else if (e.type === 'SinkBought')
        sinkLog.push({ session: sessionOf(t, starts), sec: sec(t), id: e.id, pysanky: e.pysanky });
    return { ok: true, noticeable: record(r.events, t) };
  };

  interface RaidCounts {
    starts: number;
    claims: number;
    again: number;
    claimAll: number;
  }
  /** Logs the claim of the returned raid in `slot` of `before` (the state the claim was made on). */
  const logClaim = (before: GameState, slot: number, t: number, mult = 1): void => {
    const x = before.raids.slots[slot];
    if (x?.kind !== 'returned') return;
    const { success, loot, tier: tierId } = x.raid;
    const ducats = loot.ducats.toNumber() * mult;
    const pysanky = claimedPysanky.get(slot) ?? 0;
    daySeason += pysanky - loot.pysanky;
    raidClaims.push({
      session: sessionOf(t, starts),
      t: sec(t),
      slot,
      tier: tierId,
      success,
      ducats,
      glory: loot.glory.toNumber() * mult,
      pysanky,
      relic: loot.relic,
    });
    day.raidDucats += ducats;
    if (here().bloomSec === null) here().raidDucats += ducats;
    day.claimed += 1;
    day.won += success ? 1 : 0;
    day.pysanky += pysanky;
  };
  /** Starts the best raid from `slot` if one can start; whether it did. */
  const sendRaid = (slot: number, t: number, counts: RaidCounts): RaidTierId | null => {
    const tierId = bestRaid(state, slot);
    if (tierId === null || !act({ type: 'startRaid', slot, tier: tierId }, t).ok) return null;
    counts.starts += 1;
    return tierId;
  };
  /**
   * Claims the raids that are back, before the purchases (their loot is spent at once): «Забрати все» when two or more
   * are; one alone is sent again at once by «Ще раз» (plan §0.1 П12) when the tier it came back from is the best right
   * now. Deliberately immediate, like the real button (one tap: claim + start): it does not wait for the step's hires,
   * so it may send the tier a post-hire `bestRaid` would have topped — a player tapping «Ще раз» does the same. Counts
   * one raid action per slot claimed and one per start (SPEC §12.3).
   */
  const claimRaids = (t: number, counts: RaidCounts): void => {
    const back = new Map<number, RaidTierId>();
    for (const [i, x] of state.raids.slots.slice(0, openSlotCount(state)).entries())
      if (x.kind === 'returned') back.set(i, x.raid.tier);
    // Profile `ads`: «Забрати ×2» by an ad where it is ready (then «Ще раз» as with a plain claim); a raid whose ad only
    // cools down waits for a later step; the rest are claimed plainly below.
    if (ads)
      for (const [slot, tierId] of [...back]) {
        const mode = raidAdMode(state, slot, t);
        if (mode === 'plain') continue;
        back.delete(slot);
        const before = state;
        if (mode !== 'ad' || !act({ type: 'adReward', placement: 'raidDouble', ref: slot, proof: 'rewarded' }, t).ok)
          continue;
        counts.claims += 1;
        logClaim(before, slot, t, RAIDS_DOUBLE_MULT);
        if (bestRaid(state, slot) === tierId && sendRaid(slot, t, counts) !== null) counts.again += 1;
      }
    const [only] = back.keys();
    if (only !== undefined) {
      const many = back.size > 1;
      const before = state;
      if (act(many ? { type: 'claimAllRaids' } : { type: 'claimRaid', slot: only }, t).ok) {
        if (many) counts.claimAll += 1;
        counts.claims += back.size;
        for (const slot of back.keys()) logClaim(before, slot, t);
        if (!many && bestRaid(state, only) === back.get(only) && sendRaid(only, t, counts) !== null) counts.again += 1;
      }
    }
  };
  /** Fills every free open slot with the best raid, after the purchases (hires raise the power). */
  const sendRaids = (t: number, counts: RaidCounts): void => {
    for (let slot = 0; slot < openSlotCount(state); slot += 1)
      if (state.raids.slots[slot]?.kind === 'idle') sendRaid(slot, t, counts);
  };

  interface NetCounts {
    sets: number;
    hauls: number;
  }
  /**
   * Land 2: hauls every ready net, then sets each open idle slot with the longest тоня that is back before the next
   * session (`nextAt`). Sets and hauls are counted apart from the economy actions.
   */
  const tendNets = (t: number, nextAt: number, counts: NetCounts): void => {
    const v = state.village;
    if (!isNetsVillage(v)) return;
    v.mechanic.slots.forEach((x, slot) => {
      if (x.kind === 'ready' && act({ type: 'haulNets', slot }, t).ok) counts.hauls += 1;
    });
    for (let slot = 0; slot < NETS.maxNets; slot += 1) {
      const cur = state.village;
      if (!isNetsVillage(cur)) return;
      const tone = netTone(cur.mechanic.catchTotal, nextAt - t);
      if (cur.mechanic.slots[slot]?.kind === 'idle' && tone !== null && act({ type: 'setNets', slot, tone }, t).ok)
        counts.sets += 1;
    }
  };

  /**
   * The meta at this step (M6-11): the stork in the air, the visitor in the village, the news waiting (the ads bot
   * answers it by the ad's ×2, or waits out the cooldown until the session's `last` step), and, when `claims`, every
   * achievement done. Not «дії»: none is a purchase or a hire.
   */
  const playMeta = (t: number, claims: boolean, last: boolean): void => {
    if (!meta) return;
    const flight = flightToCatch(state);
    if (flight !== null) act({ type: 'catchStork', slot: flight }, t);
    const visit = visitToTap(state);
    if (visit !== null) act({ type: 'tapVisitor', slot: visit }, t);
    const news = newsWaiting(state) ? newsView(state) : null;
    if (news) {
      const pick = newsPick(state, news.answers, dayValue(state));
      const ref = newsRef(news.n, pick);
      const mode = ads ? newsAdMode(state, ref, t) : 'plain';
      if (mode === 'ad') act({ type: 'adReward', placement: 'news', ref, proof: 'rewarded' }, t);
      else if (mode === 'plain' || last) act({ type: 'answerNews', n: news.n, pick }, t);
    }
    if (claims) for (const id of claimable(state)) act({ type: 'claimAchievement', id }, t);
  };

  /** The legacy rank bought next with the regalia at hand, by the options' policy (null: none). */
  const legacyPick = (ctx: LegacyContext): LegacyNodeId | null => {
    const policy = options.legacy ?? 'best';
    if (policy === 'none') return null;
    if (policy === 'best') return legacyChoice(state, ctx)?.id ?? null;
    // A fixed order: the first node of the list not yet bought up to its count in the list, if it is affordable.
    const want = new Map<LegacyNodeId, number>();
    for (const id of policy) {
      const n = (want.get(id) ?? 0) + 1;
      want.set(id, n);
      const rank = state.legacyTree[id] ?? 0;
      if (rank >= n) continue;
      const node = LEGACY_NODES.find((x) => x.id === id);
      return node && rank < node.maxRank && legacyPrice(node, rank) <= state.currencies.regalia ? id : null;
    }
    return null;
  };

  /** The move to the next land at `t` and the regalia spent on the tree (plan Q18). */
  const move = (t: number): void => {
    const lifetime = regaliaLifetime(state).toNumber();
    const left = landOf(state.village.id);
    const days1 = (lands[0]?.bloomSec ?? 0) / (DAY_MS / MS);
    const earnedLeft = state.village.lifetimeDucats.toNumber() - landBase;
    const offlineShareLeft = earnedPrior + earnedLeft > 0 ? offlineDucats / (earnedPrior + earnedLeft) : 0;
    const firstDay = dayLog[0]?.earnedDucats ?? 0;
    const r = applyAny(state, { type: 'resettle' }, t);
    const moved = r.events.find((e) => e.type === 'Resettled');
    if (!moved) return;
    earnedPrior += earnedLeft;
    day.carried += state.village.lifetimeDucats.toNumber() - day.lifetime;
    state = r.state;
    landBase = state.village.lifetimeDucats.toNumber();
    day.lifetime = landBase;
    record(r.events, t);
    const to = landOf(moved.to);
    lands.push({
      id: moved.to,
      enteredSec: sec(t),
      enteredSession: sessionOf(t, starts),
      bloomSec: null,
      bloomSession: null,
      earnedDucats: 0,
      raidDucats: 0,
    });
    resettles.push({
      session: sessionOf(t, starts),
      sec: sec(t),
      from: moved.from,
      to: moved.to,
      regalia: moved.regalia,
      lifetime,
    });
    note(t, 'resettle');
    note(t, 'landEntered', moved.to);
    note(t, 'mechanicStep', 'step1');
    const nominal = (PACING.nextLandSlowdown.min + PACING.nextLandSlowdown.max) / 2;
    const ctx: LegacyContext = {
      landDays: days1 * nominal,
      firstDayDucats: (firstDay / left.scale) * to.scale,
      offlineShare: offlineShareLeft,
      gapSec,
    };
    for (;;) {
      const id = legacyPick(ctx);
      if (id === null) break;
      const before = state.currencies.regalia;
      if (!act({ type: 'buyLegacy', id }, t).ok) break;
      legacy.push({
        session: sessionOf(t, starts),
        sec: sec(t),
        id,
        to: state.legacyTree[id] ?? 0,
        price: before - state.currencies.regalia,
      });
    }
  };

  /** Claims every finished quest now (a claimed chain step can start one already met: claimed in turn). */
  const claimAll = (t: number, claims: { chain: number; chore: number; choreRewards: number }): void => {
    for (;;) {
      const q = chainQuest(state);
      if (!q?.done) break;
      const ref = questRef(q);
      if (!act({ type: 'claimQuest', kind: 'chain' }, t).ok) break;
      claims.chain += 1;
      note(t, 'chainStep', ref);
    }
    // Ends: a claim starts the next chore with `base` = its counter now, so it is not done until more taps/levels/hires
    // come (no chore goal is n = 0, content test); a refused claim (none expected) breaks out too.
    while (choreQuest(state).done) {
      const chore: Action = { type: 'claimQuest', kind: 'chore' };
      const r = applyAction(state, chore, t);
      const claimed = r.events.find((e) => e.type === 'QuestClaimed');
      if (!claimed) break;
      book(chore, r.state);
      state = r.state;
      record(r.events, t);
      claims.chore += 1;
      if (claimed.granted) claims.choreRewards += 1;
    }
  };

  const stepMs = PACING.tapEverySec * MS;
  const sessionMs = PACING.sessionSec * MS;
  for (let i = 0; i < starts.length; i += 1) {
    const start = starts[i] ?? 0;
    let actions = 0;
    let culturePresses = 0;
    const heroesPressed = new Set<HeroId>();
    const heroPresses: Partial<Record<HeroId, number>> = {};
    let noticeable = 0;
    let atOpen = 0;
    const claims = { chain: 0, chore: 0, choreRewards: 0 };
    const raids: RaidCounts = { starts: 0, claims: 0, again: 0, claimAll: 0 };
    const netCounts: NetCounts = { sets: 0, hauls: 0 };
    let autoBuys = 0;
    let lastAuto = start;
    const nextAt = starts[i + 1] ?? start + DAY_MS / PACING.sessionsPerDay;
    sessionAds = 0;
    for (let t = start; t < start + sessionMs; t += stepMs) {
      if (t === start && i > 0) sampleAway(income, state, t);
      let stepNoticeable = advanceTo(t);
      const last = t + stepMs >= start + sessionMs;
      const report = state.returnReport;
      if (report) {
        // Profile `ads`: ×2 by an ad where it is ready; while the ad cools down the window stays open.
        const mode = ads ? returnAdMode(state, t) : 'plain';
        const claimed =
          mode === 'ad'
            ? act({ type: 'adReward', placement: 'return', proof: 'rewarded' }, t).ok
            : mode === 'plain' && act({ type: 'claimReturn' }, t).ok;
        if (claimed) offlineDucats += report.ducats.toNumber();
      }
      // «Забрати» the tribute of the lands of the kin as the session opens: free glory, the bot never leaves it (not an
      // economy action: a claim of the «Край» tab, like a raid claim or a quest claim).
      if (t === start && state.completedVillages.length > 0) {
        const before = state.currencies.glory;
        if (act({ type: 'claimTribute' }, t).ok)
          tribute.push({ session: i + 1, sec: sec(t), glory: state.currencies.glory.sub(before).toNumber() });
      }
      if (taps) act({ type: 'tap' }, t);
      // The calendar and the daily/weekly sets: as the session opens and before it closes (claims, not «дії»).
      if (daily && (t === start || last)) for (const a of DAILY_CLAIMS) act(a, t);
      // The payer's purchases as the session opens (the store's reconcile: grant, then the rights), by the real actions.
      if (profile === 'payer' && t === start) {
        const bought = payerPurchases(state, t, lastBasketAt);
        for (const a of bought)
          if (act(a, t).ok && a.type === 'grantPurchase' && a.productId === PAYER_BASKET) lastBasketAt = t;
      }
      // Income by source, a sample a minute (report only).
      if ((t - start) % (SPLIT_EVERY_SEC * MS) === 0) sampleOnline(income, state, SPLIT_EVERY_SEC);
      playMeta(t, t === start || last, last);
      if (!metaFirsts.weather && weatherSeen(state)) first('weather', t);
      if (!metaFirsts.deal && dealBuildingAt(state, t) !== null) first('deal', t);
      claimRaids(t, raids);
      tendNets(t, nextAt, netCounts);
      claimAll(t, claims);
      // The pysanky go into the sinks by Q6's order as soon as they are enough (before the raids: the slot).
      if (sinks)
        for (let id = sinkChoice(state, spendAll); id !== null; id = sinkChoice(state, spendAll))
          if (!act({ type: 'buySink', id }, t).ok) break;
      for (let p = 0; p < MAX_PRESSES_PER_STEP; p += 1) {
        const a = nextAction(
          state,
          t,
          prices,
          t === start || cultureAsked(state),
          heroesPressed,
          meta,
          here().bloomSec !== null,
        );
        if (!a) break;
        const r = act(a, t);
        if (!r.ok) break;
        actions += 1;
        if (a.type === 'buyCulture' || a.type === 'levelHero') culturePresses += 1;
        if (a.type === 'levelHero') {
          heroesPressed.add(a.id);
          heroPresses[a.id] = (heroPresses[a.id] ?? 0) + 1;
        }
        stepNoticeable += r.noticeable;
        claimAll(t, claims);
      }
      // A start can finish the chain step `raid1` or a raid chore: claimed at once, like the rest.
      sendRaids(t, raids);
      claimAll(t, claims);
      // Profiles with ads: the next placement ready now (after the starts: «Швидше» needs a raid on the road).
      if (ads) {
        const ad = nextAd(state, t);
        if (ad) act(ad, t);
      }
      // «Господар»: a store step on its cadence while the session is open (never offline), not a player action.
      const every = options.autoBuy === false ? null : autoBuyEveryMs(state);
      if (every !== null && t - lastAuto >= every) {
        lastAuto = t;
        const auto = autoBuyStep(state, t);
        if (auto) {
          state = auto.state;
          stepNoticeable += record(auto.events, t);
          autoBuys += 1;
          claimAll(t, claims);
        }
      }
      afterStep(t);
      // The move: the step the Bloom is reached (or, after a delay, the first step of a later session).
      if (
        options.resettle === true &&
        here().bloomSession !== null &&
        nextLand(landOf(state.village.id)) !== null &&
        (delaySessions === 0 || (t === start && i + 1 >= (here().bloomSession ?? Infinity) + delaySessions))
      )
        move(t);
      noticeable += stepNoticeable;
      if (t === start) atOpen = stepNoticeable;
    }
    sessions.push({
      index: i + 1,
      start: sec(start),
      actions,
      culture: culturePresses,
      heroPresses,
      noticeable,
      noticeableAtOpen: atOpen,
      claims: { chain: claims.chain, chore: claims.chore },
      choreRewards: claims.choreRewards,
      raids,
      nets: netCounts,
      auto: autoBuys,
      openSlots: openSlotCount(state),
      ads: sessionAds,
    });
    // The day closes at its last session, at the last session of the run, or at the bloom stop (a partial day).
    // bloom is set inside afterStep (a closure): read it through a function so TS does not narrow it to null here.
    const stopping = options.stopAtBloom === true && finished();
    if ((i + 1) % PACING.sessionsPerDay === 0 || i === starts.length - 1 || stopping) {
      const lifetime = state.village.lifetimeDucats.toNumber();
      const mods = steadyModifiers(state);
      dayLog.push({
        day: Math.floor(i / PACING.sessionsPerDay) + 1,
        land: state.village.id,
        earnedDucats: day.carried + lifetime - day.lifetime,
        raidDucats: day.raidDucats,
        raidsClaimed: day.claimed,
        raidsWon: day.won,
        pysanky: day.pysanky,
        lootMult: mods.lootMult,
        incomeMult: mods.incomeMult,
        glorySpent: { ...spent },
        modifiers: scalarFields(mods),
        pysankyBy: withOther(pysankyBy, state.currencies.pysanky - pysankyAtDay),
        pysankyHeld: state.currencies.pysanky,
        ads: adsBy,
        storks: dayStorks,
        seasonPysanky: daySeason,
      });
      dayStorks = 0;
      daySeason = 0;
      pysankyBy = {};
      adsBy = {};
      pysankyAtDay = state.currencies.pysanky;
      Object.assign(day, { lifetime, carried: 0, raidDucats: 0, claimed: 0, won: 0, pysanky: 0 });
      Object.assign(spent, { culture: 0, heroes: 0, sich: 0 });
    }
    if (stopping) break;
  }

  const earned = earnedPrior + state.village.lifetimeDucats.toNumber() - landBase;
  if (here().bloomSec === null) here().earnedDucats = state.village.lifetimeDucats.toNumber() - landBase;
  return {
    seed: options.seed,
    profile,
    spends: sinks,
    days: options.days,
    firstPurchaseSec: firstPurchase,
    firstRaidSec: firstRaid,
    bloomSec: bloom,
    bloomSession,
    sessions,
    novelties,
    milestones,
    offlineShare: earned > 0 ? offlineDucats / earned : 0,
    raidClaims,
    dayLog,
    lands,
    resettles,
    legacy,
    tribute,
    sinks: sinkLog,
    metaFirsts,
    income,
    final: state,
  };
}
