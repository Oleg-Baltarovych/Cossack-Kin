// What the news window and the «Досягнення» page show (plan M6-09; Q5, Q8; SPEC §2.6, §3.9) — lazy, like the actions
// (`systems/meta-actions.ts`): the start holds only the «Ще» dot (`newsWaiting`). A news preview runs the answer itself,
// so it is the grant by construction.
import {
  ACHIEVEMENTS,
  NEWS_REWARDS,
  VISITOR_BUFFS,
  type AchievementCounter,
  type AchievementId,
  type NewsReward,
} from '../content/meta.ts';
import { ADS } from '../content/monetization.ts';
import type { NewsId } from '../content/news.ts';
import type { NewsPick } from './events.ts';
import { ceilingEnd, visitorBuffView, type VisitorBuffView } from './guest-selectors.ts';
import type { GameState } from './state.ts';
import { newsWaiting } from './systems/daily.ts';
import { rollPeriods } from './systems/day-roll.ts';
import { achievementCount, answerNews, newsItem } from './systems/meta-actions.ts';
import type { Granted } from './systems/reward.ts';

const MS_PER_SEC = 1000;

/** One answer: its content row, what it would credit now (null: a buff) and the buff's length (null: none). */
export interface NewsAnswerView {
  readonly reward: NewsReward;
  readonly granted: Granted | null;
  readonly buffSec: number | null;
  /** The buff as it would be in force (null: none): its percent, or idle under the day's ceiling. */
  readonly buff: VisitorBuffView | null;
  /** «▶ ×2» gives something: not so for a buff idle under the day's ceiling that its doubled length cannot outlast. */
  readonly worthDouble: boolean;
}

export interface NewsView {
  /** What `answerNews` and `newsRef` name it by. */
  readonly n: number;
  readonly id: NewsId;
  readonly answers: readonly [NewsAnswerView, NewsAnswerView];
}

/** The news waiting for an answer, as the next action would see it; null while none does. */
export function newsView(state: GameState): NewsView | null {
  const s = rollPeriods(state, state.time.lastSeen, state.time.lastSeen);
  if (!newsWaiting(s)) return null;
  const { id, answers } = newsItem(s);
  const view = (pick: NewsPick): NewsAnswerView => {
    const reward: NewsReward = NEWS_REWARDS[answers[pick]];
    const r = answerNews(s, s.news.n, pick);
    const e = typeof r === 'string' ? undefined : r.events.find((x) => x.type === 'NewsAnswered');
    const buff = reward.kind === 'buff' && typeof r !== 'string' ? visitorBuffView(r.state) : null;
    const doubled = s.time.lastSeen + VISITOR_BUFFS.durationSec * ADS.placements.news.reward.mult * MS_PER_SEC;
    return {
      reward,
      granted: e?.granted ?? null,
      buffSec: buff ? VISITOR_BUFFS.durationSec : null,
      buff,
      worthDouble: buff?.idle !== true || doubled > ceilingEnd(s, buff.id),
    };
  };
  return { n: s.news.n, id, answers: [view(0), view(1)] };
}

export interface AchievementView {
  readonly id: AchievementId;
  readonly counter: AchievementCounter;
  readonly n: number;
  /** The counter, capped at `n` (a bar never overflows). */
  readonly progress: number;
  readonly pysanky: number;
  readonly done: boolean;
  readonly claimed: boolean;
}

/** Every achievement in content order (none hidden, Q8). */
export function achievementViews(s: GameState): readonly AchievementView[] {
  return ACHIEVEMENTS.list.map(({ id, counter, n, pysanky }) => {
    const count = achievementCount(s, counter);
    return {
      id,
      counter,
      n,
      progress: Math.min(count, n),
      pysanky,
      done: count >= n,
      claimed: s.achievements.includes(id),
    };
  });
}

/** An achievement reached and not claimed (the «Досягнення» entry's dot). */
export const achievementsClaimable = (s: GameState): boolean =>
  ACHIEVEMENTS.list.some((a) => !s.achievements.includes(a.id) && achievementCount(s, a.counter) >= a.n);
