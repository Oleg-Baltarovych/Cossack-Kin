// «Бракує 1,2тис. · ≈ 3 хв» (SPEC §6.1 «Підказки рядків», plan UI-10, Q8): how much a price is short and when the
// steady income brings it. Only the nearest unaffordable row of a list mounts this: the amount moves every tick, so it
// subscribes on its own and the row around it stays tick-stable (`tests/unit/ui/list.test.tsx`). The numbers are core
// `shortfall`'s (no economy here); it re-renders only when the words on screen change.
import { useCallback } from 'react';
import type { Big } from '../../core/big.ts';
import { shortfall, type AffordCurrency } from '../../core/hint-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { formatShortDuration } from '../../i18n/index.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import styles from './ShortBy.module.css';

interface Shown {
  /** The missing amount, compact (Q16) — null once the price is in reach. */
  readonly amount: string | null;
  /** «≈ 3 хв»; null past `AFFORD.maxShowSec` or with no income. */
  readonly time: string | null;
}

const sameShown = (a: Shown, b: Shown): boolean => a.amount === b.amount && a.time === b.time;

/** The words of a shortage of `price` in `currency`; `fallback` (the row's plain reason) once the amount is in reach. */
export function ShortBy({
  price,
  currency,
  fallback,
}: {
  readonly price: Big;
  readonly currency: AffordCurrency;
  readonly fallback: string;
}) {
  const text = useText();
  const { short, t, lang } = text;
  const select = useCallback(
    (s: GameState): Shown => {
      const f = shortfall(s, price, currency, true);
      const time =
        f.affordInSec === null
          ? null
          : t(f.affordApprox ? 'ui.hint.affordApprox' : 'ui.hint.afford', {
              duration: formatShortDuration(lang, f.affordInSec),
            });
      return { amount: f.shortBy === null ? null : short(f.shortBy), time };
    },
    [price, currency, short, t, lang],
  );
  const v = useGame(select, sameShown);
  if (v.amount === null) return fallback;
  return (
    <>
      <span className={styles.token}>{t('ui.hint.short', { value: v.amount })}</span>
      {v.time !== null && (
        <>
          {' · '}
          <span className={styles.token}>{v.time}</span>
        </>
      )}
    </>
  );
}
