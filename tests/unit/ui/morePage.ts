// «Ще» is a menu of lazy pages since UI-11: open the tab, then a page by its entry, and wait for the page's region.
import { fireEvent, screen, within } from '@testing-library/react';

/** Chooses «Ще» (uk or en) and opens the page whose entry is named `entry`; resolves to the page's region. */
export async function openMorePage(entry: string | RegExp, region: string | RegExp = entry): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('tab', { name: /^(Ще|More)$/ }));
  fireEvent.click(await menuEntry(entry));
  return screen.findByRole('region', { name: region });
}

/** An entry of the open «Ще» menu (its list, not the HUD's gear of the same name). */
export async function menuEntry(entry: string | RegExp): Promise<HTMLElement> {
  const menu = await screen.findByRole('list', { name: /^(Сторінки «Ще»|«More» pages)$/ });
  return within(menu).getByRole('button', { name: entry });
}
