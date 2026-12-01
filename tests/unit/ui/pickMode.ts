// The buy-amount chip (UI-10): one button in the sheet's head that steps ×1 → ×10 → ×25 → Макс; tests press it until it
// shows the amount they want.
import { fireEvent, getByRole } from '@testing-library/react';
import { expect } from 'vitest';

/** Presses the chip inside `box` until it shows `mode` («×10», «Макс», …); fails if four presses never get there. */
export function pickMode(box: HTMLElement, mode: string): void {
  const chip = getByRole(box, 'button', { name: /^(Скільки купувати|How many to buy): / });
  for (let i = 0; i < 4 && chip.textContent !== mode; i += 1) fireEvent.click(chip);
  expect(chip.textContent).toBe(mode);
}
