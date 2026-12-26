// The bot's meta policies (plan M6-11, SPEC §12.3): the stork, the visitors, the news and the achievements. Pure: a
// state in, the bot's choice out, read through the core's own timetables and views; the actions grant it.
//   stork        every flight in the air while a session is open;
//   visitor      every visit render can show, tapped once (its buff);
//   news         the answer worth more of a day (`newsPick`): each currency over what a day brings (`dayValue`); a
//                buff as its extra income or glory over its half hour; a pysanka over anything — `dayValue` cannot
//                price the premium currency, and taking it is the worst case for the pysanky gate;
//   achievement  every one done and not claimed, as a session opens and closes.
import { VISITOR_LASTING } from '../../../src/content/meta-time.ts';
import { VISITOR_BUFFS, type AchievementId } from '../../../src/content/meta.ts';
import { achievementViews, type NewsAnswerView } from '../../../src/core/meta-selectors.ts';
import type { NewsPick } from '../../../src/core/events.ts';
import { farmIncomeRate, steadyModifiers } from '../../../src/core/modifiers.ts';
import type { GameState } from '../../../src/core/state.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';
import { storkAt } from '../../../src/core/systems/stork.ts';
import { visibleVisit } from '../../../src/core/systems/visitors.ts';

/** The slot of the stork to catch now (null: none in the air, or caught). */
export function flightToCatch(s: GameState): number | null {
  const f = storkAt(s.seed, s.time.lastSeen);
  return f !== null && f.slot > s.stork.slot ? f.slot : null;
}

/** The visit slot to tap now (null: nobody to see, or tapped). */
export function visitToTap(s: GameState): number | null {
  const v = visibleVisit(s.seed, s.time.lastSeen, s.settings.tzOffsetMin);
  return v !== null && v.slot > s.visitors.slot ? v.slot : null;
}

/** What one day of the bot's rhythm brings (`culture-policy.ts`). */
interface Day {
  readonly ducats: number;
  readonly glory: number;
}

const share = (amount: number, day: number): number => (day > 0 ? amount / day : 0);

/** `answer` as a share of what a day brings. */
function newsValue(s: GameState, answer: NewsAnswerView, day: Day): number {
  const { reward, granted } = answer;
  if (reward.kind === 'pysanky') return Infinity;
  if (reward.kind === 'buff') {
    const buff = VISITOR_LASTING[reward.visitor];
    const mods = steadyModifiers(s);
    const sec = VISITOR_BUFFS.durationSec;
    if (buff.kind === 'income') return share(farmIncomeRate(s, mods).toNumber() * (buff.mult - 1) * sec, day.ducats);
    if (buff.kind === 'glory') return share(gloryRate(s, mods).toNumber() * (buff.mult - 1) * sec, day.glory);
    return 0;
  }
  if (granted === null || granted.currency === 'pysanky') return 0;
  const amount = granted.amount.toNumber();
  return granted.currency === 'ducats' ? share(amount, day.ducats) : share(amount, day.glory);
}

/** The answer of the two the bot takes (the first on a tie). */
export function newsPick(s: GameState, answers: readonly [NewsAnswerView, NewsAnswerView], day: Day): NewsPick {
  return newsValue(s, answers[1], day) > newsValue(s, answers[0], day) ? 1 : 0;
}

/** The achievements done and not claimed, in content order. */
export const claimable = (s: GameState): readonly AchievementId[] =>
  achievementViews(s)
    .filter((a) => a.done && !a.claimed)
    .map((a) => a.id);
