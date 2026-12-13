// A rewarded placement's button (plan M8-08; SPEC §4.3; ADR 014): «▶ ×2» on the host's wood control while an ad can
// show; with «Без реклами» its instant words («Забрати ×2») and no «▶», gold where the host says so; capped or cooling
// it stays, off (flat disabled), with the reason beside it in words — never by colour alone; the countdown runs on the
// store's clock. Hidden (nothing rendered) when the placement offers nothing. After a failed show the line says «Реклама
// недоступна, спробуй пізніше» (and an always-mounted status region says it); a dismissed one says nothing. Lazy: only lazy chunks import it.
//
// `AdPlaces` — the two placements whose hosts are start code (SPEC §4.3, §3.8): the return window's «▶ ×2» and the
// fair building's row («Ярмарковий день»). This module is their lazy chunk (`AD_PLACES`, ui/adsHost.ts — one file with
// the button: one name in the start's dependency map); each renders nothing without ads or «Без реклами».
//   return  «▶ ×2» beside «Забрати» (a wood control; the claim stays gold); with «Без реклами» one gold «Забрати ×2»
//           in its place (`onInstant` hides the plain one; Esc / «Назад» stays «Забрати» ×1).
//   fair    the time the fair still runs (from `boosts.fairUntil`, never only from `FairEnded`) and «▶ +30 хвилин».
import '../../i18n/areas/ads.ts';
import { useCallback, useEffect, useId, type ReactNode } from 'react';
import { ADS } from '../../content/monetization.ts';
import type { GameEvent } from '../../core/events.ts';
import type { GameState } from '../../core/state.ts';
import { countdownShown, formatCountdown } from '../../i18n/index.ts';
import { usePlace, type Place } from '../adPlace.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import a11y from '../a11y.module.css';
import raids from './Raids.module.css';
import ret from './ReturnModal.module.css';
import rows from './Rows.module.css';

const MS_PER_SEC = 1000;

export interface AdButtonProps {
  readonly place: Place;
  /** The visible words after «▶» («×2», «Швидше»). */
  readonly words: string;
  /** What the reward is, for readers: «Переглянути рекламу: {what}». */
  readonly what: string;
  /** «Без реклами»: the visible words instead (default `words`), and its accessible name. */
  readonly instant?: string;
  readonly className: string | undefined;
  /** «Без реклами»: the host's class for the instant claim (gold where it is the view's one claim). */
  readonly instantClass?: string | undefined;
  /** The host's class for the reason line. */
  readonly noteClass?: string | undefined;
  /** The grant's events and the button pressed (coins a page launches from it). */
  readonly onGranted?: (from: Element, events: readonly GameEvent[]) => void;
  /** Once used up, nothing (the host's own line says it is taken: the calendar's, the chest's, a reroll's). */
  readonly hideCapped?: boolean;
}

function Countdown({ until }: { readonly until: number }) {
  const text = useText();
  const left = useGame(
    useCallback((s: GameState) => Math.max(0, Math.ceil((until - s.time.lastSeen) / MS_PER_SEC)), [until]),
  );
  return <>{text.t('ui.ads.cooldown', { time: formatCountdown(text.lang, left) })}</>;
}

export function AdButton({
  place,
  words,
  what,
  instant,
  className,
  instantClass,
  noteClass,
  onGranted,
  hideCapped = false,
}: AdButtonProps) {
  const text = useText();
  const noteId = useId();
  const { state, noAds, busy } = place;
  // A failed show is the cause only while the offer itself is ready (or no ad is loaded now): a limit or a cooldown
  // keeps its own words.
  const failed = place.failed && (state.kind === 'ready' || state.kind === 'hidden');
  const said = <Said failed={failed} />;
  if (state.kind === 'hidden' || (hideCapped && state.kind === 'capped'))
    return (
      <>
        {failed && <Note id={noteId} className={noteClass} failed />}
        {said}
      </>
    );
  const off = state.kind !== 'ready' || busy;
  const visible = noAds ? (instant ?? words) : text.t('ui.ads.play', { what: words });
  const label = noAds ? visible : text.t('ui.ads.watchLabel', { what });
  const reason =
    state.kind === 'capped' ? (
      text.t('ui.ads.capped')
    ) : state.kind === 'cooldown' ? (
      <Countdown until={state.until} />
    ) : null;
  return (
    <>
      <button
        type="button"
        className={noAds && instantClass !== undefined ? instantClass : className}
        disabled={off}
        aria-label={label}
        aria-busy={busy || undefined}
        aria-describedby={reason !== null || failed ? noteId : undefined}
        data-ad={place.placement}
        onClick={(e) => {
          const from = e.currentTarget;
          place.run(from, (events) => onGranted?.(from, events));
        }}
      >
        {visible}
      </button>
      {(reason !== null || failed) && (
        <Note id={noteId} className={noteClass} failed={failed}>
          {reason}
        </Note>
      )}
      {said}
    </>
  );
}

function Note({
  id,
  className,
  failed,
  children,
}: {
  readonly id: string;
  readonly className: string | undefined;
  readonly failed: boolean;
  readonly children?: ReactNode;
}) {
  const text = useText();
  return (
    <span id={id} className={className} data-ad-note="">
      {failed ? text.t('ui.ads.unavailable') : children}
    </span>
  );
}

/** The failure's live region: always mounted (a region inserted with its text is not announced), its text swapped. */
function Said({ failed }: { readonly failed: boolean }) {
  const text = useText();
  return (
    <span className={a11y.srOnly} role="status">
      {failed ? text.t('ui.ads.unavailable') : ''}
    </span>
  );
}

export type AdPlacesProps =
  { readonly place: 'return'; readonly onInstant: (on: boolean) => void } | { readonly place: 'fair' };

export function AdPlaces(props: AdPlacesProps) {
  return props.place === 'return' ? <ReturnDouble onInstant={props.onInstant} /> : <FairLine />;
}

function ReturnDouble({ onInstant }: { readonly onInstant: (on: boolean) => void }) {
  const text = useText();
  const place = usePlace('return');
  const instant = place.noAds && place.state.kind === 'ready';
  useEffect(() => {
    onInstant(instant);
  }, [instant, onInstant]);
  return (
    <AdButton
      place={place}
      words={text.t('ui.ads.double')}
      what={text.t('ui.ads.return.what')}
      instant={text.t('ui.ads.claimDouble')}
      className={ret.lead}
      instantClass={ret.claim}
      noteClass={ret.adNote}
    />
  );
}

/** The fair's countdown as shown (whole minutes, seconds in the last one): the line re-renders only when it changes. */
const selectFairLeft = (s: GameState): number =>
  countdownShown(Math.max(0, (s.boosts.fairUntil - s.time.lastSeen) / MS_PER_SEC));

function FairLine() {
  const text = useText();
  const place = usePlace('fair');
  const left = useGame(useCallback(selectFairLeft, []));
  const add = text.dur(ADS.placements.fair.reward.fairSec);
  if (left === 0 && place.state.kind === 'hidden' && !place.failed) return null;
  return (
    <div className={rows.fair} data-fair="">
      <span>
        {left > 0
          ? text.t('ui.ads.fair.on', { time: formatCountdown(text.lang, left) })
          : text.t('ui.ads.fair.off', { time: add })}
      </span>
      <AdButton
        place={place}
        words={text.t('ui.ads.fair.more', { time: add })}
        what={text.t('ui.ads.fair.what', { time: add })}
        className={[raids.button, raids.second].join(' ')}
        noteClass={rows.fairNote}
      />
    </div>
  );
}
