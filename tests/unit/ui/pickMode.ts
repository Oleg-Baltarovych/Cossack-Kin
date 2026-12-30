// The buy amount (ADR 029): a radio group, every amount in sight; tests press the one they want.
import { fireEvent, getByRole, within } from '@testing-library/react';
import { expect } from 'vitest';

/** Presses the amount `mode` («×10», «Макс», …) of the picker inside `box`. */
export function pickMode(box: HTMLElement, mode: string): void {
  const picker = getByRole(box, 'radiogroup', { name: /^(Скільки купувати|How many to buy)$/ });
  const radio = within(picker).getByRole('radio', { name: mode });
  fireEvent.click(radio);
  expect(radio.getAttribute('aria-checked')).toBe('true');
}
