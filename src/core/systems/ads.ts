// Rewarded ads — a lazy action group (ADR 020/021; plan M8-06; SPEC §4.3, §3.4, §3.8): `adOffer` is what a placement
// would grant now (the UI's preview), `applyAds` grants exactly that through the one action skeleton (`applyWith`).
// Both run the same `place` step: preview = grant by construction. Nothing in the start chunk imports this module
// (import-guard test); the start holds only the fair's breakpoint (`advance`) and its multiplier (`fairMultAt`).
//   proof   `rewarded` — sent by the platform only after the SDK's reward callback; `noAds` — counts only when the
//           entitlement the platform passes in (`AdRights`: Play's answer at start, its cache only when offline) says
//           so. The save's `purchases.cache` is never read here (a hand-edited cache grants nothing).
//   caps    the placement's own (a day's count in `ads.counts`, a raid's `hurries`, the calendar's `doubledDay`, the
//           week's `doubled`, the daily set's `rerolls.ad`; a return and a raid's ×2 are once by their claim; a stork's
//           top-up once a catch, a visitor's ×2 once a visit — in their grants, M6-08; the news' ×2 answers it, M6-09), then
//           `ADS.dailyTotal` a day for all, then the cooldown: 30 s after the latest ad of any placement (`max(ads.at)`;
//           none with «Без реклами», Q10), and for the gift also 2 h from the last gift (`ads.at.gift`; for both proofs)
//           — blocked while the clock is before the later end (so also while it is behind either time).
//   day     `max(ads.day, questDay)` — a clock set back or a zone moved west gives no new day.
// Every pysanky gain goes through `earnPysanky`; the fair stacks up to `fairMaxSec` ahead of the action's time.
import { ADS, CALENDAR, type AdPlacement } from '../../content/monetization.ts';
import { landOf } from '../../content/lands.ts';
import { WEEKLY } from '../../content/quests.ts';
import { applyWith, type ActionResult, type AdAction, type AdProof } from '../actions.ts';
import { Big } from '../big.ts';
import type { GameEvent, RejectReason } from '../events.ts';
import { levelOf } from '../levels.ts';
import { creditReport } from '../offline.ts';
import type { AdsState, GameState } from '../state.ts';
import { calendarDay, weekStartDay } from './daily.ts';
import { claimCalendar, claimWeeklyChest, grantAll, rerollDaily } from './daily-actions.ts';
import { rollPeriods } from './day-roll.ts';
import { dayStart, questDay } from './quests.ts';
import { claimAllRaids, claimRaid } from './raids-actions.ts';
import type { RaidHurries, RaidSlot } from './raids.ts';
import { earnPysanky, rewardRates } from './reward.ts';
import { steadyModifiers } from '../modifiers.ts';
import { STORK, VISITOR_BUFFS } from '../../content/meta.ts';
import { answerNewsDoubled, incomeFor, newsRef, storkPaysPysanka } from './meta-actions.ts';
import { storkFlight } from './stork.ts';
import { visitOfSlot } from './visitors.ts';

const MS_PER_SEC = 1000;

/** What the platform knows live (ADR 021): «Без реклами» from Play at this start, or its cache when Play is out of reach. */
export interface AdRights {
  readonly noAds: boolean;
}

/** A placement now: what it would grant (the reward's own events), or why not. */
export type AdOffer =
  | { readonly kind: 'ready'; readonly events: readonly GameEvent[] }
  /** The placement's own cap or the day's total is used up (until the next day / raid / week). */
  | { readonly kind: 'capped' }
  /** Too soon after the last ad: ready at `until` (ms). */
  | { readonly kind: 'cooldown'; readonly until: number }
  /** Nothing to act on (no report, no raid on the road, the fair not built, …): the reason. */
  | { readonly kind: 'locked'; readonly reason: RejectReason };

type Refusal = Exclude<AdOffer, { readonly kind: 'ready' }>;
type Granted = { readonly state: GameState; readonly events: GameEvent[] };
/** A counted grant: `n` rewards of the day. */
type Counted = Granted & { readonly n: number };

/** Today's ad ledger: the stored one, or a fresh one on a later day (the times `at` span midnight, the counts not). */
function today(s: GameState): AdsState {
  const day = Math.max(s.ads.day, questDay(s));
  return day === s.ads.day ? s.ads : { day, total: 0, at: s.ads.at, counts: {} };
}

/**
 * The wait before `placement` at clock `t` (Q10, SPEC §4.3): `between` s after the latest ad of any placement, and the
 * gift's own 2 h after the last gift; ready at the later end. A clock behind either time is before its end: blocked.
 */
function cooling(ads: AdsState, placement: AdPlacement, t: number, noAds: boolean): Refusal | null {
  const times = Object.values(ads.at);
  if (times.length === 0) return null;
  const between = noAds ? ADS.cooldownSec.noAds : ADS.cooldownSec.watched;
  const gift = placement === 'gift' ? ads.at.gift : undefined;
  const until = Math.max(
    Math.max(...times) + between * MS_PER_SEC,
    gift === undefined ? -Infinity : gift + ADS.placements.gift.reward.cooldownSec * MS_PER_SEC,
  );
  return t < until ? { kind: 'cooldown', until } : null;
}

/** An action's refusal as the offer reads it: 'cap' is the placement's cap, anything else is nothing to act on. */
const refusal = (reason: RejectReason): Refusal => (reason === 'cap' ? { kind: 'capped' } : { kind: 'locked', reason });

/** The slot `ref` names, or null. */
const slotOf = (s: GameState, ref: number | undefined): RaidSlot | null =>
  ref !== undefined && Number.isInteger(ref) && ref >= 0 && ref < s.raids.slots.length
    ? (s.raids.slots[ref] ?? null)
    : null;

/**
 * The return window ×2: the report credited with its income again — the extra ducats at most `returnDoubleCapSec` of
 * the report's own rate (Q16), the extra glory as well and never past the glory store the report was counted under.
 */
function doubleReturn(s: GameState): Granted | RejectReason {
  const r = s.returnReport;
  if (r === null) return 'noReport';
  const def = ADS.placements.return.reward;
  if (r.reason === 'clockBack' || r.awaySec < def.returnMinAwaySec) return 'locked';
  const mods = steadyModifiers(s);
  const rates = rewardRates(s);
  const more = def.mult - 1;
  // Ducats at the rate the report counted (× offlineMult); glory also never past its offline store (`gloryCapSec`).
  const ducats = Big.min(r.ducats.mul(more), rates.income.mul(mods.offlineMult * def.returnDoubleCapSec));
  const room = Big.max(Big.ZERO, rates.glory.mul(mods.gloryCapSec).sub(r.glory));
  const glory = Big.min(Big.min(r.glory.mul(more), rates.glory.mul(def.returnDoubleCapSec)), room);
  const c = creditReport({ ...s, returnReport: { ...r, ducats: r.ducats.add(ducats), glory: r.glory.add(glory) } });
  return { state: c.state, events: [...c.events] };
}

/** The fair day: `fairSec` more from now or from its end, at most `fairMaxSec` ahead; 'full' when that adds nothing. */
function startFair(s: GameState, at: number): Granted | RejectReason {
  if (levelOf(s.village, landOf(s.village.id).fairBuilding) < 1) return 'locked';
  const def = ADS.placements.fair.reward;
  const from = s.boosts.fairUntil;
  const until = Math.min(Math.max(from, at) + def.fairSec * MS_PER_SEC, at + def.fairMaxSec * MS_PER_SEC);
  if (until <= from) return 'full';
  return { state: { ...s, boosts: { ...s.boosts, fairUntil: until } }, events: [{ type: 'FairStarted', until }] };
}

/** «Швидше»: what is left of the raid's way halved (rounded up), at most `cap.n` times a raid (SPEC §3.4). */
function hurryRaid(s: GameState, ref: number | undefined, at: number): Granted | RejectReason {
  const x = slotOf(s, ref);
  if (x === null || ref === undefined) return 'range';
  if (x.kind !== 'running') return 'locked';
  const raid = x.raid;
  if (raid.hurries >= ADS.placements.raidHurry.cap.n) return 'cap';
  // `advance` has returned every raid due by `at`: this one is still on its way (returnAt > at).
  const returnAt = at + Math.ceil((raid.returnAt - at) * (1 - ADS.placements.raidHurry.reward.cut));
  // 0…cap.n is exactly the save shape's RaidHurries (pinned equal by the save-v7 test); checked below the cap above.
  const hurries = (raid.hurries + 1) as RaidHurries;
  const slots = s.raids.slots.map((y, i): RaidSlot =>
    i === ref ? { kind: 'running', raid: { ...raid, returnAt, hurries } } : y,
  );
  return {
    state: { ...s, raids: { ...s.raids, slots } },
    events: [{ type: 'RaidHurried', slot: ref, returnAt, hurries }],
  };
}

/**
 * A raid's ×2: its ducats and glory doubled on the claim (pysanky and the relic as rolled; the glory goes straight in,
 * past the store, like every claim — SPEC §3.8); 'nothing' when it brought neither (a failure with no loot).
 */
function doubleRaid(s: GameState, ref: number | undefined): Granted | RejectReason {
  const x = slotOf(s, ref);
  if (x === null || ref === undefined) return 'range';
  if (x.kind !== 'returned') return 'notReturned';
  if (x.raid.loot.ducats.isZero() && x.raid.loot.glory.isZero()) return 'nothing';
  return claimRaid(s, ref, ADS.placements.raidDouble.reward.mult);
}

/** The calendar ×2: today's step claimed first if it is not yet, then paid once more (`doubledDay`). */
function doubleCalendar(s: GameState): Granted | RejectReason {
  const [day, open] = calendarDay(s);
  if (!open) return 'notToday';
  if (s.daily.doubledDay >= day) return 'cap';
  const claimed = s.daily.claimedDay >= day ? { state: s, events: [] } : claimCalendar(s);
  if (typeof claimed === 'string') return claimed;
  const c = claimed.state;
  const len = CALENDAR.pysanky.length;
  const step = (c.daily.step - 1 + len) % len;
  const base = CALENDAR.pysanky[step] ?? 0;
  const earned = earnPysanky(c, base * (ADS.placements.calendarDouble.reward.mult - 1));
  return {
    state: { ...earned, daily: { ...c.daily, doubledDay: day } },
    events: [
      ...claimed.events,
      { type: 'CalendarDoubled', step, pysanky: earned.currencies.pysanky - c.currencies.pysanky },
    ],
  };
}

/** The weekly chest ×2: opened first if it is not yet, then granted once more (`doubled`). */
function doubleWeekly(s: GameState): Granted | RejectReason {
  if (s.quests.weekly.doubled) return 'cap';
  const opened = s.quests.weekly.chest ? { state: s, events: [] } : claimWeeklyChest(s);
  if (typeof opened === 'string') return opened;
  let state = opened.state;
  const granted = [];
  for (let k = 1; k < ADS.placements.weeklyDouble.reward.mult; k++) {
    const g = grantAll(state, WEEKLY.chest);
    state = g.state;
    granted.push(...g.granted);
  }
  return {
    state: { ...state, quests: { ...state.quests, weekly: { ...state.quests.weekly, doubled: true } } },
    events: [...opened.events, { type: 'WeeklyChestDoubled', granted }],
  };
}

/** «Дарунок»: its pysanky, as earned. */
function gift(s: GameState): Granted {
  const earned = earnPysanky(s, ADS.placements.gift.reward.pysanky);
  return {
    state: earned,
    events: [{ type: 'GiftReceived', pysanky: earned.currencies.pysanky - s.currencies.pysanky }],
  };
}

/**
 * «▶ 10 хв» on the stork (SPEC §4.3): the last catch, if it paid income, topped up to `incomeSec` of the reward — offered
 * (`offered`: the show's start) until `windowSec` after its flight ends. Cap `per: 'catch'` here, not in `place`: an ad of this placement since the flight began
 * was this catch's (flights `slotSec` apart, windows shorter).
 */
function topUpStork(s: GameState, ref: number | undefined, offered: number): Granted | RejectReason {
  const def = ADS.placements.stork.reward;
  if (ref === undefined || ref < 0 || ref !== s.stork.slot || storkPaysPysanka(s.seed, ref)) return 'locked';
  const f = storkFlight(s.seed, ref);
  if (offered >= f.end + def.windowSec * MS_PER_SEC) return 'locked';
  if ((s.ads.at.stork ?? -Infinity) >= f.start) return 'cap';
  const g = incomeFor(s, def.incomeSec - STORK.incomeSec);
  return { state: g.state, events: [{ type: 'StorkToppedUp', slot: ref, granted: g.granted }] };
}

/**
 * «▶ ×2 тривалість» on a visitor (SPEC §4.3): the buff of the visit last tapped, running when offered (`offered`: the
 * show's start), gets `mult − 1` lengths more — from its end, or from `at` when it ended during the ad (the player keeps
 * the whole extra length). Cap `per: 'visit'` here, not in `place`: the buff's own `doubled`. Another visit's buff is not
 * it; a news answer's never doubles (it is stored `doubled`).
 */
function doubleVisitorBuff(s: GameState, ref: number | undefined, at: number, offered: number): Granted | RejectReason {
  const b = s.boosts.visitor;
  const v = ref === undefined || ref !== s.visitors.slot ? null : visitOfSlot(s.seed, ref);
  const len = VISITOR_BUFFS.durationSec * MS_PER_SEC;
  if (v === null || b === null || b.id !== v.visitor || offered >= b.until) return 'locked';
  if (b.until - (b.doubled ? 2 : 1) * len < v.start) return 'locked';
  if (b.doubled) return 'cap';
  const until = Math.max(b.until, at) + (ADS.placements.visitor.reward.mult - 1) * len;
  return {
    state: { ...s, boosts: { ...s.boosts, visitor: { ...b, until, doubled: true } } },
    events: [{ type: 'VisitorBuffDoubled', id: b.id, until }],
  };
}

/**
 * The placement's own grant on `s` at `at`, offered at `offered` (≤ at: the show's start): its result, or why not
 * ('cap' — its own cap).
 */
function grant(
  s: GameState,
  placement: AdPlacement,
  ref: number | undefined,
  at: number,
  offered: number,
): Granted | RejectReason {
  switch (placement) {
    case 'return':
      return doubleReturn(s);
    case 'fair':
      return startFair(s, at);
    case 'raidHurry':
      return hurryRaid(s, ref, at);
    case 'raidDouble':
      return doubleRaid(s, ref);
    case 'dailyReroll': {
      if (ref === undefined) return 'range';
      const r = rerollDaily(s, ref, 'ad');
      return typeof r === 'string' ? r : { state: r.state, events: [...r.events] };
    }
    case 'calendarDouble':
      return doubleCalendar(s);
    case 'weeklyDouble':
      return doubleWeekly(s);
    case 'gift':
      return gift(s);
    case 'stork':
      return topUpStork(s, ref, offered);
    case 'visitor':
      return doubleVisitorBuff(s, ref, at, offered);
    case 'news':
      return answerNewsDoubled(s, ref, ADS.placements.news.reward.mult, offered);
  }
}

/** When what `placement` pays on is gone (ms): the raid is back, or the day or the week is over; Infinity — never. */
function closesAt(s: GameState, placement: AdPlacement, ref: number | undefined): number {
  const tz = s.settings.tzOffsetMin;
  switch (placement) {
    case 'raidHurry': {
      const x = slotOf(s, ref);
      return x?.kind === 'running' ? x.raid.returnAt : Infinity;
    }
    case 'dailyReroll':
    case 'calendarDouble':
      return dayStart(s.quests.daily.day + 1, tz);
    case 'weeklyDouble':
      return dayStart(weekStartDay(s.quests.weekly.week + 1), tz);
    default:
      return Infinity;
  }
}

/** `s` with `n` rewards of `placement` counted today at `time`. */
function counted(s: GameState, ads: AdsState, placement: AdPlacement, n: number, time: number): GameState {
  return {
    ...s,
    ads: {
      ...ads,
      total: ads.total + n,
      at: { ...ads.at, [placement]: time },
      counts: { ...ads.counts, [placement]: (ads.counts[placement] ?? 0) + n },
    },
    stats: { ...s.stats, adsRewarded: s.stats.adsRewarded + n },
  };
}

/**
 * One placement on `s` (rolled to its day) at the action's time `at`, the clock `t` (≤ at; behind it when the clock
 * was set back): its grant, counted — or the refusal the offer shows.
 */
function place(
  s: GameState,
  placement: AdPlacement,
  ref: number | undefined,
  at: number,
  t: number,
  noAds: boolean,
  offered = at,
): Counted | Refusal {
  const ads = today(s);
  const cap = ADS.placements[placement].cap;
  // A day's cap here; the per-raid, per-catch and per-visit caps are their grants' own ('cap').
  if (cap.per === 'day' && (ads.counts[placement] ?? 0) >= cap.n) return { kind: 'capped' };
  const g = grant(s, placement, ref, at, offered);
  if (typeof g === 'string') return refusal(g);
  if (ads.total >= ADS.dailyTotal) return { kind: 'capped' };
  const wait = cooling(ads, placement, t, noAds);
  if (wait !== null) return wait;
  return { state: counted(g.state, ads, placement, 1, at), events: g.events, n: 1 };
}

/** «Забрати все ×2» (Q14, «Без реклами» only): every returned raid ×2, each a `raidDouble` of the day. */
function placeAll(s: GameState, at: number, t: number): Counted | Refusal {
  const ads = today(s);
  const n = s.raids.slots.filter((x) => x.kind === 'returned').length;
  const g = claimAllRaids(s, ADS.placements.raidDouble.reward.mult);
  if (typeof g === 'string') return refusal(g);
  if (ads.total + n > ADS.dailyTotal) return { kind: 'capped' };
  const wait = cooling(ads, 'raidDouble', t, true);
  if (wait !== null) return wait;
  return { state: counted(g.state, ads, 'raidDouble', n, at), events: g.events, n };
}

/**
 * The moment an offer is judged at (review M6-08): the show's start, if it is a number no later than the action's time
 * `at` and within the show limit before it — so an ad offered inside a window and finished after it still pays, and a
 * forged or future start opens nothing; else `at`.
 */
function offeredAt(shownAt: number | undefined, at: number): number {
  return shownAt !== undefined && shownAt <= at && at - shownAt <= ADS.showLimitSec * MS_PER_SEC ? shownAt : at;
}

/** `s` rolled to the day of its own time (a view: a zone moved east with no tick since). */
const rolled = (s: GameState): GameState => rollPeriods(s, s.time.lastSeen, s.time.lastSeen);

const offerOf = (r: Counted | Refusal): AdOffer => ('state' in r ? { kind: 'ready', events: r.events } : r);

/**
 * The refs `placement` can be offered on (`adOffer`'s `ref`): each raid slot, each daily quest, the last stork or visit,
 * both answers of the waiting news, or none.
 */
export function adRefs(state: GameState, placement: AdPlacement): readonly (number | undefined)[] {
  if (placement === 'raidHurry' || placement === 'raidDouble') return state.raids.slots.map((_, i) => i);
  if (placement === 'dailyReroll') return state.quests.daily.ids.map((_, i) => i);
  if (placement === 'stork') return [state.stork.slot];
  if (placement === 'visitor') return [state.visitors.slot];
  if (placement === 'news') return [newsRef(state.news.n, 0), newsRef(state.news.n, 1)];
  return [undefined];
}

/** What `placement` (on `ref`) would grant now — read at the state's own time, the cooldown at the clock `now`. */
export function adOffer(
  state: GameState,
  placement: AdPlacement,
  ref: number | undefined,
  now: number,
  rights: AdRights,
): AdOffer {
  const s = rolled(state);
  const offer = offerOf(place(s, placement, ref, s.time.lastSeen, now, rights.noAds));
  // The show must fit before its object is gone. Only the offer hides: the grant of a watched ad never asks this.
  const closing = !rights.noAds && s.time.lastSeen + ADS.closingSec * MS_PER_SEC > closesAt(s, placement, ref);
  return closing && offer.kind !== 'capped' ? refusal('locked') : offer;
}

/** «Забрати все ×2» now: only with «Без реклами». */
export function allRaidsDoubleOffer(state: GameState, now: number, rights: AdRights): AdOffer {
  if (!rights.noAds) return { kind: 'locked', reason: 'proof' };
  const s = rolled(state);
  return offerOf(placeAll(s, s.time.lastSeen, now));
}

/** Applies an ad action at `now` with the platform's live `rights` (through `applyWith`). */
export function applyAds(state: GameState, action: AdAction, now: number, rights: AdRights): ActionResult {
  return applyWith(state, now, action.type, (advanced, at) => {
    const proof: AdProof = action.proof;
    if (proof === 'noAds' && !rights.noAds) return 'proof';
    const s = rollPeriods(advanced, at, at);
    // The clock for the cooldown: `now`, or the action's time when `now` is not a number before it.
    const t = now < at ? now : at;
    const r =
      action.type === 'adReward'
        ? place(s, action.placement, action.ref, at, t, proof === 'noAds', offeredAt(action.shownAt, at))
        : placeAll(s, at, t);
    if (!('state' in r)) return r.kind === 'locked' ? r.reason : r.kind === 'capped' ? 'cap' : 'cooldown';
    const placement = action.type === 'adReward' ? action.placement : 'raidDouble';
    const rewarded: GameEvent[] = Array.from({ length: r.n }, () => ({ type: 'AdRewarded', placement, proof }));
    return { state: r.state, events: [...r.events, ...rewarded] };
  });
}
