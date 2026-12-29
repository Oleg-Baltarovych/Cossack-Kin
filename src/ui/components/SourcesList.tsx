// The rows of «… — джерела» (plan M4-14 + review), its own chunk. A rate or the power: «Без цих бонусів» (the number
// with the field at 1, core `sourcesAmount`), each source with its share as shown (no row of 0), «Разом +53 %» (Σ rows
// = `shownTotal`) and «Тепер» (the HUD's number). The offline limit: «Основа 8 год», the sources, «Разом» = the limit
// the game uses (`value`). Nothing gives a share yet: one line that says where they come from, and the number now.
//
// Between them «Сьогодні ще додають» (M6-15): what runs over the sources now — weather, the deal, the fair, a holiday, a
// visitor — each with what it adds to this very number and its time left, so the rows add up to «Тепер».
import '../../i18n/areas/guests.ts';
import { useCallback } from 'react';
import type { Big } from '../../core/big.ts';
import {
  modifierBreakdown,
  sourcesAmount,
  type AmountField,
  type ModifierBreakdown,
  type SourcesAmount,
  type TemporaryRow,
} from '../../core/sources-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { sameView, useGame } from '../hooks/useGame.ts';
import { formatShortDuration, countdownShown } from '../../i18n/index.ts';
import { useText, type Text } from '../hooks/useText.ts';
import { sameSources, shareText, sourceName, type SourceField } from '../sources.ts';
import styles from './Sources.module.css';

export interface SourcesListProps {
  readonly field: SourceField;
}

const sameBreakdown = (a: ModifierBreakdown, b: ModifierBreakdown): boolean =>
  a.value === b.value && a.shownTotal === b.shownTotal && sameSources(a.sources, b.sources);

const sameValue = (a: Big | number, b: Big | number): boolean =>
  typeof a === 'number' || typeof b === 'number' ? a === b : a.eq(b);

const rowsOf = (a: SourcesAmount): readonly TemporaryRow[] => (a.unit === 'power' ? [] : a.temporary);

const sameRows = (a: readonly TemporaryRow[], b: readonly TemporaryRow[]): boolean =>
  a.length === b.length &&
  a.every((x, i) => {
    const y = b[i];
    return y !== undefined && sameView(x, y);
  });

const sameAmount = (a: SourcesAmount | null, b: SourcesAmount | null): boolean =>
  a === null || b === null
    ? a === b
    : a.unit === b.unit && sameValue(a.without, b.without) && sameValue(a.now, b.now) && sameRows(rowsOf(a), rowsOf(b));

const amountField = (f: SourceField): f is AmountField => f !== 'offlineCapSec';

/** «28,2 млн/с», «75»: the number as the HUD writes it. */
function amountText(text: Text, a: SourcesAmount, v: Big | number): string {
  return a.unit === 'power' ? text.num(v) : text.t(`ui.amount.${a.unit}`, { value: text.num(v) });
}

export function SourcesList({ field }: SourcesListProps) {
  const text = useText();
  const b = useGame(
    useCallback((s: GameState) => modifierBreakdown(s, field), [field]),
    sameBreakdown,
  );
  const a = useGame(
    useCallback((s: GameState) => (amountField(field) ? sourcesAmount(s, field) : null), [field]),
    sameAmount,
  );
  const time = b.unit === 'seconds';
  const any = b.sources.length > 0;
  const days = a === null ? [] : rowsOf(a);
  const adds = a !== null && any && <p className={styles.none}>{text.t('ui.sources.adds')}</p>;
  return (
    <>
      <ul className={styles.rows}>
        {time && (
          <li className={styles.row} data-row="base">
            <span>{text.t('ui.sources.base')}</span>
            <span className={styles.value}>{text.dur(b.base)}</span>
          </li>
        )}
        {a !== null && (any || days.length > 0) && (
          <li className={styles.row} data-row="base">
            <span>{text.t('ui.sources.without')}</span>
            <span className={styles.amount}>{amountText(text, a, a.without)}</span>
          </li>
        )}
        {b.sources.map((s) => (
          <li key={`${s.source.kind}:${'id' in s.source ? s.source.id : ''}`} className={styles.row} data-row="source">
            <span>{sourceName(text, s.source)}</span>
            <span className={styles.value}>{shareText(text, b, s.shown)}</span>
          </li>
        ))}
        {/* The offline limit past its 24-h ceiling (SPEC §3.8): «Разом» is the ceiling, not the sum (M8-10). */}
        {b.cut !== null && (
          <li className={styles.row} data-row="ceiling">
            <span>{text.t('ui.sources.ceiling')}</span>
            <span className={styles.amount}>{text.dur(b.cut)}</span>
          </li>
        )}
      </ul>
      {!any && days.length === 0 && <p className={styles.none}>{text.t('ui.sources.none')}</p>}
      {any && (
        <p className={styles.total} data-row="total">
          <span>{text.t('ui.sources.total')}</span>
          <span className={styles.value}>{time ? text.dur(b.value) : shareText(text, b, b.shownTotal)}</span>
        </p>
      )}
      {days.length > 0 && (
        <>
          {adds}
          <p className={styles.day}>{text.t('ui.day.heading')}</p>
          <ul className={styles.rows}>
            {days.map((d) => (
              <DayRow key={d.kind} row={d} />
            ))}
          </ul>
        </>
      )}
      {a !== null && (
        <p className={styles.now} data-row="now">
          <span>{text.t('ui.sources.now')}</span>
          <span className={styles.amount}>{amountText(text, a, a.now)}</span>
        </p>
      )}
      {days.length === 0 && adds}
    </>
  );
}

const MS_PER_SEC = 1000;

/** Whose bonus it is. */
function dayName(text: Text, d: TemporaryRow): string {
  switch (d.kind) {
    case 'weather':
      return text.t(`ui.day.${d.snow ? 'snow' : d.id}`);
    case 'deal':
      return text.t('ui.day.deal');
    case 'fair':
      return text.t('ui.day.fair');
    case 'holiday':
      return text.t(`holiday.${d.id}.name`);
    case 'visitor':
      return text.t(`ui.day.visitor.${d.id}`);
  }
}

/** What it lifts: some buildings by name, or the whole number. */
function dayPercent(text: Text, d: TemporaryRow): string {
  const value = text.num(d.percent);
  const building = d.kind === 'deal' ? d.building : d.kind === 'weather' && d.to !== 'foodBuildings' ? d.to : null;
  if (building !== null) return text.t('ui.day.to', { what: text.t(`building.${building}.name`), value });
  return d.kind === 'weather'
    ? text.t('ui.day.to', { what: text.t('ui.day.food'), value })
    : text.t('ui.day.percent', { value });
}

/** «Дощ +340/с» over «Харчові будівлі: +8 %», «ще 12 хв». */
function DayRow({ row }: { readonly row: TemporaryRow }) {
  const text = useText();
  const { until } = row;
  const left = useGame(
    useCallback((s: GameState) => countdownShown(Math.max(0, (until - s.time.lastSeen) / MS_PER_SEC)), [until]),
  );
  const glory = row.kind === 'holiday' || (row.kind === 'visitor' && row.id === 'kobzar');
  return (
    <li data-row="day" data-day={row.kind}>
      <span className={styles.row}>
        <span>{dayName(text, row)}</span>
        <span className={styles.value}>
          {text.t('ui.sources.plusTime', {
            value: text.t(`ui.amount.${glory ? 'gloryPerSec' : 'ducatsPerSec'}`, { value: text.num(row.gain) }),
          })}
        </span>
      </span>
      <span className={styles.dayNote}>
        <span>{row.idle ? text.t('ui.guests.idle') : dayPercent(text, row)}</span>
        <span className={styles.whole}>
          {text.t('ui.day.left', { time: formatShortDuration(text.lang, Math.max(60, left)) })}
        </span>
      </span>
    </li>
  );
}
