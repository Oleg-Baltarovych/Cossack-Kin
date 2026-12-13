// The return window (SPEC §3.8; plan M1-18): how long the player was away, whether the offline limit cut it, what the
// farm earned, and «Забрати». The income waits in the core's `returnReport` until claimed; «▶ ×2» (M8-08) is a
// lazy slot beside it (`AdPlaces`, AdButton.tsx). A clock set back earns nothing and the window says why. Raids (M3-12, §0.1 П8) get one line, not a
// window of their own: how many squads are back with their regions — their chests wait on «Січ» — and, if some are
// still on the road, how many and when the first comes home (`raidSlotsView`; the report itself has no raids).
// UI-13 (ADR 014): a document window — the account on `parchment` in the oak frame; under it «Що далі»
// (`returnNextView`): «До Січі» while a squad waits with its chest (a wood lead: it claims and opens the sheet on «Січ»)
// and the offline limit as a plain fact.
import { memo, useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { RegionId } from '../../content/raids.ts';
import { raidSlotsView } from '../../core/raid-selectors.ts';
import { returnNextView, type ReturnNextView } from '../../core/return-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { formatReturnAt } from '../../i18n/index.ts';
import { AD_PLACES, usePlacesReady } from '../adsHost.ts';
import { useBackClose } from '../backStack.ts';
import { trapTab } from '../hooks/useDialogFocus.ts';
import { useAct, useGame } from '../hooks/useGame.ts';
import { useText, type Text } from '../hooks/useText.ts';
import { regionName } from '../raidText.ts';
import { useFlightOrigin } from './CoinFlight.tsx';
import { LazySlot } from './LazySlot.tsx';
import { SectionHeading } from './Rushnyk.tsx';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';
import styles from './ReturnModal.module.css';

const selectReport = (s: GameState): GameState['returnReport'] => s.returnReport;

/** The squads back (their regions, slot order), how many are still away and the first of them home (ms), at `now`. */
interface RaidsNews {
  readonly back: readonly RegionId[];
  readonly away: number;
  readonly firstAt: number | null;
  readonly now: number;
  readonly tz: number;
}

function selectRaids(s: GameState): RaidsNews {
  const slots = raidSlotsView(s, s.time.lastSeen);
  const away = slots.flatMap((x) => (x.kind === 'running' ? [x.returnAt] : []));
  return {
    back: slots.flatMap((x) => (x.kind === 'returned' ? [x.region] : [])),
    away: away.length,
    firstAt: away.length > 0 ? Math.min(...away) : null,
    now: s.time.lastSeen,
    tz: s.settings.tzOffsetMin,
  };
}

/** Equal while the window would say the same (the clock moves `now`, not the words, until a squad comes home). */
const sameRaids = (a: RaidsNews, b: RaidsNews): boolean =>
  a.away === b.away && a.firstAt === b.firstAt && a.tz === b.tz && a.back.join() === b.back.join();

function RaidsLine({ text, backId }: { text: Text; backId: string }) {
  const r = useGame(selectRaids, sameRaids);
  if (r.back.length === 0 && r.away === 0) return null;
  return (
    <>
      {r.back.length > 0 && (
        <p id={backId} data-return="raids">
          {text.t('return.raidsBack', {
            count: r.back.length,
            regions: r.back.map((id) => regionName(text, id)).join(text.t('ui.raids.listSep')),
          })}
        </p>
      )}
      {r.firstAt !== null && (
        <p data-return="raidsAway">
          {text.t('return.raidsAway', { count: r.away, back: formatReturnAt(text.lang, r.firstAt, r.now, r.tz) })}
        </p>
      )}
    </>
  );
}

const sameNext = (a: ReturnNextView, b: ReturnNextView): boolean => a.lead === b.lead && a.limitSec === b.limitSec;

interface NextProps {
  readonly text: Text;
  readonly clockBack: boolean;
  readonly onSich: (() => void) | undefined;
  /** Claims the return; the coins fly from `from` (M2-26). */
  readonly claim: (from: HTMLButtonElement | null) => void;
  readonly claimRef: RefObject<HTMLButtonElement | null>;
  /** The raids line «… — скрині чекають на Січі»: what «До Січі» leads to, said to readers. */
  readonly raidsId: string;
}

/**
 * «Що далі» and the window's buttons (UI-13): mounted only while a report shows, so `returnNextView` is read only then.
 * A chest that waits is true after a clock set back too, so the lead shows whatever the reason; the limit is a fact
 * only when something was counted. «До Січі» does two things — it claims the return (as «Забрати») and then leads the
 * sheet to «Січ»: `withOrigin` runs the claim synchronously, so the lead always comes after it.
 */
function ReturnNext({ text, clockBack, onSich, claim, claimRef, raidsId }: NextProps) {
  const next = useGame(returnNextView, sameNext);
  // «▶ ×2» (M8-08, a lazy chunk: shown only while an ad can show or «Без реклами» is owned); with «Без реклами» its
  // gold «Забрати ×2» takes the plain claim's place.
  const ad = usePlacesReady();
  const [instant, setInstant] = useState(false);
  const leadRef = useRef<HTMLButtonElement>(null);
  const lead = onSich && next.lead === 'sich' ? onSich : null;
  const { t, dur } = text;
  return (
    <>
      {(lead !== null || !clockBack) && (
        <div className={styles.next} data-return="next">
          <SectionHeading first>{t('return.next')}</SectionHeading>
          {!clockBack && <p className={styles.fact}>{t('return.limit', { time: dur(next.limitSec) })}</p>}
        </div>
      )}
      {/* Visual and DOM order alike: the lead first, the call to action last. */}
      <div className={styles.actions}>
        {lead && (
          <button
            ref={leadRef}
            type="button"
            className={styles.lead}
            aria-describedby={raidsId}
            onClick={() => {
              claim(leadRef.current);
              lead();
            }}
          >
            {t('return.toSich')}
          </button>
        )}
        {ad && <LazySlot of={AD_PLACES} props={{ place: 'return', onInstant: setInstant }} />}
        {!(ad && instant) && (
          <button
            ref={claimRef}
            type="button"
            className={styles.claim}
            onClick={() => {
              claim(claimRef.current);
            }}
          >
            {t('return.claim')}
          </button>
        )}
      </div>
    </>
  );
}

export const ReturnModal = memo(function ReturnModal({ onSich }: { readonly onSich?: () => void }) {
  // The report object is replaced, never mutated: identity is the right equality.
  const report = useGame(selectReport, Object.is);
  const act = useAct();
  const withOrigin = useFlightOrigin();
  const text = useText();
  const { t, num, dur } = text;
  const titleId = useId();
  const bodyId = useId();
  const boxRef = useRef<HTMLElement>(null);
  const claimRef = useRef<HTMLButtonElement>(null);
  const raidsId = useId();
  const shown = report !== null;
  // «Забрати», from the button or Esc / «Назад» (UI-04): the coins of a large return fly from the button pressed (M2-26).
  const claim = (from: HTMLButtonElement | null = claimRef.current): void => {
    const run = (): void => {
      act({ type: 'claimReturn' });
    };
    if (from) withOrigin(from, run);
    else run();
  };
  // Esc / «Назад» is «Забрати» only: it never leads anywhere.
  useBackClose(claim, shown);
  // It opens on its own (a return): the window takes the focus, not its button — no focus ring on the call to action
  // until the keyboard moves there; Tab reaches «Забрати» (M4-16a review). A passive effect, after GameUi noted the
  // opener.
  useEffect(() => {
    if (shown) boxRef.current?.focus();
  }, [shown]);
  if (!report) return null;

  const earned = !report.ducats.isZero() || !report.glory.isZero();
  return (
    <div className={styles.backdrop}>
      <section
        ref={boxRef}
        tabIndex={-1}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onKeyDown={(e) => {
          if (boxRef.current) trapTab(e, boxRef.current);
        }}
      >
        <WindowArt />
        <WindowTitle id={titleId}>{t('return.title')}</WindowTitle>
        <div className={styles.doc}>
          <div id={bodyId} className={[styles.body, styles.scroll].join(' ')}>
            {report.reason === 'clockBack' ? (
              <p>{t('return.clockBack')}</p>
            ) : (
              <>
                <p>{t('return.away', { time: dur(report.awaySec) })}</p>
                {report.capped && (
                  <p className={styles.capped}>{t('return.capped', { counted: dur(report.countedSec) })}</p>
                )}
                {earned ? (
                  <dl className={styles.gains}>
                    <div className={styles.gain}>
                      <dt>{t('ui.hud.ducats')}</dt>
                      <dd>{t('return.gain', { value: num(report.ducats) })}</dd>
                    </div>
                    {!report.glory.isZero() && (
                      <div className={styles.gain}>
                        <dt>{t('ui.hud.glory')}</dt>
                        <dd>{t('return.gain', { value: num(report.glory) })}</dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <p>{t('return.nothing')}</p>
                )}
              </>
            )}
            <RaidsLine text={text} backId={raidsId} />
          </div>
        </div>
        <ReturnNext
          text={text}
          clockBack={report.reason === 'clockBack'}
          onSich={onSich}
          claim={claim}
          claimRef={claimRef}
          raidsId={raidsId}
        />
      </section>
    </div>
  );
});
