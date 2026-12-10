// The HUD's «Харч» and «Оборона» explained (plan M4.5 UI-09 + review; SPEC §3.0, §6.1 «Оболонка M4.5»), the body of the
// HUD's window and its own chunk. Numbers only from core: `kharchView` (kharch → food places, plus the kurins' places =
// the hire limit — kharch only sets the limit, nothing eats it) and `defenceView` (Sich points → a share of the farm
// income, the HUD chip's own number). Each ends with its way on: the tab whose buildings raise it.
// The over-the-limit lines (an army carried by a move, M5-21) live in the lazy prestige table, out of the start scripts.
import '../../i18n/areas/prestige.ts';
import { useMemo } from 'react';
import { kharchView } from '../../core/hud-selectors.ts';
import { defenceView } from '../../core/selectors.ts';
import { sameView, useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import type { ExplainTopic } from '../sources.ts';
import type { TabZone } from './Panel.tsx';
import styles from './Sources.module.css';

export interface HudExplainProps {
  readonly topic: ExplainTopic;
  /** Close the window and open that tab (GameUi's lead); without it, no button. */
  readonly onTab?: ((tab: TabZone) => void) | undefined;
}

/** The way on: a raised wood control (it leads, nothing is bought — never gold). */
function Go({
  tab,
  label,
  onTab,
}: {
  readonly tab: TabZone;
  readonly label: string;
  readonly onTab: HudExplainProps['onTab'];
}) {
  if (!onTab) return null;
  return (
    <button
      type="button"
      className={styles.go}
      onClick={() => {
        onTab(tab);
      }}
    >
      {label}
    </button>
  );
}

function Kharch({ onTab }: Pick<HudExplainProps, 'onTab'>) {
  const { t, num, lang } = useText();
  const v = useGame(kharchView, sameView);
  const names = useMemo(
    () =>
      new Intl.ListFormat(lang, { type: 'conjunction' }).format(v.foodBuildings.map((id) => t(`building.${id}.name`))),
    [lang, t, v.foodBuildings],
  );
  const status =
    v.hireLimit === 0
      ? t('ui.hud.kharch.noPlaces')
      : v.freePlaces > 0
        ? t('ui.hud.kharch.canHire', { count: v.freePlaces })
        : t('ui.hud.kharch.full', { count: v.hireLimit });
  return (
    <>
      <p className={styles.none}>{t('ui.hud.kharch.what', { per: num(v.perCossack) })}</p>
      <ul className={styles.rows}>
        <li className={styles.row} data-row="produced">
          <span>{t('ui.hud.kharch.produced')}</span>
          <span className={styles.amount}>{num(v.produced)}</span>
        </li>
        <li className={styles.row} data-row="foodPlaces">
          <span>{t('ui.hud.kharch.foodPlaces')}</span>
          <span className={styles.amount}>{num(v.foodPlaces)}</span>
        </li>
        {v.kurinPlaces > 0 && (
          <li className={styles.row} data-row="kurinPlaces">
            <span>{t('ui.hud.kharch.kurinPlaces')}</span>
            <span className={styles.amount}>{t('ui.hud.kharch.plus', { value: num(v.kurinPlaces) })}</span>
          </li>
        )}
      </ul>
      {v.kurinPlaces > 0 && <p className={styles.none}>{t('ui.hud.kharch.kurinGloss')}</p>}
      <p className={styles.total} data-row="limit">
        <span>{t('ui.hud.kharch.limit')}</span>
        <span className={styles.amount}>{t('ui.hud.kharch.cossacks', { count: v.hireLimit })}</span>
      </p>
      {/* An army carried into a new land (SPEC §3.6) over its places (M5-21 #2): how many Cossacks there are, that the
          hire waits for the kharch (in place of the status — one line, not two), and the kharch the whole army needs. */}
      {v.overLimit ? (
        <>
          <p className={styles.total} data-row="army">
            <span>{t('ui.hud.kharch.army')}</span>
            <span className={styles.amount}>{num(v.cossacks)}</span>
          </p>
          <p className={styles.now} data-row="over">
            {t('ui.hud.kharch.carried')}
          </p>
          <p className={styles.none} data-row="missing">
            {t('ui.hud.kharch.missing', { value: num(v.missing) })}
          </p>
        </>
      ) : (
        <p className={styles.now} data-row="status">
          {status}
        </p>
      )}
      {/* More food is a way to a place only when every place is taken (otherwise nothing waits on it). */}
      {v.freePlaces === 0 && !v.overLimit && (
        <p className={styles.none} data-row="next">
          {t('ui.hud.kharch.next', { value: num(v.toNextPlace) })}
        </p>
      )}
      <p className={styles.none}>{t('ui.hud.kharch.more', { names })}</p>
      <Go tab="farm" label={t('ui.hud.kharch.go')} onTab={onTab} />
    </>
  );
}

function Defence({ onTab }: Pick<HudExplainProps, 'onTab'>) {
  const { t, num } = useText();
  const v = useGame(defenceView, sameView);
  const plus = (value: number): string => t('ui.sources.plus', { value: num(value) });
  return (
    <>
      <p className={styles.none}>{t('ui.hud.defence.explain')}</p>
      <ul className={styles.rows}>
        <li className={styles.row} data-row="points">
          <span>{t('ui.hud.defence.points')}</span>
          <span className={styles.amount}>{num(v.points)}</span>
        </li>
        <li className={styles.row} data-row="perPoint">
          <span>{t('ui.hud.defence.perPoint')}</span>
          <span className={styles.value}>{plus(v.perPointPct)}</span>
        </li>
      </ul>
      {v.points === 0 ? (
        <p className={styles.now} data-row="empty">
          {t('ui.hud.defence.none')}
        </p>
      ) : (
        <p className={styles.total} data-row="total">
          <span>{t('ui.hud.defence.total')}</span>
          <span className={styles.value}>{plus(v.incomePct)}</span>
        </p>
      )}
      <p className={styles.none}>{t('ui.hud.defence.more')}</p>
      <Go tab="sich" label={t('ui.hud.defence.go')} onTab={onTab} />
    </>
  );
}

export function HudExplain({ topic, onTab }: HudExplainProps) {
  return topic === 'kharch' ? <Kharch onTab={onTab} /> : <Defence onTab={onTab} />;
}
