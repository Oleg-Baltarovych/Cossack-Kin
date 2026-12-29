// «Вісті дня» (plan M6-15; SPEC §2.6, §4.3): the window «Ще › Вісті дня» opens — the news on parchment and its two
// answers, each with what it gives (core `newsView`: the answer itself run on the state, so the preview is the grant).
//   answer   irreversible, so nothing takes the focus of its own accord: the window itself does.
//   «▶ ×2»   under each answer: a watched ad gives that very answer with its reward doubled, once a day (the `news`
//            placement, `newsRef`). Its line says so. With «Без реклами» no ad stands between the two, so the answer
//            itself is the doubled one. A bonus idle under the day's ceiling even when doubled has no «▶». An ad closed early or not shown leaves the news waiting, and the window says it.
//            While an ad is on, nothing here answers or closes.
//   after    what was received, from the event (a late `rewarded` too); its coins fly on close.
// Nothing presses: the news waits as long as it takes, no timer. None waiting: when the next one comes.
// A lazy chunk of the menu, with the news texts (areas/news.ts).
import '../../i18n/areas/news.ts';
import '../../i18n/areas/ads.ts';
import '../../i18n/areas/guests.ts';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HOLIDAYS, type HolidayId } from '../../content/holidays.ts';
import { NEWS_DRAW } from '../../content/meta-time.ts';
import type { GameEvent, NewsPick } from '../../core/events.ts';
import { visitorBuffView, type VisitorBuffView } from '../../core/guest-selectors.ts';
import { newsView, type NewsAnswerView, type NewsView } from '../../core/meta-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { applyMeta, newsRef } from '../../core/systems/meta-actions.ts';
import { holidayAt } from '../../core/systems/meta-time.ts';
import type { Granted } from '../../core/systems/reward.ts';
import { formatShortDuration } from '../../i18n/index.ts';
import { useAdPreview, usePlace, type Place } from '../adPlace.ts';
import { useBackClose } from '../backStack.ts';
import { termOf } from '../glossary.ts';
import { trapTab } from '../hooks/useDialogFocus.ts';
import { sameView, useDispatchWith, useGame, useGameEvent } from '../hooks/useGame.ts';
import { useText, type Text } from '../hooks/useText.ts';
import { usePageWindow } from '../pageWindow.ts';
import { grantedText } from '../rewards.ts';
import { AdButton, AdNote, AdScope } from './AdButton.tsx';
import { useCoinLaunch } from './CoinFlight.tsx';
import { FrameArt } from './FrameArt.tsx';
import styles from './NewsWindow.module.css';
import { SectionHeading } from './Rushnyk.tsx';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';

const MS_PER_SEC = 1000;
const PICKS = [0, 1] as const satisfies readonly NewsPick[];
const LETTER = ['a', 'b'] as const;

const sameAnswer = (a: NewsAnswerView, b: NewsAnswerView): boolean =>
  a.reward === b.reward &&
  a.worthDouble === b.worthDouble &&
  (a.granted === null || b.granted === null ? a.granted === b.granted : sameView(a.granted, b.granted)) &&
  a.buff?.idle === b.buff?.idle;
const sameNews = (a: NewsView | null, b: NewsView | null): boolean =>
  a === null || b === null
    ? a === b
    : a.n === b.n && a.id === b.id && PICKS.every((p) => sameAnswer(a.answers[p], b.answers[p]));

/** «Дохід +10 % на 30 хв». */
const buffText = (text: Text, buff: Pick<VisitorBuffView, 'id' | 'percent'>, sec: number): string =>
  text.t(`ui.news.buff.${buff.id}`, { value: text.num(buff.percent), time: formatShortDuration(text.lang, sec) });

/** What an answer gives, in words; the same words before it and after. */
const rewardWords = (text: Text, granted: Granted | null, buff: VisitorBuffView | null, sec: number | null): string =>
  granted !== null ? grantedText(text, granted) : buff !== null ? buffText(text, buff, sec ?? 0) : '';

/** An answered news: which, what it gave. */
interface Answered {
  readonly id: NewsView['id'];
  readonly pick: NewsPick;
  readonly granted: Granted | null;
  readonly buff: VisitorBuffView | null;
  readonly sec: number;
}

const answeredOf = (e: Extract<GameEvent, { type: 'NewsAnswered' }>, s: GameState): Answered => ({
  id: e.id,
  pick: e.pick,
  granted: e.granted,
  buff: e.until === null ? null : visitorBuffView(s),
  sec: e.until === null ? 0 : Math.round((e.until - s.time.lastSeen) / MS_PER_SEC),
});

/** The first news of the game has not come yet (else: today's is answered). */
const beforeFirst = (s: GameState): boolean => s.news.n === 0;
/** Koliada and its like (pysanky × in play): the banner goes, this line stays where the pysanky are. */
const pysankyHoliday = (s: GameState): HolidayId | null => {
  const id = holidayAt(s.time.lastSeen, s.settings.tzOffsetMin);
  return id !== null && HOLIDAYS[id].effect.kind === 'pysankyMult' ? id : null;
};
const buffRuns = (s: GameState): boolean => visitorBuffView(s) !== null;

const pysankyMult = (id: HolidayId): number => {
  const e = HOLIDAYS[id].effect;
  return e.kind === 'pysankyMult' ? e.mult : 1;
};

export interface NewsWindowProps {
  readonly onClose: () => void;
}

export function NewsWindow({ onClose }: NewsWindowProps) {
  const text = useText();
  const { t } = text;
  const titleId = useId();
  const bodyId = useId();
  const box = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { host, blocked, shown } = usePageWindow(true);
  const news = useGame(newsView, sameNews);
  const first = useGame(beforeFirst);
  const send = useDispatchWith();
  const launch = useCoinLaunch();
  const [done, setDone] = useState<Answered | null>(null);
  useGameEvent((e, s) => {
    if (e.type === 'NewsAnswered') setDone(answeredOf(e, s));
    // Another game (an import, a reset): the last one's answer is not its.
    if (e.type === 'StateReplaced') setDone(null);
  });
  // Both of the news' placements: one ad at a time, whichever it answers with.
  const n = news?.n ?? 0;
  // The words (and the focus) are of the last one that ran: the other's failure is over with its press.
  const [last, setLast] = useState<NewsPick | null>(null);
  const pressed = useRef<Element | null>(null);
  const own = (place: Place, pick: NewsPick): Place => ({
    ...place,
    failed: place.failed && last === pick,
    dismissed: place.dismissed && last === pick,
    run: (from, then) => {
      setLast(pick);
      pressed.current = from;
      place.run(from, then);
    },
  });
  const places = [own(usePlace('news', newsRef(n, 0)), 0), own(usePlace('news', newsRef(n, 1)), 1)] as const;
  const busy = places[0].busy;
  const close = (): void => {
    if (done !== null) launch(closeButton.current, done.granted);
    onClose();
  };
  useBackClose(close, true, busy);
  // The window itself, not an answer: a stray Enter must not answer. Again when GameUi shows it again (the return
  // window came over it), and once answered — the button that did it is gone.
  const answered = done !== null;
  useEffect(() => {
    if (shown) (answered ? closeButton.current : box.current)?.focus({ preventScroll: true });
  }, [shown, answered]);
  // While an ad is on, every control here is off, and the browser drops the focus of one that goes off to the page: the
  // window holds it, and gives it back to the button pressed (gone with its ad: the window keeps it).
  useEffect(() => {
    if (!shown || answered) return undefined;
    if (busy) {
      box.current?.focus({ preventScroll: true });
      return undefined;
    }
    const from = pressed.current;
    pressed.current = null;
    if (from instanceof HTMLElement && from.isConnected && document.activeElement === box.current)
      from.focus({ preventScroll: true });
    return undefined;
  }, [shown, answered, busy]);
  useEffect(() => {
    if (blocked && !busy && !answered) onClose();
  }, [blocked, busy, answered, onClose]);

  const holiday = useGame(pysankyHoliday);
  const showing = done ?? news;
  const status = done
    ? t('ui.quest.claimed', { reward: rewardWords(text, done.granted, done.buff, done.sec) })
    : places.some((p) => p.dismissed)
      ? t('ui.news.dismissed')
      : places.some((p) => p.failed)
        ? t('ui.news.failed')
        : '';
  return createPortal(
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <section
        ref={box}
        tabIndex={-1}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        aria-busy={busy || undefined}
        data-news-window=""
        onKeyDown={(e) => {
          if (box.current) trapTab(e, box.current);
        }}
      >
        <WindowArt />
        <WindowTitle id={titleId}>{t('ui.more.news')}</WindowTitle>
        <div className={styles.card} data-news-card="">
          <div id={bodyId} className={styles.doc}>
            <FrameArt id="parchment" />
            {showing === null ? (
              <p>{first ? t('ui.news.first', { n: NEWS_DRAW.opensOnGameDay }) : t('ui.news.heard')}</p>
            ) : (
              <>
                <SectionHeading className={styles.headline}>{t(`news.${showing.id}.title`)}</SectionHeading>
                {done ? (
                  <Result done={done} />
                ) : (
                  <>
                    <p data-news-text="">{t(`news.${showing.id}.text`)}</p>
                    <Glossary id={showing.id} />
                  </>
                )}
              </>
            )}
            {holiday !== null && (
              <p className={styles.quiet}>
                {t('ui.news.holiday', {
                  name: t(`holiday.${holiday}.name`),
                  gives: t('ui.holiday.pysankyMult', { mult: text.num(pysankyMult(holiday)) }),
                })}
              </p>
            )}
          </div>
          {news !== null && done === null && (
            <Answers
              news={news}
              places={places}
              busy={busy}
              onAnswer={(pick) => {
                send((s, at) => applyMeta(s, { type: 'answerNews', n: news.n, pick }, at));
              }}
            />
          )}
          {/* Always here: a region that comes with its words is not read out. */}
          <p className={done ? styles.said : styles.status} role="status">
            {status}
          </p>
        </div>
        <button ref={closeButton} type="button" className={styles.dismiss} disabled={busy} onClick={close}>
          {t('ui.sources.close')}
        </button>
      </section>
    </div>,
    host,
  );
}

function Result({ done }: { readonly done: Answered }) {
  const text = useText();
  return (
    <>
      <p>{text.t(`news.${done.id}.${LETTER[done.pick]}`)}</p>
      <dl className={styles.gains} data-news-got="">
        <div className={styles.gain}>
          <dt>{text.t('ui.news.got')}</dt>
          <dd>{rewardWords(text, done.granted, done.buff, done.sec)}</dd>
        </div>
      </dl>
      {done.buff?.idle === true && <p>{text.t('ui.guests.idle')}</p>}
      <p className={styles.quiet}>{text.t('ui.news.next')}</p>
    </>
  );
}

function Answers({
  news,
  places,
  busy,
  onAnswer,
}: {
  readonly news: NewsView;
  readonly places: readonly [Place, Place];
  readonly busy: boolean;
  readonly onAnswer: (pick: NewsPick) => void;
}) {
  const { t } = useText();
  const running = useGame(buffRuns);
  // «Без реклами»: said while a doubled answer stands here.
  const instant = PICKS.some((p) => places[p].noAds && places[p].state.kind === 'ready' && news.answers[p].worthDouble);
  const buff = news.answers.some((a) => a.buff !== null);
  return (
    <AdScope>
      {PICKS.map((pick) => (
        <Answer key={pick} news={news} pick={pick} place={places[pick]} busy={busy} onAnswer={onAnswer} />
      ))}
      <AdNote words={t('ui.news.ad')} className={styles.note} />
      {instant && (
        <p className={styles.note} data-ad-disclosure="">
          {t('ui.news.noAds')}
        </p>
      )}
      {buff && running && <p className={styles.note}>{t('ui.news.replaces')}</p>}
    </AdScope>
  );
}

/** What the watched ad would give for this answer (preview = grant: core's offer). */
const doubledWords =
  (text: Text) =>
  (events: readonly GameEvent[], s: GameState): string | null => {
    for (const e of events)
      if (e.type === 'NewsAnswered') {
        if (e.granted !== null) return grantedText(text, e.granted);
        // The buff's strength does not double, its length does: the seconds, read by the button with its percent.
        return e.until === null ? null : String(Math.round((e.until - s.time.lastSeen) / MS_PER_SEC));
      }
    return null;
  };

function Answer({
  news,
  pick,
  place,
  busy,
  onAnswer,
}: {
  readonly news: NewsView;
  readonly pick: NewsPick;
  readonly place: Place;
  readonly busy: boolean;
  readonly onAnswer: (pick: NewsPick) => void;
}) {
  const text = useText();
  const { t } = text;
  const { granted, buff, buffSec, worthDouble } = news.answers[pick];
  const read = useCallback((events: readonly GameEvent[], s: GameState) => doubledWords(text)(events, s), [text]);
  const offered = useAdPreview('news', newsRef(news.n, pick), read);
  const answer = t(`news.${news.id}.${LETTER[pick]}`);
  // Capped: the button has no offer to read, only its «×2».
  const reward = offered === null ? null : buff === null ? offered : buffText(text, buff, Number(offered));
  const double = reward === null ? null : t('ui.news.double', { reward });
  // «Без реклами»: no ad to choose, so the answer is the doubled one.
  const instant = place.noAds && worthDouble && place.state.kind === 'ready' && double !== null;
  return (
    <div
      className={styles.answer}
      data-paired={(!instant && worthDouble && place.state.kind !== 'hidden') || undefined}
      role="group"
      aria-label={answer}
      data-news-answer={LETTER[pick]}
    >
      <button
        type="button"
        className={styles.pick}
        disabled={busy}
        onClick={(e) => {
          if (instant) place.run(e.currentTarget);
          else onAnswer(pick);
        }}
      >
        <span>{answer}</span>{' '}
        <span className={styles.gives} data-gives="">
          {instant ? double : rewardWords(text, granted, buff, buffSec)}
        </span>
      </button>
      {buff?.idle === true && <p className={styles.note}>{t('ui.guests.idle')}</p>}
      {!instant && worthDouble && (
        <AdButton
          place={place}
          words={double ?? t('ui.ads.double')}
          {...(reward === null ? {} : { gain: { text: reward, className: styles.gives } })}
          what={t('ui.news.what', { answer })}
          className={styles.double}
          noteClass={styles.note}
        />
      )}
    </div>
  );
}

/**
 * The word of old village life an English reader may not know (toloka, uzvar): a press opens what it means. A native
 * disclosure — a tap, Enter and a screen reader work of themselves. Ukrainian knows its own words.
 */
function Glossary({ id }: { readonly id: NewsView['id'] }) {
  const { lang, t } = useText();
  const term = lang === 'uk' ? undefined : termOf(id);
  if (term === undefined) return null;
  return (
    <details className={styles.glossary} data-glossary={term}>
      <summary>{t('ui.news.glossary', { term: t(`ui.news.term.${term}.word`) })}</summary>
      <p>{t(`ui.news.term.${term}.text`)}</p>
    </details>
  );
}
