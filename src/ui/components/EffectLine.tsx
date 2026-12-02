// One «Культура» effect line in words, its delta («+4 %» after the purchase) alone in the gain colour (M4-16a, UI audit
// §4 p. 8: green only on the delta, never on the whole sentence). The words stay the locale's (`effectLineParts`).
// `EffectAmount`: the absolute number after it (П4), the same on a node card and a hero card.
import type { EffectAmount as Amount, EffectPreview } from '../../core/culture-selectors.ts';
import { amountLineParts, effectLineParts, lastToken } from '../effectText.ts';
import type { Text } from '../hooks/useText.ts';
import styles from './Culture.module.css';

export function EffectLine({ text, effect }: { readonly text: Text; readonly effect: EffectPreview }) {
  const p = effectLineParts(text, effect);
  if (p.after === null) return <>{p.before}</>;
  // «→ +4 %» stays on one line: the arrow goes with the new value (it never orphans at a wrap).
  const [head, glue] = lastToken(p.before);
  return (
    <>
      {head}
      <span className={styles.delta}>
        {glue}
        {p.after}
      </span>
      {p.rest}
    </>
  );
}

/** The absolute line after « · » in the quiet tone, its change («75,1 → 76,2») dropping to a line of its own whole. */
export function EffectAmount({ text, amount }: { readonly text: Text; readonly amount: Amount }) {
  const p = amountLineParts(text, amount);
  return (
    <span className={styles.amount}>
      {` · ${p.head}`}
      {p.glue !== '' && <span className={styles.change}>{p.glue}</span>}
    </span>
  );
}
