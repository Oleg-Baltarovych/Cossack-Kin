// The meta's actions — a lazy action group (ADR 020, 026; plan M6-08, M6-09; SPEC §2.6, §3.3, §3.9): `applyMeta`
// reduces `catchStork`, `tapVisitor`, `answerNews` and `claimAchievement` through the one action skeleton
// (`applyWith`); the views of the last two are `meta-selectors.ts`. The timetables stay pure functions of (seed, time) (`stork.ts`, `visitors.ts`); the buff's multiplier
// and its breakpoint live in the start (`collectModifiers`, `advance`). Nothing in the start imports this module
// (import-guard test).
//   stork    one catch a slot, only while it flies at the action's time (`lastSeen`): time alone never catches, so an
//            absence catches nothing. The reward is `hashUnit(seed, slot)` against `STORK.pysankaChance` — fixed by
//            the slot, so a reload or a later tap never re-rolls it (the RNG cursor is not touched).
//   visitor  one tap a visit, only a visit render can show (`visibleVisit`: the visitors' hours in the player's zone);
//            a buff of `VISITOR_BUFFS.durationSec` from the tap replaces the running one (buffs never stack, M6-06
//            review); the chumak pays his minutes of steady income at once and leaves the running buff alone.
//   news     one waits from its day on (`newsWaiting`), fixed by (seed, n, the season it opened in) and never lost; its
//            two rewards are fixed in content, so the preview (`newsView`), the answer and «▶ ×2» (`systems/ads.ts`,
//            the same `answerNews` with `mult`) are one step.
//   achievement  derived (`achievementCount` ≥ n), only the claim is stored; its pysanky as written (no holiday's ×).
import { HERO_IDS } from '../../content/heroes.ts';
import {
  ACHIEVEMENTS,
  NEWS_REWARDS,
  STORK,
  VISITOR_BUFFS,
  type AchievementCounter,
  type AchievementId,
  type NewsReward,
} from '../../content/meta.ts';
import { NEWS_DRAW } from '../../content/meta-time.ts';
import { NEWS, type NewsDef } from '../../content/news.ts';
import type { Season } from '../../content/season.ts';
import { applyWith, type ActionResult, type MetaAction } from '../actions.ts';
import type { GameEvent, NewsPick, RejectReason } from '../events.ts';
import { heroLevel } from '../modifiers.ts';
import { hash32, hashUnit } from '../rng.ts';
import type { GameState } from '../state.ts';
import { newsOpens, newsWaiting } from './daily.ts';
import { rollPeriods } from './day-roll.ts';
import { dayStart } from './quests.ts';
import { playPysanky } from './play-pysanky.ts';
import { earnPysanky, grantReward, type Granted } from './reward.ts';
import { seasonAt } from './season.ts';
import { storkAt } from './stork.ts';
import { visibleVisit } from './visitors.ts';

const MS_PER_SEC = 1000;
const SEC_PER_MIN = 60;

type Step = { readonly state: GameState; readonly events: GameEvent[] } | RejectReason;

/** Whether the stork of `slot` pays a pysanka (else income): fixed by (seed, slot), ADR 026. */
export const storkPaysPysanka = (seed: number, slot: number): boolean => hashUnit(seed, slot) < STORK.pysankaChance;

/** `sec` seconds of steady income, credited (a reward in minutes: the steady rate, with its floor). */
export function incomeFor(s: GameState, sec: number): { state: GameState; granted: Granted } {
  return grantReward(s, { kind: 'incomeMinutes', minutes: sec / SEC_PER_MIN });
}

/** Catches the stork of `slot` at `lastSeen`. Refusals: `notFlying` — not in the air now; `caught` — caught already. */
export function catchStork(s: GameState, slot: number): Step {
  const f = storkAt(s.seed, s.time.lastSeen);
  if (f === null || f.slot !== slot) return 'notFlying';
  if (s.stork.slot >= slot) return 'caught';
  let got: { state: GameState; granted: Granted };
  if (storkPaysPysanka(s.seed, slot)) {
    const state = earnPysanky(s, playPysanky(s, STORK.pysanky));
    got = { state, granted: { currency: 'pysanky', amount: state.currencies.pysanky - s.currencies.pysanky } };
  } else got = incomeFor(s, STORK.incomeSec);
  const { state, granted } = got;
  return {
    state: { ...state, stork: { slot }, stats: { ...state.stats, storks: state.stats.storks + 1 } },
    events: [{ type: 'StorkCaught', slot, granted }],
  };
}

/**
 * Taps the visitor of visit slot `slot` at `lastSeen`. Refusals: `notVisiting` — no such visit on screen now;
 * `claimed` — this visit was tapped already. Every tap counts in `visitorBuffs` (the chumak's too).
 */
export function tapVisitor(s: GameState, slot: number): Step {
  const at = s.time.lastSeen;
  const v = visibleVisit(s.seed, at, s.settings.tzOffsetMin);
  if (v === null || v.slot !== slot) return 'notVisiting';
  if (s.visitors.slot >= slot) return 'claimed';
  const tapped: GameState = {
    ...s,
    visitors: { slot },
    stats: { ...s.stats, visitorBuffs: s.stats.visitorBuffs + 1 },
  };
  const buff = VISITOR_BUFFS.buffs[v.visitor];
  if (buff.kind === 'now') {
    const g = grantReward(tapped, buff.reward);
    return {
      state: g.state,
      events: [{ type: 'VisitorTapped', slot, visitor: v.visitor, until: null, granted: g.granted }],
    };
  }
  const until = at + VISITOR_BUFFS.durationSec * MS_PER_SEC;
  return {
    state: { ...tapped, boosts: { ...s.boosts, visitor: { id: v.visitor, until, doubled: false } } },
    events: [{ type: 'VisitorTapped', slot, visitor: v.visitor, until, granted: null }],
  };
}

// ---- News of the day (Q5) ----

/**
 * News `n` of `seed` among the items of `season`: `pickStable`'s rendezvous weights by the item's index in the whole
 * list, so an item appended or out of season never moves a pick between the others. (Every season has items to draw:
 * content test.)
 */
export function pickNews<D extends NewsDef>(list: readonly D[], seed: number, n: number, season: Season): D {
  const base = hash32(hash32(seed, NEWS_DRAW.salt), n);
  let best: D | undefined;
  let bestWeight = -1;
  list.forEach((d, i) => {
    if (d.season !== undefined && d.season !== season && !d.season.includes(season)) return;
    const w = hash32(base, i);
    if (w > bestWeight) {
      best = d;
      bestWeight = w;
    }
  });
  if (best === undefined) throw new Error(`news: none for ${season}`);
  return best;
}

/** The news waiting, or the next one: its season is that of the day it opens, so it stays the same however long it waits. */
export function newsItem(s: GameState): (typeof NEWS.list)[number] {
  const tz = s.settings.tzOffsetMin;
  return pickNews(NEWS.list, s.seed, s.news.n, seasonAt(dayStart(newsOpens(s), tz), tz));
}

/**
 * Answers the waiting news `n` with its answer `pick`. Refusals: `stale` — another news waits now; `notReady` — its day
 * has not come; `range` — no such answer. A buff replaces the running one and counts in `visitorBuffs`, like a visit's.
 * `mult` («▶ ×2») multiplies the amount, or the buff's length; `offered` — the ad's start: the holiday of the pysanky.
 */
export function answerNews(s: GameState, n: number, pick: NewsPick, mult = 1, offered = s.time.lastSeen): Step {
  if (n !== s.news.n) return 'stale';
  if (!newsWaiting(s)) return 'notReady';
  const { id, answers } = newsItem(s);
  // The debug hook sends any payload: a pick outside the two is refused, not thrown at.
  const chosen = (answers as readonly (keyof typeof NEWS_REWARDS)[])[pick];
  if (chosen === undefined) return 'range';
  const reward: NewsReward = NEWS_REWARDS[chosen];
  const answered: GameState = {
    ...s,
    news: { n: n + 1, day: s.quests.daily.day },
    stats: { ...s.stats, newsAnswered: s.stats.newsAnswered + 1 },
  };
  const done = (state: GameState, granted: Granted | null, until: number | null): Step => ({
    state,
    events: [{ type: 'NewsAnswered', n, id, pick, granted, until }],
  });
  switch (reward.kind) {
    case 'incomeMinutes':
    case 'gloryMinutes': {
      const g = grantReward(answered, { kind: reward.kind, minutes: reward.minutes * mult });
      return done(g.state, g.granted, null);
    }
    case 'pysanky': {
      const state = earnPysanky(answered, playPysanky(s, reward.n, offered) * mult);
      return done(state, { currency: 'pysanky', amount: state.currencies.pysanky - s.currencies.pysanky }, null);
    }
    case 'buff': {
      const until = s.time.lastSeen + VISITOR_BUFFS.durationSec * mult * MS_PER_SEC;
      return done(
        {
          ...answered,
          // `doubled` whatever its length: an answered news is never doubled later, by the visitor's ad either.
          boosts: { ...s.boosts, visitor: { id: reward.visitor, until, doubled: true } },
          stats: { ...answered.stats, visitorBuffs: s.stats.visitorBuffs + 1 },
        },
        null,
        until,
      );
    }
  }
}

/** The `news` placement's `ref`: news `n` with the answer `pick` (the ad answers it, so it must name both). */
export const newsRef = (n: number, pick: NewsPick): number => n * 2 + pick;

/** «▶ ×2» on the news (`systems/ads.ts`): the news of `ref` answered with the chosen reward × `mult`. */
export function answerNewsDoubled(s: GameState, ref: number | undefined, mult: number, offered: number): Step {
  if (ref === undefined || !Number.isInteger(ref) || ref < 0) return 'range';
  return answerNews(s, Math.floor(ref / 2), ref % 2 === 0 ? 0 : 1, mult, offered);
}

// ---- Achievements (Q8) ----

/** The fact an achievement counts: a monotone `stats` counter, the relics found or the heroes who came. */
export function achievementCount(s: GameState, counter: AchievementCounter): number {
  if (counter === 'relics') return s.relics.length;
  if (counter === 'heroes') {
    // Counted in place: the «Досягнення» entry's dot asks on every tick.
    let came = 0;
    for (const id of HERO_IDS) if (heroLevel(id, s) > 0) came += 1;
    return came;
  }
  return s.stats[counter];
}

/** Takes the pysanky of achievement `id`. Refusals: `claimed`, `notDone`; `range` — no such achievement. */
export function claimAchievement(s: GameState, id: AchievementId): Step {
  const def = ACHIEVEMENTS.list.find((a) => a.id === id);
  if (def === undefined) return 'range';
  if (s.achievements.includes(id)) return 'claimed';
  if (achievementCount(s, def.counter) < def.n) return 'notDone';
  const state = earnPysanky(s, def.pysanky);
  return {
    state: {
      ...state,
      achievements: [...s.achievements, id],
      stats: { ...state.stats, achievementsClaimed: s.stats.achievementsClaimed + 1 },
    },
    events: [{ type: 'AchievementClaimed', id, pysanky: state.currencies.pysanky - s.currencies.pysanky }],
  };
}

/** Applies a meta action at `now` (through `applyWith`). */
export function applyMeta(state: GameState, a: MetaAction, now: number): ActionResult {
  return applyWith(state, now, a.type, (s, at) => {
    switch (a.type) {
      case 'catchStork':
        return catchStork(s, a.slot);
      case 'tapVisitor':
        return tapVisitor(s, a.slot);
      case 'answerNews':
        return answerNews(rollPeriods(s, at, at), a.n, a.pick);
      case 'claimAchievement':
        return claimAchievement(s, a.id);
    }
  });
}
