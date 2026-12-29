// The buy amount (ADR 029): a radio group with every amount in sight. Specs press the one they want.
import type { Locator, Page } from '@playwright/test';
import { expect } from './test.ts';

/** The buy-amount picker, in either language. */
export const modePicker = (page: Page): Locator =>
  page.getByRole('radiogroup', { name: /^(Скільки купувати|How many to buy)$/u });

/** Chooses `mode` («×10», «Макс», «Max»). */
export async function pickMode(page: Page, mode: string): Promise<void> {
  const radio = modePicker(page).getByRole('radio', { name: mode, exact: true });
  await radio.click();
  await expect(radio).toHaveAttribute('aria-checked', 'true');
}
