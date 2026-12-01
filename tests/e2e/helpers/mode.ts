// The buy-amount chip (UI-10): one button in the sheet's head that steps ×1 → ×10 → ×25 → Макс/Max. Specs press it
// until it shows the amount they want.
import type { Page } from '@playwright/test';
import { expect } from './test.ts';

/** The chip's name starts with what it sets, in either language. */
export const MODE_CHIP = /^(Скільки купувати|How many to buy): /u;

/** Presses the chip until it shows `mode` («×10», «Макс», «Max»). */
export async function pickMode(page: Page, mode: string): Promise<void> {
  const chip = page.getByRole('button', { name: MODE_CHIP });
  for (let i = 0; i < 4 && (await chip.textContent()) !== mode; i += 1) await chip.click();
  await expect(chip).toHaveText(mode);
}
