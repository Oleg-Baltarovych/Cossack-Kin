// The return window (SPEC §3.8; plan M1-18): how long the player was away, whether the offline limit cut it, what the
// farm earned, and «Забрати». The income waits in the core's `returnReport` until claimed; the ×2 ad button arrives
// with ads (M8). A clock set back earns nothing and the window says why. Raids (M3-12, §0.1 П8) get one line, not a
// window of their own: how many squads are back with their regions — their chests wait on «Січ» — and, if some are
// still on the road, how many and when the first comes home (`raidSlotsView`; the report itself has no raids).
// UI-13 (ADR 014): a document window — the account on `parchment` in the oak frame; under it «Що далі»
// (`returnNextView`): «До Січі» while a squad waits with its chest (a wood lead: it claims and opens the sheet on «Січ»)
// and the offline limit as a plain fact.
import { memo, useEffect, useId, useRef } from 'react';
import type { RegionId } from '../../content/raids.ts';
import { raidSlotsView } from '../../core/raid-selectors.ts';
import { returnNextView, type ReturnNextView } from '../../core/return-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { formatReturnAt } from '../../i18n/index.ts';
import { useBackClose } from '../backStack.ts';
import { trapTab } from '../hooks/useDialogFocus.ts';
import { useAct, useGame } from '../hooks/useGame.ts';
import { useText, type Text } from '../hooks/useText.ts';
import { regionName } from '../raidText.ts';
import { useFlightOrigin } from './CoinFlight.tsx';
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

function RaidsLine({ text }: { text: Text }) {
  const r = useGame(selectRaids, sameRaids);
  if (r.back.length === 0 && r.away === 0) return null;
  return (
    <>
      {r.back.length > 0 && (
        <p data-return="raids">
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

/** The way on after the return (UI-13): «До Січі» claims and leads; `onSich` opens the sheet there. */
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
  const leadRef = useRef<HTMLButtonElement>(null);
  const next = useGame(returnNextView, sameNext);
  const shown = report !== null;
  // «Забрати», from the button or Esc / «Назад» (UI-04): the coins of a large return fly from the button pressed (M2-26).
  const claim = (from: HTMLButtonElement | null = claimRef.current): void => {
    const run = (): void => {
      act({ type: 'claimReturn' });
    };
    if (from) withOrigin(from, run);
    else run();
  };
  useBackClose(claim, shown);
  const lead = onSich && next.lead === 'sich' ? onSich : null;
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
            <RaidsLine text={text} />
          </div>
        </div>
        {report.reason !== 'clockBack' && (
          <div className={styles.next} data-return="next">
            <SectionHeading>{t('return.next')}</SectionHeading>
            <p className={styles.fact}>{t('return.limit', { time: dur(next.limitSec) })}</p>
          </div>
        )}
        <div className={styles.actions}>
          {lead && (
            <button
              ref={leadRef}
              type="button"
              className={styles.lead}
              onClick={() => {
                claim(leadRef.current);
                lead();
              }}
            >
              {t('return.toSich')}
            </button>
          )}
          <button
            ref={claimRef}
            type="button"
            className={styles.claim}
            onClick={() => {
              claim();
            }}
          >
            {t('return.claim')}
          </button>
        </div>
      </section>
    </div>
  );
});
