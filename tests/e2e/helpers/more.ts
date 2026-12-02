// «Ще» is a menu of lazy pages since UI-11: choose the tab, then a page by its entry. A page opens the sheet full and
// stands under a «‹ Назад» head; specs wait for the page's region (its chunk) before they look.
import type { Locator, Page } from '@playwright/test';
import { expect } from './test.ts';

/** The «Ще» menu's list (uk or en). */
export const moreMenu = (page: Page): Locator => page.getByRole('list', { name: /^(Сторінки «Ще»|«More» pages)$/u });

/** «‹ Назад» in a page's head (uk or en). */
export const moreBack = (page: Page): Locator =>
  page.getByRole('button', { name: /^(Назад до меню «Ще»|Back to the «More» menu)$/u });

/**
 * Chooses «Ще» (from any sheet state) (`tab` = its name in the page's language) and opens the page whose entry is `entry`; resolves to the
 * page's region (named `region`, the entry's name by default) once it is in and the sheet stands full.
 */
export async function openMorePage(page: Page, tab: string, entry: string, region = entry): Promise<Locator> {
  await page.getByRole('tab', { name: tab }).click();
  // The sheet down with a claim waiting: «Ще» leads straight to «Завдання» (its dot followed) — back to the menu.
  await expect(moreMenu(page).or(moreBack(page))).toBeVisible();
  if (await moreBack(page).isVisible()) await moreBack(page).click();
  await moreMenu(page).getByRole('button', { name: entry, exact: true }).click();
  const body = page.getByRole('region', { name: region, exact: true });
  await expect(body).toBeVisible();
  await expect(page.locator('section[data-state]')).toHaveAttribute('data-state', 'full');
  return body;
}
