// The daily side of «Ще» (plan M8-08; SPEC §3.9, §3.10, §4.3, §4.5): the «Календар» page and the «Щоденні» /
// «Тижневі» sections of «Завдання». One lazy chunk: Panel loads the page from here, QuestsPage the sections.
//   Календар  seven cells (taken · today's in a gold rim · later, each with its word); today's «Забрати» (gold) and
//             «▶ ×2»; with «Без реклами» one gold «Забрати ×2». From the game's 2nd day (Q11) — before it, the cells
//             and a line that it opens tomorrow. («Дарунок» moved to «Крамниця» in M8-12, SPEC §4.3.)
//   Щоденні  three lines: title, progress, reward; done → «Забрати»; unfinished → «▶ Інше» (1 a day) and «Інше · 20»
//             (pysanky, ≤ 2 a day); then «За всі три». Тижневі: three lines ticked off one by one («Відмітити»), then
//             the chest «Відкрити» with «▶ ×2» (once a week).
// Everything shown comes from core views (`daily-selectors.ts`, lazy) and offers (`adOffer`); the UI dispatches the
// lazy group `applyDaily`. A claim is read out (role=status), its ducats and glory fly to the HUD (pysanky have no HUD
// counter, Q12: the page's head shows them).
import '../../i18n/areas/daily.ts';
import '../../i18n/areas/ads.ts';
import { useCallback, useId, useState, type ReactNode } from 'react';
import { CALENDAR } from '../../content/monetization.ts';
import { DAILY, WEEKLY } from '../../content/quests.ts';
import type { Reward } from '../../content/rewards.ts';
import type { DailyAction } from '../../core/actions.ts';
import { calendarView, dailyView, weeklyView, type CalendarView } from '../../core/daily-selectors.ts';
import type { GameEvent } from '../../core/events.ts';
import type { GameState } from '../../core/state.ts';
import { applyDaily } from '../../core/systems/daily-actions.ts';
import { poolDef } from '../../core/systems/daily.ts';
import type { Granted } from '../../core/systems/reward.ts';
import { useAdPreview, usePlace } from '../adPlace.ts';
import { sameView, useDispatchWith, useGame, useGameEvent, useGameEvents } from '../hooks/useGame.ts';
import { useText, type Text } from '../hooks/useText.ts';
import { grantedText, REWARD_ICON, rewardText } from '../rewards.ts';
import { AdButton, AdNote, AdScope } from './AdButton.tsx';
import { useCoinLaunch } from './CoinFlight.tsx';
import { Icon } from './Icon.tsx';
import { SectionHeading } from './Rushnyk.tsx';
import a11y from '../a11y.module.css';
import q from './QuestStrip.module.css';
import styles from './Daily.module.css';

const selectPysanky = (s: GameState): number => s.currencies.pysanky;

const DAILY_REWARD: readonly Reward[] = DAILY.reward;
const DAILY_BONUS: readonly Reward[] = DAILY.bonus;
const WEEKLY_CHEST: readonly Reward[] = WEEKLY.chest;
const NO_REWARDS: readonly Reward[] = [];

const sameCalendar = (a: CalendarView, b: CalendarView): boolean =>
  a.open === b.open && a.claimable === b.claimable && a.claimedToday === b.claimedToday && a.step === b.step;

/** «2 писанки · 3 хвилини слави». */
const rewardsText = (text: Text, rs: readonly Reward[]): string => rs.map((r) => rewardText(text, r)).join(', ');

/** What a claim credited, read out: «Отримано: +2 писанки, +36 слави». */
function grantedNews(text: Text, granted: readonly Granted[]): string {
  return text.t('ui.quest.claimed', { reward: granted.map((g) => grantedText(text, g)).join(', ') });
}

/**
 * The page's read-out of its claims (role=status, a new key per line so the same words are read again) and the coins
 * of what they credited, launched from the pressed button.
 */
function useDailyNews(): { readonly said: News | null; readonly coins: Coins } {
  const text = useText();
  const launch = useCoinLaunch();
  const [said, setSaid] = useState<News | null>(null);
  const say = (line: string): void => {
    setSaid((prev) => ({ id: (prev?.id ?? 0) + 1, text: line }));
  };
  useGameEvent((e) => {
    switch (e.type) {
      case 'CalendarClaimed':
      case 'CalendarDoubled':
        say(grantedNews(text, [{ currency: 'pysanky', amount: e.pysanky }]));
        return;
      case 'DailyClaimed':
      case 'DailyBonusClaimed':
      case 'WeeklyChestOpened':
      case 'WeeklyChestDoubled':
        say(grantedNews(text, e.granted));
        return;
      case 'WeeklyClaimed':
        say(text.t('ui.weekly.ticked'));
        return;
      case 'DailyRerolled': {
        const def = poolDef(DAILY.pool, e.to);
        say(text.t('ui.daily.rerolled', { title: text.t(def.titleKey, { count: def.goal.n }) }));
        return;
      }
      default:
    }
  });
  const coins = useCallback(
    (from: Element | null, events: readonly GameEvent[]) => {
      for (const e of events) for (const g of grantedOf(e)) launch(from, g);
    },
    [launch],
  );
  return { said, coins };
}

/**
 * The pysanky the calendar just credited (they fly no coins): one «+N» per batch — a ×2 before the claim is both
 * events (`CalendarClaimed` today's step, `CalendarDoubled` the same once more), so the «+N» is their sum.
 */
function usePysankyGain(): { readonly id: number; readonly n: number } | null {
  const [gain, setGain] = useState<{ readonly id: number; readonly n: number } | null>(null);
  useGameEvents((events) => {
    let n = 0;
    for (const e of events) if (e.type === 'CalendarDoubled' || e.type === 'CalendarClaimed') n += e.pysanky;
    if (n > 0) setGain((prev) => ({ id: (prev?.id ?? 0) + 1, n }));
  });
  return gain;
}

/** What an event of this page credited (its coins fly; pysanky fly none — `usePysankyGain` shows them). */
function grantedOf(e: GameEvent): readonly Granted[] {
  switch (e.type) {
    case 'CalendarDoubled':
      return [{ currency: 'pysanky', amount: e.pysanky }];
    case 'DailyClaimed':
    case 'DailyBonusClaimed':
    case 'WeeklyChestOpened':
    case 'WeeklyChestDoubled':
      return e.granted;
    default:
      return [];
  }
}

interface News {
  readonly id: number;
  readonly text: string;
}

type Coins = (from: Element | null, events: readonly GameEvent[]) => void;

function Said({ said }: { readonly said: News | null }) {
  return (
    <p className={styles.said} role="status">
      {said && <span key={said.id}>{said.text}</span>}
    </p>
  );
}

function useDaily(): (action: DailyAction) => readonly GameEvent[] {
  const send = useDispatchWith();
  return useCallback((action: DailyAction) => send((s, at) => applyDaily(s, action, at)), [send]);
}

/** What the calendar ×2 adds to today's step (`CalendarDoubled`: preview = grant). */
function doubledPysanky(events: readonly GameEvent[]): number | null {
  for (const e of events) if (e.type === 'CalendarDoubled') return e.pysanky;
  return null;
}

/** «Ще › Календар». */
export function CalendarPage() {
  return (
    <AdScope>
      <Calendar />
    </AdScope>
  );
}

function Calendar() {
  const text = useText();
  const v = useGame(calendarView, sameCalendar);
  const pysanky = useGame(selectPysanky);
  const daily = useDaily();
  const double = usePlace('calendarDouble');
  const doubled = useAdPreview('calendarDouble', undefined, doubledPysanky);
  const { said } = useDailyNews();
  const gain = usePysankyGain();
  const todayAmount = CALENDAR.pysanky[v.step] ?? 0;
  const today = text.t('reward.pysanky', { count: todayAmount });
  // «Без реклами» with its ×2 at hand: that one gold button is the claim.
  const instantDouble = double.noAds && double.state.kind === 'ready';
  return (
    <section className={styles.page} aria-label={text.t('ui.more.calendar')} tabIndex={-1} data-page="calendar">
      <p className={[styles.have, styles.pad].join(' ')} data-pysanky="">
        {/* A gain remounts the counter (its hop) and the «+N» beside it; «менше руху»: no hop, the «+N» only fades. */}
        <span key={gain?.id ?? 0} className={styles.count} data-hop={gain ? '' : undefined}>
          <Icon id="pysanka" />
          {text.t('ui.calendar.have', { count: text.num(pysanky) })}
        </span>
        {gain && (
          <span key={gain.id} className={styles.gain} aria-hidden="true" data-gain="">
            {text.t('ui.calendar.gain', { n: text.num(gain.n) })}
          </span>
        )}
      </p>
      <ol className={styles.cells} aria-label={text.t('ui.calendar.days')}>
        {v.cells.map((c, k) => {
          const word =
            c.state === 'claimed'
              ? text.t('ui.calendar.claimed')
              : c.state === 'next' && v.open
                ? text.t(v.claimedToday ? 'ui.calendar.tomorrow' : 'ui.calendar.today')
                : '';
          const day = text.t('ui.calendar.day', { n: k + 1 });
          return (
            <li key={k} className={styles.cell} data-cell={c.state === 'next' && !v.open ? 'later' : c.state}>
              {/* A list item is no labelled element: its words for readers are a hidden span (M8-19). */}
              <span className={a11y.srOnly}>
                {text.t('ui.calendar.cellLabel', {
                  n: k + 1,
                  reward: text.t('reward.pysanky', { count: c.pysanky }),
                  state: word,
                })}
              </span>
              <span className={styles.word} aria-hidden="true">
                {day}
              </span>
              <span className={styles.amount} aria-hidden="true">
                <Icon id={k === v.cells.length - 1 ? 'chest' : 'pysanka'} />
                {text.num(c.pysanky)}
              </span>
              {word !== '' && (
                <span className={styles.word} aria-hidden="true">
                  {word}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {!v.open ? (
        <p className={[styles.quiet, styles.pad].join(' ')}>{text.t('ui.calendar.closed')}</p>
      ) : (
        <>
          {v.claimedToday && (
            <p className={[styles.quiet, styles.pad].join(' ')}>{text.t('ui.calendar.done', { reward: today })}</p>
          )}
          <div className={styles.actions}>
            {v.claimable && !instantDouble && (
              <button
                type="button"
                className={styles.claim}
                data-claim=""
                aria-label={text.t('ui.calendar.claimLabel', { reward: today })}
                onClick={() => {
                  daily({ type: 'claimCalendar' });
                }}
              >
                {text.t('ui.quest.claim')}
              </button>
            )}
            <AdButton
              place={double}
              words={text.t('ui.ads.double')}
              what={text.t('ui.ads.calendar.what')}
              instant={text.t('ui.ads.claimDouble')}
              className={styles.second}
              instantClass={styles.claim}
              noteClass={styles.note}
              hideCapped
            />
          </div>
          {double.state.kind === 'ready' && doubled !== null && (
            <p className={[styles.quiet, styles.pad].join(' ')} data-ad-preview="">
              {text.t('ui.ads.calendar.preview', {
                from: text.num(todayAmount),
                to: text.t('reward.pysanky', { count: todayAmount + doubled }),
              })}
            </p>
          )}
          <AdNote className={[styles.quiet, styles.pad].join(' ')} />
        </>
      )}
      <p className={[styles.quiet, styles.pad].join(' ')}>{text.t('ui.calendar.note')}</p>
      <Said said={said} />
    </section>
  );
}

/** «Щоденні» and «Тижневі» on the «Завдання» page (the first heading carries the page's рушник stamp). */
export function DailyWeekly() {
  const text = useText();
  const dailyId = useId();
  const weeklyId = useId();
  const quests = useGame(selectDailyCount);
  const news = useDailyNews();
  return (
    <AdScope>
      <section className={styles.section} aria-labelledby={dailyId} data-daily="">
        <SectionHeading id={dailyId} className={styles.heading} first>
          {text.t('ui.daily.heading')}
        </SectionHeading>
        {/* The page's one «▶» line (the rerolls' and the chest's), while any of them shows. */}
        <AdNote className={[styles.quiet, styles.pad].join(' ')} />
        <ul className={q.list}>
          {Array.from({ length: quests }, (_, i) => (
            <DailyLine key={i} i={i} coins={news.coins} />
          ))}
          <BonusLine coins={news.coins} />
        </ul>
      </section>
      <section className={styles.section} aria-labelledby={weeklyId} data-weekly="">
        <SectionHeading id={weeklyId} className={styles.heading}>
          {text.t('ui.weekly.heading')}
        </SectionHeading>
        <p className={[styles.quiet, styles.pad].join(' ')}>{text.t('ui.weekly.desc')}</p>
        <ul className={q.list}>
          {[0, 1, 2].map((i) => (
            <WeeklyLine key={i} i={i} />
          ))}
          <ChestLine coins={news.coins} />
        </ul>
      </section>
      <Said said={news.said} />
    </AdScope>
  );
}

const selectDailyCount = (s: GameState): number => s.quests.daily.ids.length;

function Rewards({ rewards }: { readonly rewards: readonly Reward[] }) {
  const text = useText();
  return (
    <>
      {rewards.map((r) => (
        <span key={r.kind} className={q.reward}>
          <Icon id={REWARD_ICON[r.kind]} />
          {rewardText(text, r)}
        </span>
      ))}
    </>
  );
}

interface LineView {
  readonly titleKey: string;
  readonly progress: number;
  readonly target: number;
  readonly done: boolean;
  readonly claimed: boolean;
}

function Line({
  v,
  icon,
  rewards,
  children,
  data,
}: {
  readonly v: LineView;
  readonly icon: 'quest' | 'milestone' | 'chest';
  readonly rewards: readonly Reward[];
  readonly children: ReactNode;
  readonly data: string;
}) {
  const text = useText();
  const title = text.t(v.titleKey, { count: v.target });
  return (
    <li className={q.line} data-set={data} data-done={v.claimed ? '' : undefined}>
      <div className={q.text}>
        <span className={q.title}>
          <span className={q.socket}>
            <Icon id={icon} />
          </span>
          <span className={q.titleText}>{title}</span>
        </span>
        <span className={q.meta}>
          <span className={q.token}>{text.t('ui.quest.progress', { progress: v.progress, target: v.target })}</span>
          <Rewards rewards={rewards} />
        </span>
      </div>
      <span className={styles.lineActions}>{children}</span>
    </li>
  );
}

function DailyLine({ i, coins }: { readonly i: number; readonly coins: Coins }) {
  const text = useText();
  const select = useCallback((s: GameState) => dailyView(s).quests[i] ?? null, [i]);
  const v = useGame(select, (a, b) => (a === null || b === null ? a === b : sameView(a, b)));
  const rerolls = useGame(selectRerolls, sameView);
  const reroll = usePlace('dailyReroll', i);
  const daily = useDaily();
  const shortId = useId();
  if (v === null) return null;
  const title = text.t(v.titleKey, { count: v.target });
  const reward = rewardsText(text, DAILY_REWARD);
  const short = rerolls.pysanky < rerolls.price;
  return (
    <Line v={v} icon="quest" rewards={DAILY_REWARD} data={`daily.${String(i)}`}>
      {v.claimed ? (
        <span className={styles.done}>{text.t('ui.daily.claimed')}</span>
      ) : v.done ? (
        <button
          type="button"
          className={styles.claim}
          data-claim=""
          aria-label={text.t('ui.daily.claimLabel', { title, reward })}
          onClick={(e) => {
            coins(e.currentTarget, daily({ type: 'claimDaily', i }));
          }}
        >
          {text.t('ui.quest.claim')}
        </button>
      ) : (
        <>
          <AdButton
            place={reroll}
            words={text.t('ui.ads.reroll')}
            what={text.t('ui.ads.reroll.what', { title })}
            className={styles.second}
            noteClass={styles.note}
            hideCapped
          />
          {rerolls.left > 0 && (
            <button
              type="button"
              className={[styles.second, styles.iconed].join(' ')}
              disabled={short}
              aria-label={text.t('ui.daily.rerollLabel', { title, count: rerolls.price })}
              aria-describedby={short ? shortId : undefined}
              data-reroll=""
              onClick={() => {
                daily({ type: 'rerollDaily', i, pay: 'pysanky' });
              }}
            >
              <Icon id="pysanka" />
              {text.t('ui.daily.reroll', { price: rerolls.price })}
            </button>
          )}
          {rerolls.left > 0 && short && (
            <span id={shortId} className={styles.note}>
              {text.t('ui.daily.rerollShort')}
            </span>
          )}
        </>
      )}
    </Line>
  );
}

function selectRerolls(s: GameState): { readonly left: number; readonly price: number; readonly pysanky: number } {
  const r = dailyView(s).rerolls;
  return { left: r.pysankyLeft, price: r.price, pysanky: s.currencies.pysanky };
}

function selectBonus(s: GameState): LineView & { readonly claimable: boolean } {
  const d = dailyView(s);
  const claimed = d.quests.filter((x) => x.claimed).length;
  return {
    titleKey: 'ui.daily.bonus',
    progress: claimed,
    target: d.quests.length,
    done: d.bonus.claimable,
    claimed: d.bonus.claimed,
    claimable: d.bonus.claimable,
  };
}

function BonusLine({ coins }: { readonly coins: Coins }) {
  const text = useText();
  const v = useGame(selectBonus, sameView);
  const daily = useDaily();
  return (
    <Line v={v} icon="milestone" rewards={DAILY_BONUS} data="daily.bonus">
      {v.claimed ? (
        <span className={styles.done}>{text.t('ui.daily.claimed')}</span>
      ) : (
        v.claimable && (
          <button
            type="button"
            className={styles.claim}
            data-claim=""
            aria-label={text.t('ui.daily.bonusLabel', { reward: rewardsText(text, DAILY_BONUS) })}
            onClick={(e) => {
              coins(e.currentTarget, daily({ type: 'claimDailyBonus' }));
            }}
          >
            {text.t('ui.quest.claim')}
          </button>
        )
      )}
    </Line>
  );
}

function WeeklyLine({ i }: { readonly i: number }) {
  const text = useText();
  const select = useCallback((s: GameState) => weeklyView(s).quests[i] ?? null, [i]);
  const v = useGame(select, (a, b) => (a === null || b === null ? a === b : sameView(a, b)));
  const daily = useDaily();
  if (v === null) return null;
  const title = text.t(v.titleKey, { count: v.target });
  return (
    <Line v={v} icon="quest" rewards={NO_REWARDS} data={`weekly.${String(i)}`}>
      {v.claimed ? (
        <span className={styles.done}>{text.t('ui.weekly.ticked')}</span>
      ) : (
        v.done && (
          // A tick grants nothing (the chest does): a raised control, never gold (ADR 014).
          <button
            type="button"
            className={styles.second}
            data-claim=""
            aria-label={text.t('ui.weekly.tickLabel', { title })}
            onClick={() => {
              daily({ type: 'claimWeekly', i });
            }}
          >
            {text.t('ui.weekly.tick')}
          </button>
        )
      )}
    </Line>
  );
}

function selectChest(s: GameState): LineView & { readonly claimable: boolean } {
  const w = weeklyView(s);
  return {
    titleKey: 'ui.weekly.chest',
    progress: w.quests.filter((x) => x.claimed).length,
    target: w.quests.length,
    done: w.chest.claimable,
    claimed: w.chest.claimed,
    claimable: w.chest.claimable,
  };
}

function ChestLine({ coins }: { readonly coins: Coins }) {
  const text = useText();
  const v = useGame(selectChest, sameView);
  const daily = useDaily();
  const double = usePlace('weeklyDouble');
  const instantDouble = double.noAds && double.state.kind === 'ready';
  const reward = rewardsText(text, WEEKLY_CHEST);
  return (
    <Line v={{ ...v, titleKey: 'ui.weekly.chest' }} icon="chest" rewards={WEEKLY_CHEST} data="weekly.chest">
      {v.claimed && <span className={styles.done}>{text.t('ui.weekly.opened')}</span>}
      {v.claimable && !instantDouble && (
        <button
          type="button"
          className={styles.claim}
          data-claim=""
          aria-label={text.t('ui.weekly.openLabel', { reward })}
          onClick={(e) => {
            coins(e.currentTarget, daily({ type: 'claimWeeklyChest' }));
          }}
        >
          {text.t('ui.weekly.open')}
        </button>
      )}
      <AdButton
        place={double}
        words={text.t('ui.ads.double')}
        what={text.t('ui.ads.weekly.what')}
        instant={text.t('ui.weekly.openDouble')}
        className={styles.second}
        instantClass={styles.claim}
        noteClass={styles.note}
        onGranted={coins}
        hideCapped
      />
    </Line>
  );
}
