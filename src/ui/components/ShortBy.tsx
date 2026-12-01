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
import skin from '../skin.module.css';
import { Icon } from './Icon.tsx';
import styles from './ShortBy.module.css';

interface Shown {
  /** The missing amount, compact (Q16) — null once the price is in reach. */
  readonly amount: string | null;
  /** «≈ 3 хв», «< 1 хв»; null past `AFFORD.maxShowSec` or with no income. */
  readonly time: string | null;
}

const sameShown = (a: Shown, b: Shown): boolean => a.amount === b.amount && a.time === b.time;

/** Where the amount goes in «Бракує {value}» (a private-use mark, never text). */
const MARK = '\u{E000}';

/**
 * The words of a shortage of `price` in `currency`, «Бракує [icon]N · ≈ час»; `fallback` (the row's plain reason) once
 * the amount is in reach. `urgent`: a shortage the player must act on (Sich glory, the hire, a hero) — its number
 * crimson, the words quiet.
 */
export function ShortBy({
  price,
  currency,
  fallback,
  urgent = false,
}: {
  readonly price: Big;
  readonly currency: AffordCurrency;
  readonly fallback: string;
  readonly urgent?: boolean;
}) {
  const text = useText();
  const { short, t, lang } = text;
  const select = useCallback(
    (s: GameState): Shown => {
      const f = shortfall(s, price, currency, true);
      const time =
        f.affordInSec === null
          ? null
          : f.affordUnder
            ? t('ui.hint.affordUnder')
            : t(f.affordApprox ? 'ui.hint.affordApprox' : 'ui.hint.afford', {
                duration: formatShortDuration(lang, f.affordInSec),
              });
      return { amount: f.shortBy === null ? null : short(f.shortBy), time };
    },
    [price, currency, short, t, lang],
  );
  const v = useGame(select, sameShown);
  if (v.amount === null) return fallback;
  const [head = '', tail = ''] = t('ui.hint.short', { value: MARK }).split(MARK);
  return (
    <span className={skin.dotList}>
      <span className={skin.dotRow}>
        <span className={skin.dotItem}>
          {head}
          <span className={[styles.amount, urgent ? styles.urgent : ''].join(' ').trim()}>
            <Icon id={currency === 'ducats' ? 'ducat' : 'glory'} />
            {v.amount}
          </span>
          {tail}
        </span>
        {v.time !== null && (
          <span className={skin.dotItem}>
            <span className={skin.dotSep}> · </span>
            {v.time}
          </span>
        )}
      </span>
    </span>
  );
}
