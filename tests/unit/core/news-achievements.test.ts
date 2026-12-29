// M6-09 (plan M6 §0, AC 5, 7; Q5, Q8; ADR 026; SPEC §2.6, §3.9, §4.3): the news of the day and the achievements — the
// other half of the lazy `applyMeta` group. News `n` is fixed by (seed, n, the season it opened in), waits without
// expiry and never stacks; its two rewards are known before the choice and granted as shown; «▶ ×2» answers it with
// the chosen reward doubled. An achievement is derived from monotone facts; only its claim is stored.
import { describe, expect, it } from 'vitest';
import { HERO_IDS } from '../../../src/content/heroes.ts';
import {
  ACHIEVEMENTS,
  NEWS_REWARDS,
  VISITOR_BUFFS,
  type AchievementId,
  type NewsReward,
} from '../../../src/content/meta.ts';
import { NEWS_DRAW } from '../../../src/content/meta-time.ts';
import { SEASON_OF_MONTH, type Season } from '../../../src/content/season.ts';
import { ADS } from '../../../src/content/monetization.ts';
import { NEWS, type NewsDef } from '../../../src/content/news.ts';
import { PYSANKY_MAX } from '../../../src/content/numbers.ts';
import { RELIC_IDS } from '../../../src/content/relics.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import type { Action } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { achievementsClaimable, achievementViews, newsView } from '../../../src/core/meta-selectors.ts';
import { visitorBuffView } from '../../../src/core/guest-selectors.ts';
import { visitorMultAt } from '../../../src/core/modifiers.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import { hash32, pickStable } from '../../../src/core/rng.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { adOffer, adRefs } from '../../../src/core/systems/ads.ts';
import { newsWaiting } from '../../../src/core/systems/daily.ts';
import { newsItem, newsRef, pickNews } from '../../../src/core/systems/meta-actions.ts';
import { visibleVisit, visitOfSlot, visitSlot, type Visit } from '../../../src/core/systems/visitors.ts';
import { tabMarks } from '../../../src/core/tab-selectors.ts';
import { LAND1_BEAT_IDS, withOwnLevels } from './land1.ts';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const BUFF_MS = VISITOR_BUFFS.durationSec * SEC;
const MULT = ADS.placements.news.reward.mult;
const RIGHTS = { noAds: false };
/** The first game day with news, as a shift from the first day. */
const OPENS = (NEWS_DRAW.opensOnGameDay - 1) * DAY;
/** An ordinary noon (no holiday near), and one inside Koliada. */
const ORDINARY = Date.UTC(2026, 10, 10, 12);
const POKROVA = Date.UTC(2027, 9, 1, 12);
const KOLIADA = Date.UTC(2026, 11, 28, 12);
const SEASONS: readonly Season[] = [...new Set(SEASON_OF_MONTH)];

const of = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T): Extract<GameEvent, { type: T }>[] =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const rejected = (events: readonly GameEvent[]): string | undefined => of(events, 'ActionRejected')[0]?.reason;
/** Runs an action through its group and checks the state it leaves against the save gate. */
function run(s: GameState, a: Action, now: number): { state: GameState; events: readonly GameEvent[] } {
  const r = applyAny(s, a, now);
  const v = validateState(JSON.parse(JSON.stringify(r.state)));
  expect(v.ok ? 'ok' : `${v.error.reason} at ${v.error.path}`, a.type).toBe('ok');
  return r;
}
const answer = (n: number, pick: 0 | 1): Action => ({ type: 'answerNews', n, pick });
const ad = (n: number, pick: 0 | 1, shownAt?: number): Action => ({
  type: 'adReward',
  placement: 'news',
  ref: newsRef(n, pick),
  proof: 'rewarded',
  ...(shownAt === undefined ? {} : { shownAt }),
});

/** A land-1 game with income and glory whose first news opened today (`now`: the noon it is played at). */
function game(seed: number, now: number, patch: Partial<GameState> = {}): GameState {
  const s = createInitialState({ seed, now: now - OPENS });
  const played: GameState = {
    ...s,
    story: { seen: [...LAND1_BEAT_IDS] },
    army: { infantry: 12 },
    stats: { ...s.stats, hires: 12 },
    village: {
      ...withOwnLevels(s.village, { field: 40, garden: 35, windmill: 20 }),
      sichLevels: { ...s.village.sichLevels, walls: 6, kurins: 4, maidan: 3 },
    },
    ...patch,
  };
  return advance(played, now).state;
}
/** A game (some seed) whose waiting news offers `want` on some answer: the state and that pick. */
function gameWith(now: number, want: (r: NewsReward) => boolean): { s: GameState; pick: 0 | 1 } {
  for (let seed = 1; seed < 400; seed++) {
    const s = game(seed, now);
    for (const pick of [0, 1] as const) if (want(NEWS_REWARDS[newsItem(s).answers[pick]])) return { s, pick };
  }
  throw new Error('no seed offers such an answer');
}

describe('the draw: a stable pick among the season’s items (Q5)', () => {
  const inSeason = (d: NewsDef, season: Season): boolean =>
    d.season === undefined || (typeof d.season === 'string' ? d.season === season : d.season.includes(season));

  it('takes only untagged items and the season’s own, over every season', () => {
    for (const season of SEASONS)
      for (let n = 0; n < 300; n++) {
        const id = pickNews(NEWS.list, 7, n, season).id;
        const def = NEWS.list.find((d) => d.id === id);
        expect(def && inSeason(def, season), `${season} ${String(n)} ${id}`).toBe(true);
      }
  });

  it('with no tags it is pickStable; an item appended only takes picks, never moves them between the old ones', () => {
    const plain: readonly NewsDef[] = NEWS.list.map((d) => ({ id: d.id, answers: d.answers }));
    const grown: readonly NewsDef[] = [...NEWS.list, { id: 'later', answers: ['income10', 'glory5'] }];
    let taken = 0;
    for (let n = 0; n < 500; n++) {
      expect(pickNews(plain, 3, n, 'summer')).toBe(plain[pickStable(hash32(3, NEWS_DRAW.salt), n, plain.length)]);
      const now = pickNews(grown, 3, n, 'winter').id;
      if (now === 'later') taken += 1;
      else expect(now).toBe(pickNews(NEWS.list, 3, n, 'winter').id);
    }
    expect(taken).toBeGreaterThan(0);
  });

  it('two seasons agree on every untagged pick they both could make (weights by the global index)', () => {
    const wins = (season: Season, n: number): NewsDef => pickNews(NEWS.list, 5, n, season);
    let same = 0;
    for (let n = 0; n < 300; n++) {
      const a = wins('summer', n);
      const b = wins('winter', n);
      if (a.season === undefined && b.season === undefined) {
        expect(a.id).toBe(b.id);
        same += 1;
      }
    }
    expect(same).toBeGreaterThan(20);
  });
});

describe('when a news waits (Q5): from its game day, one a day, with no expiry', () => {
  it('opens at the local midnight of game day `opensOnGameDay`: notReady before, no view and no dot', () => {
    const s = createInitialState({ seed: 1, now: ORDINARY });
    const midnight = Date.UTC(2026, 10, 10) + OPENS;
    const before = advance(s, midnight - 1).state;
    expect(newsView(before)).toBeNull();
    expect(rejected(run(before, answer(0, 0), midnight - 1).events)).toBe('notReady');
    const after = advance(before, midnight).state;
    expect(newsView(after)?.n).toBe(0);
    expect(rejected(run(after, answer(0, 0), midnight).events)).toBeUndefined();
  });

  it('after an answer the next waits for the next local day; a repeat of the answered one is stale', () => {
    const s = game(1, ORDINARY);
    const r = run(s, answer(0, 0), ORDINARY + MIN);
    expect(rejected(r.events)).toBeUndefined();
    expect(r.state.news).toEqual({ n: 1, day: r.state.quests.daily.day });
    expect(r.state.stats.newsAnswered).toBe(1);
    expect(newsView(r.state)).toBeNull();
    const again = run(r.state, answer(0, 1), ORDINARY + 2 * MIN);
    expect(rejected(again.events)).toBe('stale');
    expect(again.state.currencies).toEqual(advance(r.state, ORDINARY + 2 * MIN).state.currencies);
    expect(rejected(run(r.state, answer(1, 0), ORDINARY + 2 * MIN).events)).toBe('notReady');
    expect(rejected(run(r.state, answer(1, 0), ORDINARY + DAY).events)).toBeUndefined();
  });

  it('an absence never answers and never stacks: the same news waits after 60 days, across a season', () => {
    const s = game(2, ORDINARY);
    const id = newsView(s)?.id;
    const back = applyOffline(s, ORDINARY + 60 * DAY).state;
    expect(back.news).toEqual(s.news);
    expect(back.stats.newsAnswered).toBe(0);
    expect(newsView(back)).toMatchObject({ n: 0, id });
    const r = run(back, answer(0, 0), back.time.lastSeen);
    expect(rejected(run(r.state, answer(1, 0), back.time.lastSeen).events)).toBe('notReady');
  });

  it('a clock set back or a zone moved west gives no second news of the day', () => {
    const answered = run(game(1, ORDINARY), answer(0, 0), ORDINARY).state;
    expect(rejected(run(answered, answer(1, 0), ORDINARY - 3 * DAY).events)).toBe('notReady');
    const west = run(answered, { type: 'setSettings', tzOffsetMin: -720 }, ORDINARY).state;
    expect(rejected(run(west, answer(1, 0), ORDINARY).events)).toBe('notReady');
  });

  it('an answer outside the two is refused', () => {
    // A pick no typed caller can send (the debug hook takes any payload).
    const bad = { type: 'answerNews', n: 0, pick: 2 as 0 };
    expect(rejected(run(game(1, ORDINARY), bad as Action, ORDINARY).events)).toBe('range');
  });
});

describe('the reward: preview = grant, never rolled (AC 5)', () => {
  it('both previews over many seeds are exactly what the answer grants; the RNG cursor does not move', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = game(seed, ORDINARY);
      const view = newsView(s);
      if (view === null) throw new Error('news expected');
      for (const pick of [0, 1] as const) {
        const shown = view.answers[pick];
        const r = run(s, answer(0, pick), ORDINARY);
        const [e] = of(r.events, 'NewsAnswered');
        expect(e).toMatchObject({ n: 0, id: view.id, pick });
        expect(e?.granted ?? null).toEqual(shown.granted);
        expect(r.state.rng).toEqual(s.rng);
        kinds.add(shown.reward.kind);
        const c = r.state.currencies;
        if (shown.granted?.currency === 'pysanky') expect(c.pysanky).toBe(shown.granted.amount);
        else if (shown.granted?.currency === 'ducats')
          expect(c.ducats.sub(s.currencies.ducats).div(shown.granted.amount).toNumber()).toBeCloseTo(1, 9);
        else if (shown.granted?.currency === 'glory')
          expect(c.glory.sub(s.currencies.glory).div(shown.granted.amount).toNumber()).toBeCloseTo(1, 9);
        else {
          expect(shown.buffSec).toBe(VISITOR_BUFFS.durationSec);
          if (shown.reward.kind !== 'buff') throw new Error('buff expected');
          const until = ORDINARY + BUFF_MS;
          expect(e?.until).toBe(until);
          expect(r.state.boosts.visitor).toEqual({ id: shown.reward.visitor, until, doubled: true });
          expect(r.state.stats.visitorBuffs).toBe(1);
        }
      }
    }
    expect([...kinds].sort()).toEqual(['buff', 'gloryMinutes', 'incomeMinutes', 'pysanky']);
  });

  it('a news buff replaces the running one', () => {
    const { s, pick } = gameWith(ORDINARY, (r) => r.kind === 'buff');
    const busy: GameState = {
      ...s,
      stats: { ...s.stats, visitorBuffs: 1 },
      boosts: { ...s.boosts, visitor: { id: 'lirnyk', until: ORDINARY + 40 * MIN, doubled: true } },
    };
    const r = run(busy, answer(0, pick), ORDINARY);
    expect(r.state.boosts.visitor).toMatchObject({ until: ORDINARY + BUFF_MS, doubled: true });
    expect(r.state.boosts.visitor?.id).not.toBe('lirnyk');
  });

  it('«▶ ×2» is worth an ad only if the doubled buff adds something before it ends (M6-15 review)', () => {
    const seen = new Set<string>();
    // Pokrova's last half-hour: the doubled hour outlives the holiday; from its noon it does not.
    const lateEve = POKROVA - (POKROVA % DAY) + DAY - 30 * MIN;
    for (const [now, fairFor] of [
      [ORDINARY, 0],
      [ORDINARY, 40 * MIN],
      [ORDINARY, 60 * MIN],
      [ORDINARY, 180 * MIN],
      [POKROVA, 0],
      [lateEve, 0],
    ] as const)
      for (let seed = 1; seed < 60; seed++) {
        const g = game(seed, now);
        const s: GameState = { ...g, boosts: { ...g.boosts, fairUntil: fairFor === 0 ? 0 : now + fairFor } };
        const view = newsView(s);
        for (const pick of [0, 1] as const) {
          const shown = view?.answers[pick];
          if (shown?.reward.kind !== 'buff') {
            expect(shown?.worthDouble).toBe(true);
            continue;
          }
          const visitor = shown.reward.visitor;
          const field = visitor === 'hanchar' ? 'incomeMult' : visitor === 'kobzar' ? 'gloryMult' : null;
          if (field === null) {
            expect(shown.worthDouble).toBe(true);
            continue;
          }
          const doubled: GameState = {
            ...s,
            boosts: { ...s.boosts, visitor: { id: visitor, until: now + 2 * BUFF_MS, doubled: true } },
          };
          let adds = false;
          for (let t = now; t < now + 2 * BUFF_MS; t += MIN) adds ||= visitorMultAt(doubled, t, field) > 1;
          expect(shown.worthDouble, `${visitor} fair ${String(fairFor)} seed ${String(seed)}`).toBe(adds);
          seen.add(`${visitor} ${String(shown.buff?.idle)} ${String(adds)}`);
        }
      }
    for (const v of ['hanchar', 'kobzar'])
      expect([...seen].filter((k) => k.startsWith(v)).sort()).toEqual([
        `${v} false true`,
        `${v} true false`,
        `${v} true true`,
      ]);
  });

  it('a buff is previewed as it will be in force: its percent, or idle under the day’s ceiling (M6-15)', () => {
    const seen = new Set<string>();
    for (const [now, fairFor] of [
      [ORDINARY, 0],
      [ORDINARY, 5 * MIN],
      [POKROVA, 0],
    ] as const)
      for (let seed = 1; seed < 60; seed++) {
        const g = game(seed, now);
        const s: GameState = { ...g, boosts: { ...g.boosts, fairUntil: fairFor === 0 ? 0 : now + fairFor } };
        const view = newsView(s);
        for (const pick of [0, 1] as const) {
          const shown = view?.answers[pick];
          if (shown?.reward.kind !== 'buff') {
            expect(shown?.buff).toBeNull();
            continue;
          }
          const after = visitorBuffView(run(s, answer(0, pick), now).state);
          expect(shown.buff).toEqual(after);
          seen.add(`${shown.reward.visitor} ${String(after?.idle)}`);
        }
      }
    expect([...seen].sort()).toEqual(['hanchar false', 'hanchar true', 'kobzar false', 'kobzar true']);
  });

  it('a pysanka is a pysanka of play: two in Koliada, as the preview says', () => {
    const { s, pick } = gameWith(KOLIADA, (r) => r.kind === 'pysanky');
    expect(newsView(s)?.answers[pick].granted).toEqual({ currency: 'pysanky', amount: 2 });
    expect(run(s, answer(0, pick), KOLIADA).state.stats.pysankyEarned).toBe(2);
  });
});

describe('«▶ ×2» on the news (SPEC §4.3): the answer chosen, doubled, once a day', () => {
  it('the offer is what the ad grants: every kind doubled (a buff: its length), the news answered', () => {
    for (const kind of ['incomeMinutes', 'gloryMinutes', 'pysanky', 'buff'] as const) {
      const { s, pick } = gameWith(ORDINARY, (r) => r.kind === kind);
      const offer = adOffer(s, 'news', newsRef(0, pick), ORDINARY, RIGHTS);
      const r = run(s, ad(0, pick), ORDINARY);
      if (offer.kind !== 'ready') throw new Error(`${kind}: ${offer.kind}`);
      expect(of(r.events, 'NewsAnswered'), kind).toEqual(offer.events);
      const [once] = of(run(s, answer(0, pick), ORDINARY).events, 'NewsAnswered');
      const [twice] = of(r.events, 'NewsAnswered');
      if (kind === 'buff') {
        const until = ORDINARY + MULT * BUFF_MS;
        expect(twice?.until).toBe(until);
        expect(r.state.boosts.visitor).toMatchObject({ until, doubled: true });
      } else if (once?.granted?.currency === 'pysanky') {
        expect(twice?.granted?.amount).toBe(once.granted.amount * MULT);
      } else {
        const [a, b] = [once?.granted?.amount, twice?.granted?.amount];
        if (typeof a !== 'object' || typeof b !== 'object') throw new Error('amounts expected');
        expect(b.div(a).toNumber(), kind).toBeCloseTo(MULT, 9);
      }
      expect(r.state.news.n, kind).toBe(1);
      expect(r.state.ads.counts.news, kind).toBe(1);
    }
  });

  it('nothing without a waiting news: not yet, answered already, a wrong ref', () => {
    const s = game(1, ORDINARY);
    const reason = (x: GameState, ref: number | undefined): unknown => adOffer(x, 'news', ref, ORDINARY, RIGHTS);
    const early = createInitialState({ seed: 1, now: ORDINARY });
    expect(reason(early, newsRef(0, 0))).toEqual({ kind: 'locked', reason: 'notReady' });
    const done = run(s, answer(0, 0), ORDINARY).state;
    expect(reason(done, newsRef(0, 0))).toEqual({ kind: 'locked', reason: 'stale' });
    for (const ref of [undefined, -1, 0.5, NaN])
      expect(reason(s, ref), String(ref)).toEqual({ kind: 'locked', reason: 'range' });
  });

  it('adRefs names both answers of the waiting news, each ready', () => {
    const s = game(1, ORDINARY);
    expect(adRefs(s, 'news')).toEqual([newsRef(0, 0), newsRef(0, 1)]);
    for (const ref of adRefs(s, 'news')) expect(adOffer(s, 'news', ref, ORDINARY, RIGHTS).kind).toBe('ready');
  });

  it('a watched ad pays though the day changed during the show; it counts in the new day', () => {
    const s = game(1, ORDINARY);
    const midnight = Date.UTC(2026, 10, 11);
    const shown = advance(s, midnight - MIN).state;
    const offer = adOffer(shown, 'news', newsRef(0, 0), midnight - MIN, RIGHTS);
    if (offer.kind !== 'ready') throw new Error('offer expected');
    const r = run(shown, ad(0, 0, midnight - MIN), midnight + MIN);
    expect(rejected(r.events)).toBeUndefined();
    expect(of(r.events, 'NewsAnswered')).toEqual(offer.events);
    expect(r.state.ads.day).toBe(shown.quests.daily.day + 1);
    expect(r.state.ads.counts.news).toBe(1);
  });

  it('a show across a season’s midnight pays the very news it showed', () => {
    // 30 November → 1 December: autumn ends during the show.
    const noon = Date.UTC(2026, 10, 30, 12);
    const midnight = Date.UTC(2026, 11, 1);
    for (let seed = 1; seed <= 60; seed++) {
      const s = advance(game(seed, noon), midnight - MIN).state;
      const id = newsView(s)?.id;
      const r = run(s, ad(0, 1, midnight - MIN), midnight + MIN);
      expect(of(r.events, 'NewsAnswered')[0]?.id, String(seed)).toBe(id);
    }
  });

  it('a show across Koliada’s end pays the pysanky offered', () => {
    // Koliada runs to the end of 6 January.
    const { s, pick } = gameWith(Date.UTC(2027, 0, 6, 12), (r) => r.kind === 'pysanky');
    const midnight = Date.UTC(2027, 0, 7);
    const shown = advance(s, midnight - MIN).state;
    const paid = (shownAt?: number): number =>
      run(shown, ad(0, pick, shownAt), midnight + MIN).state.stats.pysankyEarned;
    expect(paid(midnight - MIN)).toBe(2 * MULT);
    // Without a start (or with a forged future one) the grant's own time counts.
    expect(paid()).toBe(MULT);
    expect(paid(midnight + HOUR)).toBe(MULT);
  });
});

describe('a news buff is not a visit’s: «▶ ×2 тривалість» of the visitor leaves it alone', () => {
  it('the same visitor tapped, his buff replaced by the news’ during the visit or after it: never offered', () => {
    const tapped = (): { s: GameState; v: Visit; pick: 0 | 1 } => {
      for (let seed = 1; seed < 400; seed++) {
        const s = game(seed, ORDINARY - 4 * HOUR);
        const item = newsItem(s);
        for (let slot = visitSlot(s.time.lastSeen) + 1; slot < visitSlot(s.time.lastSeen) + 30; slot++) {
          const v = visitOfSlot(seed, slot);
          if (!v || visibleVisit(seed, v.start, 0) === null || v.end > ORDINARY + 8 * HOUR) continue;
          for (const pick of [0, 1] as const) {
            const r: NewsReward = NEWS_REWARDS[item.answers[pick]];
            if (r.kind === 'buff' && r.visitor === v.visitor) return { s, v, pick };
          }
        }
      }
      throw new Error('no such seed');
    };
    const { s, v, pick } = tapped();
    const visit = run(advance(s, v.start).state, { type: 'tapVisitor', slot: v.slot }, v.start).state;
    expect(adOffer(visit, 'visitor', v.slot, v.start, RIGHTS).kind).toBe('ready');
    for (const at of [v.start, v.start + MIN, v.end, v.end + 25 * MIN]) {
      const news = run(advance(visit, at).state, answer(0, pick), at).state;
      expect(news.boosts.visitor?.until, 'the news’ own buff').toBe(at + BUFF_MS);
      expect(adOffer(news, 'visitor', v.slot, at, RIGHTS).kind).not.toBe('ready');
    }
  });
});

describe('achievements (Q8): derived, claimed once', () => {
  const with100 = (n: number): GameState => {
    const s = game(1, ORDINARY);
    return { ...s, stats: { ...s.stats, taps: n } };
  };
  const taps = ACHIEVEMENTS.list.filter((a) => a.counter === 'taps');
  const first = taps[0];
  if (first === undefined) throw new Error('content: no taps achievement');

  it('a view a row in content order: progress capped at n, done from the threshold on', () => {
    const at = (n: number) => achievementViews(with100(n)).find((a) => a.id === first.id);
    expect(achievementViews(with100(0)).map((a) => a.id)).toEqual(ACHIEVEMENTS.list.map((a) => a.id));
    expect(at(first.n - 1)).toMatchObject({ progress: first.n - 1, n: first.n, done: false, claimed: false });
    expect(at(first.n)).toMatchObject({ progress: first.n, done: true, claimed: false, pysanky: first.pysanky });
    expect(at(first.n + 5)).toMatchObject({ progress: first.n, done: true });
  });

  it('every counter grows from its own fact: the stats, the relics found, the heroes who came', () => {
    const s = game(1, ORDINARY);
    for (const def of ACHIEVEMENTS.list) {
      const c = def.counter;
      const grown: GameState =
        c === 'relics'
          ? { ...s, relics: RELIC_IDS.slice(0, def.n) }
          : c === 'heroes'
            ? { ...s, heroes: Object.fromEntries(HERO_IDS.map((h) => [h, 1])) }
            : { ...s, stats: { ...s.stats, [c]: def.n } };
      const fresh = c === 'relics' ? { ...s, relics: [] } : c === 'heroes' ? { ...s, heroes: {} } : s;
      const done = (x: GameState): boolean | undefined => achievementViews(x).find((a) => a.id === def.id)?.done;
      expect(done(grown), def.id).toBe(true);
      if (c !== 'hires' || def.n > s.stats.hires) expect(done(fresh), def.id).toBe(false);
    }
  });

  it('claimAchievement pays its pysanky as earned, once; notDone before the threshold; Koliada does not double it', () => {
    const early = with100(first.n - 1);
    const no = run(early, { type: 'claimAchievement', id: first.id }, ORDINARY);
    expect(rejected(no.events)).toBe('notDone');
    expect(no.state.currencies).toEqual(early.currencies);
    const base = game(1, KOLIADA);
    const s: GameState = { ...base, stats: { ...base.stats, taps: first.n } };
    const r = run(s, { type: 'claimAchievement', id: first.id }, KOLIADA);
    expect(of(r.events, 'AchievementClaimed')).toEqual([
      { type: 'AchievementClaimed', id: first.id, pysanky: first.pysanky },
    ]);
    expect(r.state.currencies.pysanky).toBe(first.pysanky);
    expect(r.state.stats.pysankyEarned).toBe(first.pysanky);
    expect(r.state.achievements).toEqual([first.id]);
    expect(r.state.stats.achievementsClaimed).toBe(1);
    const again = run(r.state, { type: 'claimAchievement', id: first.id }, KOLIADA);
    expect(rejected(again.events)).toBe('claimed');
    expect(again.state.currencies.pysanky).toBe(first.pysanky);
  });

  it('an unknown achievement is refused', () => {
    const s = with100(first.n);
    // A forged id: outside the literal union on purpose.
    const r = run(s, { type: 'claimAchievement', id: 'nope' as AchievementId }, ORDINARY);
    expect(rejected(r.events)).toBe('range');
    expect(r.state.currencies).toEqual(s.currencies);
  });

  it('time alone claims nothing; at the pysanky limit the claim still passes the gate', () => {
    const s = with100(first.n);
    expect(applyOffline(s, ORDINARY + DAY).state.achievements).toEqual([]);
    const full: GameState = {
      ...s,
      currencies: { ...s.currencies, pysanky: PYSANKY_MAX },
      stats: { ...s.stats, pysankyEarned: PYSANKY_MAX },
    };
    const r = run(full, { type: 'claimAchievement', id: first.id }, ORDINARY);
    expect(of(r.events, 'AchievementClaimed')[0]?.pysanky).toBe(0);
  });

  it('achievementsClaimable (the page’s dot): lit by one done and unclaimed, out once claimed', () => {
    const base = game(1, ORDINARY);
    const clean: GameState = { ...base, relics: [], heroes: {}, stats: { ...base.stats, hires: 12, taps: first.n } };
    let s = clean;
    expect(achievementsClaimable(s)).toBe(true);
    for (const a of achievementViews(clean))
      if (a.done) s = applyAny(s, { type: 'claimAchievement', id: a.id }, ORDINARY).state;
    expect(achievementsClaimable(s)).toBe(false);
  });
});

describe('the «Ще» dot: a waiting news lights it (M6-15)', () => {
  /** An untouched game on a later day with nothing else to claim: today's calendar step taken. */
  const quiet = (ms: number): GameState => {
    const s = advance(createInitialState({ seed: 1, now: ORDINARY }), ORDINARY + ms).state;
    return {
      ...s,
      daily: { ...s.daily, claimedDay: s.quests.daily.day },
      stats: { ...s.stats, calendarClaims: 1 },
    };
  };

  it('lit with the sheet down and only a news waiting; out with the sheet up, before its day and once answered', () => {
    const s = quiet(OPENS);
    expect(newsWaiting(s)).toBe(true);
    expect(tabMarks(s, true).more).toBe(true);
    expect(tabMarks(s, false).more).toBe(false);
    const early = quiet(OPENS - DAY);
    expect(newsWaiting(early)).toBe(false);
    expect(tabMarks(early, true).more).toBe(false);
    expect(tabMarks(run(s, answer(0, 0), ORDINARY + OPENS).state, true).more).toBe(false);
  });

  it('an achievement to claim marks its entry only (SPEC §3.9): the tab stays dark', () => {
    const s = quiet(OPENS - DAY);
    const done: GameState = { ...s, stats: { ...s.stats, storks: 1e6 } };
    expect(achievementsClaimable(done)).toBe(true);
    expect(tabMarks(done, true).more).toBe(false);
  });
});
