// The HUD's «Харч» and «Оборона» explained (plan M4.5 UI-09; SPEC §3.0, §6.1 «Оболонка M4.5»), the body of the HUD's
// window and its own chunk. Numbers only from core `kharchView`/`defenceView`: kharch = produced − eaten and the hire
// limit it makes with the kurins; defence points → a share of the farm income. Rows like «… — джерела».
import { useMemo } from 'react';
import { defenceView, kharchView } from '../../core/hud-selectors.ts';
import { sameView, useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import type { ExplainTopic } from '../sources.ts';
import styles from './Sources.module.css';

export interface HudExplainProps {
  readonly topic: ExplainTopic;
}

function Kharch() {
  const { t, num, lang } = useText();
  const v = useGame(kharchView, sameView);
  const names = useMemo(
    () =>
      new Intl.ListFormat(lang, { type: 'conjunction' }).format(v.foodBuildings.map((id) => t(`building.${id}.name`))),
    [lang, t, v.foodBuildings],
  );
  return (
    <>
      <ul className={styles.rows}>
        <li className={styles.row} data-row="produced">
          <span>{t('ui.hud.kharch.produced')}</span>
          <span className={styles.amount}>{num(v.produced)}</span>
        </li>
        <li className={styles.row} data-row="eaten">
          <span>{t('ui.hud.kharch.eaten', { count: v.fed })}</span>
          <span className={styles.amount}>{t('ui.hud.kharch.minus', { value: num(v.eaten) })}</span>
        </li>
      </ul>
      <p className={styles.total} data-row="free">
        <span>{t('ui.hud.kharch.free')}</span>
        <span className={styles.value}>{num(v.free)}</span>
      </p>
      <p className={styles.now} data-row="limit">
        <span>{t('ui.hud.kharch.limit')}</span>
        <span className={styles.amount}>{t('ui.hud.kharch.cossacks', { count: v.hireLimit })}</span>
      </p>
      <ul className={styles.rows}>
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
      <p className={styles.none}>{t('ui.hud.kharch.explain', { per: num(v.perCossack), names })}</p>
      <p className={styles.none}>{t('ui.hud.kharch.next', { value: num(v.toNextPlace) })}</p>
    </>
  );
}

function Defence() {
  const { t, num } = useText();
  const v = useGame(defenceView, sameView);
  return (
    <>
      <ul className={styles.rows}>
        <li className={styles.row} data-row="points">
          <span>{t('ui.hud.defence.points')}</span>
          <span className={styles.amount}>{num(v.points)}</span>
        </li>
        <li className={styles.row} data-row="perPoint">
          <span>{t('ui.hud.defence.perPoint')}</span>
          <span className={styles.value}>{t('ui.sources.plus', { value: num(v.perPointPct) })}</span>
        </li>
      </ul>
      <p className={styles.total} data-row="total">
        <span>{t('ui.hud.defence.total')}</span>
        <span className={styles.value}>{t('ui.sources.plus', { value: num(v.incomePct) })}</span>
      </p>
      <p className={styles.none}>{t('ui.hud.defence.explain')}</p>
    </>
  );
}

export function HudExplain({ topic }: HudExplainProps) {
  return topic === 'kharch' ? <Kharch /> : <Defence />;
}
