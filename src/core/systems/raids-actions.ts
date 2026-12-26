// The raids' actions — a lazy action group (ADR 020 follow-up, M8-02): `applyRaids` reduces `startRaid` / `claimRaid`
// (with «Ще раз») / `claimAllRaids` through the one action skeleton (`applyWith`); the roll (`rollRaid`) and the grant
// live with them. The formulas, the card (`previewRaid`), the board and the return (`returnRaids`, read by `advance`)
// stay in raids.ts (start chunk); nothing in the start chunk imports this module (import-guard test).
import { isRaidTierId, RAIDS, regionLand, type RaidTierId } from '../../content/raids.ts';
import { heldOfLand, pityThreshold } from '../../content/relics.ts';
import { applyWith, type ActionResult, type RaidAction } from '../actions.ts';
import type { GameEvent } from '../events.ts';
import { next, type Rng } from '../rng.ts';
import type { GameState } from '../state.ts';
import { questDay } from './quests.ts';
import { playPysanky } from './play-pysanky.ts';
import { earnPysanky } from './reward.ts';
import {
  canStart,
  heldRelics,
  pickRelic,
  pityCounts,
  previewRaid,
  unfound,
  type RaidRoll,
  type RaidSlot,
} from './raids.ts';

/** Applies a raid action at `now` (through `applyWith`). */
export function applyRaids(state: GameState, action: RaidAction, now: number): ActionResult {
  return applyWith(state, now, action.type, (s, at) => {
    switch (action.type) {
      case 'startRaid':
        return startRaid(s, action.slot, action.tier, at);
      case 'claimRaid':
        return action.again === true ? claimRaidAgain(s, action.slot, at) : claimRaid(s, action.slot);
      case 'claimAllRaids':
        return claimAllRaids(s);
    }
  });
}

/** Draws of one roll, in order: success, pysanky, pysanky count, relic, which relic. Frozen (saves replay it). */
function draws(rng0: Rng): { u: readonly [number, number, number, number, number]; rng: Rng } {
  const [a, rng1] = next(rng0);
  const [b, rng2] = next(rng1);
  const [c, rng3] = next(rng2);
  const [d, rng4] = next(rng3);
  const [e, rng5] = next(rng4);
  return { u: [a, b, c, d, e], rng: rng5 };
}

/**
 * Rolls a raid of `tier` started at `now` (ms): success, pysanky and relic from `state.rng`, loot at the steady rates
 * (the card's numbers, `previewRaid`). `state` must already be advanced to `now` (the startRaid action calls it after
 * `advance`, M3-05): the board day and the rumour come from `maxSeen`. Returns the roll, the advanced RNG and the new
 * `rumorDay` (the action stores all three; the pity waits for the claim, `claimedPity`). Does not check `canStart`.
 */
export function rollRaid(
  state: GameState,
  tier: RaidTierId,
  now: number,
): { roll: RaidRoll; rng: Rng; rumorDay: number } {
  const pre = previewRaid(state, tier);
  const { u, rng } = draws(state.rng);
  const [uSuccess, uPysanky, uCount, uRelic, uWhich] = u;
  const success = uSuccess < pre.chance;
  const { min, max } = RAIDS.pysanky;
  const pysanky = success && uPysanky < pre.pysankyChance ? min + Math.floor(uCount * (max - min + 1)) : 0;
  const relic =
    success && uRelic < pre.relicChance ? pickRelic(heldRelics(state), tier, uWhich, state.village.id) : null;
  const amounts = success ? pre.success : pre.failure;
  return {
    roll: {
      region: pre.region,
      tier,
      startedAt: now,
      // Fixed at the start (ADR 013): a level of the Характерник later never moves a raid on the road.
      returnAt: now + pre.durationMs,
      success,
      rumor: pre.rumor !== null,
      loot: { ducats: amounts.ducats, glory: amounts.glory, pysanky, relic },
      hurries: 0,
    },
    rng,
    rumorDay: pre.rumor !== null ? questDay(state) : state.raids.rumorDay,
  };
}

// --- start, claim (M3-05) ------------------------------------------------------------------------------------------

const withSlot = (slots: readonly RaidSlot[], i: number, slot: RaidSlot): RaidSlot[] =>
  slots.map((x, j) => (j === i ? slot : x));

/**
 * Sends a raid of `tier` from `slot` at `at` — the action's effective time (the state is advanced to it, so `at` lies
 * in [created, maxSeen]; never a raw clock behind the game's time). Stores the roll, the RNG and rumorDay of
 * `rollRaid`, counts it sent; the pity stays (it moves on the claim). A refusal is its reason; the caller keeps the state.
 */
export function startRaid(
  state: GameState,
  slot: number,
  tier: RaidTierId,
  at: number,
): { state: GameState; events: GameEvent[] } | 'range' | 'slotBusy' | 'power' {
  // A stale or forged tier id is refused, never a throw (raidTier would).
  if (!isRaidTierId(tier)) return 'range';
  const check = canStart(state, slot, tier);
  if (!check.ok) return check.reason;
  const { roll, rng, rumorDay } = rollRaid(state, tier, at);
  return {
    state: {
      ...state,
      rng,
      raids: { ...state.raids, slots: withSlot(state.raids.slots, slot, { kind: 'running', raid: roll }), rumorDay },
      stats: { ...state.stats, raidsSent: state.stats.raidsSent + 1 },
    },
    events: [{ type: 'RaidStarted', slot, region: roll.region, tier, returnAt: roll.returnAt }],
  };
}

type Claimed = { state: GameState; events: GameEvent[] };

/**
 * The pity once `raid` is claimed (save v6, Q15, M4 deferred #15): a relic found → 0; a success of a tier that counts
 * (≥ `pityMinTier`, a relic still left for it among those held now — found or in a slot) → + 1, kept below the
 * threshold of the relics held (two raids on the road may both come back without one: the next qualifying success
 * is sure either way, and the gate's bound holds); anything else leaves it. `state` is the state before the claim.
 */
export function claimedPity(state: GameState, raid: RaidRoll): number {
  const { pity } = state.raids;
  if (raid.loot.relic !== null) return 0;
  const held = heldRelics(state);
  if (!raid.success || !pityCounts(raid.tier) || unfound(held, raid.tier, regionLand(raid.region)).length === 0)
    return pity;
  return Math.min(pity + 1, pityThreshold(heldOfLand(held, state.village.id)) - 1);
}

/**
 * Grants the returned `raid` of `slot`: its loot exactly as rolled (shown = granted), its relic; the slot is free.
 * `mult` (the ×2 placement, M8-06) multiplies the ducats and glory rolled — the relic stays as rolled; the pysanky take
 * the holiday's (Koliada ×2 at the claim, `playPysanky`; the chest shows the event's).
 */
function grantRaid(state: GameState, slot: number, raid: RaidRoll, mult = 1): Claimed {
  const { success } = raid;
  const rolled =
    mult === 1 ? raid.loot : { ...raid.loot, ducats: raid.loot.ducats.mul(mult), glory: raid.loot.glory.mul(mult) };
  const loot = { ...rolled, pysanky: playPysanky(state, rolled.pysanky) };
  const c = state.currencies;
  const events: GameEvent[] = [
    {
      type: 'RaidClaimed',
      slot,
      tier: raid.tier,
      region: raid.region,
      success,
      granted: { ducats: loot.ducats, glory: loot.glory, pysanky: loot.pysanky },
      relic: loot.relic,
    },
  ];
  if (loot.relic !== null) events.push({ type: 'RelicFound', id: loot.relic });
  const earned = earnPysanky(state, loot.pysanky);
  return {
    state: {
      ...earned,
      currencies: {
        ...earned.currencies,
        ducats: c.ducats.add(loot.ducats),
        // An action's grant goes straight in: the glory store caps passive and offline accrual only (SPEC §3.8).
        glory: c.glory.add(loot.glory),
      },
      village: { ...state.village, lifetimeDucats: state.village.lifetimeDucats.add(loot.ducats) },
      // `heldRelics` kept the roll off every relic found or in a slot: no duplicate to drop here.
      relics: loot.relic === null ? state.relics : [...state.relics, loot.relic],
      raids: {
        ...state.raids,
        slots: withSlot(state.raids.slots, slot, { kind: 'idle' }),
        pity: claimedPity(state, raid),
      },
      stats: {
        ...earned.stats,
        raidsDone: state.stats.raidsDone + 1,
        raidsWon: state.stats.raidsWon + (success ? 1 : 0),
      },
    },
    events,
  };
}

/** Claims the returned raid in `slot` (`grantRaid`; `mult` — the ad's ×2). */
export function claimRaid(state: GameState, slot: number, mult = 1): Claimed | 'range' | 'notReturned' {
  // 'range' is «no such slot in the save» (the stored array, RAIDS.maxSlots long); a closed slot is always idle (the
  // save gate), so claiming it is 'notReturned', like any slot with nothing back.
  if (!Number.isInteger(slot) || slot < 0 || slot >= state.raids.slots.length) return 'range';
  const x = state.raids.slots[slot];
  return x?.kind === 'returned' ? grantRaid(state, slot, x.raid, mult) : 'notReturned';
}

/**
 * «Ще раз» (§0.1 П12): claims the returned raid in `slot`, then starts its tier again from that slot at `at` (today's
 * board region). A refused start keeps the claim and adds `RaidAgainRefused` with the reason.
 */
export function claimRaidAgain(state: GameState, slot: number, at: number): Claimed | 'range' | 'notReturned' {
  const x = state.raids.slots[slot];
  const claimed = claimRaid(state, slot);
  if (typeof claimed === 'string' || x?.kind !== 'returned') return claimed;
  const tier = x.raid.tier;
  const started = startRaid(claimed.state, slot, tier, at);
  if (typeof started === 'string')
    return {
      state: claimed.state,
      events: [...claimed.events, { type: 'RaidAgainRefused', slot, tier, reason: started }],
    };
  return { state: started.state, events: [...claimed.events, ...started.events] };
}

/** «Забрати все» (Q17): every returned slot granted in slot order (`mult` — «Забрати все ×2»); 'notReturned' when none is back. */
export function claimAllRaids(state: GameState, mult = 1): Claimed | 'notReturned' {
  let s = state;
  const events: GameEvent[] = [];
  for (const [slot, x] of state.raids.slots.entries()) {
    if (x.kind !== 'returned') continue;
    const r = grantRaid(s, slot, x.raid, mult);
    s = r.state;
    events.push(...r.events);
  }
  // Every grant emits its RaidClaimed: no events = no returned slot.
  return events.length === 0 ? 'notReturned' : { state: s, events };
}
