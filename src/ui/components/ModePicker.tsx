// The buy amount (×1 / ×10 / ×25 / Макс, shared by every row) as one segmented choice (ADR 029): every amount in sight,
// one press to any of them. The sheet's UI state: it stays as chosen (no reset on a tab change or a purchase).
import { useRef } from 'react';
import { BUY_MODES } from '../../content/economy.ts';
import type { BuyMode } from '../../core/economy.ts';
import { useText } from '../hooks/useText.ts';
import styles from './ModePicker.module.css';

export function ModePicker({ mode, onChange }: { mode: BuyMode; onChange: (m: BuyMode) => void }) {
  const { t } = useText();
  const box = useRef<HTMLDivElement>(null);
  // One radio in the tab order (the chosen); the arrows move and choose, as native radios do.
  const step = (by: number): void => {
    const i = (BUY_MODES.indexOf(mode) + by + BUY_MODES.length) % BUY_MODES.length;
    onChange(BUY_MODES[i] ?? 1);
    box.current?.querySelectorAll<HTMLElement>('[role="radio"]')[i]?.focus();
  };
  return (
    <div
      ref={box}
      className={styles.modes}
      role="radiogroup"
      aria-label={t('ui.buy.label')}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') step(1);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') step(-1);
        else return;
        e.preventDefault();
      }}
    >
      {BUY_MODES.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          className={styles.mode}
          aria-checked={m === mode}
          tabIndex={m === mode ? 0 : -1}
          onClick={() => {
            onChange(m);
          }}
        >
          {m === 'max' ? t('ui.buy.max') : t('ui.buy.times', { n: m })}
        </button>
      ))}
    </div>
  );
}
