// Story beat windows in e2e (plan M2-25): a new game greets the player with the intro on its first tick (M9-05), and the
// window makes the rest of the UI inert until it is closed.
import { expect, type Page } from '@playwright/test';

/** A story window's dismiss button: «Гаразд» / «Далі» (en «Got it» / «Next»). */
const DISMISS = /^(Гаразд|Далі|Got it|Next)$/;

/** Closes the story window named `title` (uk) with its closing button and waits until it is gone. */
export async function closeBeat(page: Page, title: string | RegExp): Promise<void> {
  const dialog = page.getByRole('dialog', { name: title });
  // Its dismiss button by name (a hero's beat also has «До героя», M4-16).
  await dialog.getByRole('button', { name: DISMISS }).click();
  await expect(dialog).toBeHidden();
}

/** The first window of a new game: the intro on its first scene (uk or en). */
export const intro = (page: Page) => page.getByRole('dialog', { name: /^(Рід рушає в дорогу|The Kin Sets Out)$/ });

/** Skips a new game's intro (it comes on the first tick of a live clock). */
export async function closeWelcome(page: Page): Promise<void> {
  await intro(page)
    .getByRole('button', { name: /^(Пропустити|Skip)$/ })
    .click();
  await expect(intro(page)).toBeHidden();
}
