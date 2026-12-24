// advance(state, now) — the one way time moves in the core (SPEC §3.8, §12.1; plan §0, M1-09). It integrates from
// `state.time.lastSeen` to `now` analytically and piecewise: between two actions the levels do not change, so the only
// breakpoints are the wind's (`windBreakpoints`); inside a segment every rate is constant and
//   ducats += farmIncomeRate × duration,  glory += gloryRate × duration,  stormsSurvived += storms begun in it.
// No step loop and no cap here: a 0.1 s tick and an 8 h absence take the same path, which is what makes the offline
// equivalence test hold. The offline cap, the glory store and the clock-cheat guard are `applyOffline`'s (M1-11).
// Raids (M3-05, ADR 012): every `returnAt ∈ (lastSeen, now]` is a breakpoint for the state only — the running slot
// turns returned and `RaidReturned` comes in time order with the wind's events; no rate changes, so the income
// integral is the same with or without it (`returnRaids`). Nets (M5-07) alike: every `until ∈ (lastSeen, now]` turns a set
// net ready (`readyNets`, `NetsReady`), and the water's slot changes give `WaterChanged` for render (no rate reads it).
// The fair day (M8-06): `boosts.fairUntil ∈ (lastSeen, now)` is one more cut of the rates (×`FAIR_INCOME_MULT` before it,
// `fairMultAt`), and `FairEnded` comes for render.
// The day's multipliers (M6-07, ADR 026): every weather change (`weatherChanges`, with `WeatherChanged` for render and
// audio), every local midnight (the deal of the day) and every holiday boundary (`dayChanges`) cut the rates too, and
// so does the end of the visitor buff (M6-08, `VisitorBuffEnded`).
// At the end the due story beats fire (`checkStory`, M2-22): `integrate` is the same step without them, for
// `applyOffline`, which integrates the capped window and then checks the beats on the state it keeps. Last, a new
// day/week of the daily quests begins (`rollPeriods`, M8-05: picks and bases only — time grants nothing).
// Cost: `integrate` is O(cuts in the gap: weather slots, midnights, wind), so callers cap the window (`applyOffline`).
import { landOf } from '../content/lands.ts';
import { Big } from './big.ts';
import type { GameEvent } from './events.ts';
import { collectModifiers, farmIncomeRate } from './modifiers.ts';
import type { GameState, VillageState } from './state.ts';
import { levelOf } from './levels.ts';
import { gloryRate } from './systems/army.ts';
import { returnRaids } from './systems/raids.ts';
import { rollPeriods } from './systems/day-roll.ts';
import { dayChanges, weatherAt, weatherChanges } from './systems/meta-time.ts';
import { checkStory } from './systems/story.ts';
import { netsWaterChanges, readyNets } from './systems/village-mechanics/nets.ts';
import {
  isWindLand,
  isWindVillage,
  stormsSurvivedDuring,
  windAt,
  windBreakpoints,
} from './systems/village-mechanics/wind.ts';

const MS_PER_SEC = 1000;

export interface AdvanceResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

/** Moves `state` forward to `now` (ms). `now ≤ lastSeen` or a non-finite `now` changes nothing (a clock going back is applyOffline's case). */
export function advance(state: GameState, now: number): AdvanceResult {
  const moved = integrate(state, now);
  if (moved.state === state) return moved;
  const back = returnRaids(moved.state, now);
  const nets = readyNets(back.state, now);
  const story = checkStory(nets.state);
  return {
    state: rollPeriods(story.state, state.time.lastSeen, now),
    events: [...inTimeOrder(moved.events, [...back.returns, ...nets.readies]), ...story.events],
  };
}

type TimeChanged = Extract<
  GameEvent,
  { type: 'WindChanged' | 'WaterChanged' | 'WeatherChanged' | 'FairEnded' | 'VisitorBuffEnded' }
>;

/** The wind's, the water's, the weather's and the fair's events and the raids' and nets' returns merged by time; the weather first on a tie (the sort is stable). */
function inTimeOrder(
  changes: readonly TimeChanged[],
  returns: readonly { readonly at: number; readonly event: GameEvent }[],
): GameEvent[] {
  if (returns.length === 0) return [...changes];
  const timed: { readonly at: number; readonly event: GameEvent }[] = [
    ...changes.map((event) => ({ at: event.at, event })),
    ...returns,
  ];
  return timed.sort((x, y) => x.at - y.at).map((x) => x.event);
}

/** `advance` without the story check, the raids and the nets: income, glory, storms, wind, water, weather and fair events only. */
export function integrate(state: GameState, now: number): { state: GameState; events: readonly TimeChanged[] } {
  const from = state.time.lastSeen;
  // A non-finite clock is invalid input: Infinity would never end the wind scan, NaN would poison lastSeen.
  if (!Number.isFinite(now) || now <= from) return { state, events: [] };
  const land = landOf(state.village.id);
  // A land without wind (land 2) has no wind breakpoints and no storms; its water changes are events only.
  const wind = isWindLand(land) ? land : null;
  const windmill = wind === null ? 0 : levelOf(state.village, wind.mechanic.building);
  const cuts = wind === null ? [] : windBreakpoints(state.seed, from, now, wind);
  const events: TimeChanged[] =
    wind === null
      ? netsWaterChanges(state, now).map((c) => ({ type: 'WaterChanged', ...c }))
      : cuts.map((at) => ({
          type: 'WindChanged',
          at,
          from: windAt(state.seed, at - 1, wind),
          to: windAt(state.seed, at, wind),
        }));
  // The weather (M6-07): each change cuts the rates and tells render and audio.
  const weather = weatherChanges(state.seed, from, now);
  for (const at of weather)
    events.push({ type: 'WeatherChanged', at, from: weatherAt(state.seed, at - 1), to: weatherAt(state.seed, at) });
  // The fair day (M8-06) ends at `fairUntil`: one more cut of the rates, and an event for render only.
  const fairUntil = state.boosts.fairUntil;
  const fairEnds = fairUntil > from && fairUntil <= now;
  if (fairEnds) events.push({ type: 'FairEnded', at: fairUntil });
  // The visitor buff (M6-08) ends at its `until`: a cut of the rates too.
  const v = state.boosts.visitor;
  const buffEnd = v !== null && v.until > from && v.until <= now ? v.until : null;
  if (v !== null && buffEnd !== null) events.push({ type: 'VisitorBuffEnded', at: buffEnd, id: v.id });
  // Stable: the wind (or the water) first on a tie, as before.
  events.sort((x, y) => x.at - y.at);
  const segments = [
    ...cuts,
    ...weather,
    ...dayChanges(from, now, state.settings.tzOffsetMin),
    ...(fairEnds ? [fairUntil] : []),
    ...(buffEnd === null ? [] : [buffEnd]),
  ].sort((x, y) => x - y);
  let ducats = Big.ZERO;
  let glory = Big.ZERO;
  let storms = 0;
  let t0 = from;
  for (const t1 of [...segments, now]) {
    if (t1 > t0) {
      // The wind, the fair and the day's multipliers are constant on (t0, t1]: the modifiers at its start hold.
      const mods = collectModifiers(state, t0);
      const sec = (t1 - t0) / MS_PER_SEC;
      ducats = ducats.add(farmIncomeRate(state, mods).mul(sec));
      glory = glory.add(gloryRate(state, mods).mul(sec));
      if (wind !== null) storms += stormsSurvivedDuring(state.seed, t0, t1, windmill, wind);
    }
    t0 = t1;
  }
  return {
    state: {
      ...state,
      time: { ...state.time, lastSeen: now, maxSeen: Math.max(state.time.maxSeen, now) },
      currencies: {
        ...state.currencies,
        ducats: state.currencies.ducats.add(ducats),
        glory: state.currencies.glory.add(glory),
      },
      village: withStorms({ ...state.village, lifetimeDucats: state.village.lifetimeDucats.add(ducats) }, storms),
      // v7: the whole game's count too (the land's own starts again on a move).
      stats: storms === 0 ? state.stats : { ...state.stats, storms: state.stats.storms + storms },
    },
    events,
  };
}

/** `village` with `storms` more weathered (a land of the wind); any other land's mechanic is left as it is. */
function withStorms(village: VillageState, storms: number): VillageState {
  if (!isWindVillage(village)) return village;
  return { ...village, mechanic: { ...village.mechanic, stormsSurvived: village.mechanic.stormsSurvived + storms } };
}
