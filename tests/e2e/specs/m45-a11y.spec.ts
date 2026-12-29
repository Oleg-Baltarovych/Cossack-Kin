// M4.5 AC 2, 6 and 7 closing checks (plan UI-16): the tab bar is a tablist of five (Край disabled, with its condition);
// a confirmation window holds the focus and gives it back; every new control shows a focus ring; «менше руху» stops the
// DOM's motion live (the world's: prefs.spec); the HUD is as tall on every «Ще» page as on the tabs; the DOM shell adds
// no draw call and no particle to the world. Contrast on the new surfaces is measured in tests/unit/ui/theme.test.ts.
import type { Locator, Page } from '@playwright/test';
import { PARTICLE_BUDGET, MAX_DRAW_CALLS } from '../helpers/budgets.ts';
import { modePicker } from '../helpers/mode.ts';
import { moreBack, openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, readStats } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

const PRESET = '/?time=13:00&freeze&seed=1&state=showcase&ui=1';

/** The HUD's height in logical px (css / `--px`). */
const hudLogical = (page: Page) =>
  page.evaluate(() => {
    const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px'));
    return (document.querySelector('header')?.getBoundingClientRect().height ?? 0) / px;
  });

test.describe('UI-16 tab bar (AC 6)', () => {
  const NAMES = {
    uk: ['Хутір', 'Січ', 'Культура', 'Край', 'Ще'],
    en: ['Farm', 'Sich', 'Culture', 'Land', 'More'],
  } as const;
  /** The condition «Край» is described by (`ui.kray.soon`). */
  const KRAY_WHY = { uk: 'Відкриється з церквою', en: 'Opens with the church' } as const;
  for (const lang of ['uk', 'en'] as const)
    test(`one tablist of five tabs; «Край» (${NAMES[lang][3]}) is aria-disabled with its condition (${lang})`, async ({
      page,
    }) => {
      // `rich`: no church yet, so «Край» is still shut (M5-15: `showcase` has it open).
      await gotoReady(page, `/?time=13:00&freeze&seed=1&state=rich&ui=1&lang=${lang}`);
      const bar = page.getByRole('tablist');
      await expect(bar).toHaveCount(1);
      const tabs = bar.getByRole('tab');
      await expect(tabs).toHaveCount(5);
      await expect(tabs).toHaveText(NAMES[lang].map((n) => new RegExp(`^${n}$`)));
      // Exactly one is selected; only «Край» is disabled, and it says why (its description is its condition).
      await expect(bar.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);
      await expect(bar.locator('[role="tab"][aria-disabled="true"]')).toHaveCount(1);
      const kray = tabs.nth(3);
      await expect(kray).toHaveAttribute('aria-disabled', 'true');
      const description = await kray.evaluate((e) => {
        const ids = e.getAttribute('aria-describedby')?.split(' ') ?? [];
        return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      });
      expect(description.trim(), 'the condition of «Край»').toBe(KRAY_WHY[lang]);
    });
});

test.describe('UI-16 confirmation window (AC 6)', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  /** Whether the focus is inside the open confirmation window (inert page behind it: Tab cannot leave). */
  const focusInside = (page: Page) =>
    page.evaluate(() => document.activeElement?.closest('[role="alertdialog"]') != null);

  test('Tab and Shift+Tab stay inside the window, from the control it focuses on opening', async ({ page }) => {
    await gotoReady(page, PRESET);
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    const win = page.getByRole('alertdialog', { name: 'Скинути прогрес?' });
    await settings.getByRole('button', { name: 'Скинути прогрес' }).click();
    await expect(win).toBeVisible();
    await expect(win.getByRole('button', { name: 'Скасувати' })).toBeFocused();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await focusInside(page), `Tab ${String(i + 1)}`).toBe(true);
    }
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await focusInside(page), `Shift+Tab ${String(i + 1)}`).toBe(true);
    }
  });

  for (const close of ['Escape', 'Скасувати'] as const)
    test(`closing by ${close} gives the focus back to the button that opened it`, async ({ page }) => {
      // UI-16 finding, fixed: the window focused «Скасувати» before GameUi noted the opener (unit: settings-page).
      await gotoReady(page, PRESET);
      const settings = await openMorePage(page, 'Ще', 'Налаштування');
      const opener = settings.getByRole('button', { name: 'Скинути прогрес' });
      const win = page.getByRole('alertdialog', { name: 'Скинути прогрес?' });
      await opener.click();
      await expect(win).toBeVisible();
      if (close === 'Escape') await page.keyboard.press('Escape');
      else await win.getByRole('button', { name: 'Скасувати' }).click();
      await expect(win).toBeHidden();
      await expect(opener).toBeFocused({ timeout: 2000 });
    });
});

test.describe('UI-16 focus ring (AC 6)', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  /** What a keyboard-focused element wears: outline style/width/colour (on `::before` for the sheet's handle). */
  async function ring(page: Page, target: Locator, pseudo: '::before' | null, role: string) {
    // A key press first: script focus after a tap does not match :focus-visible, after a key it does.
    await page.keyboard.press('Shift');
    await target.focus();
    return target.evaluate(
      (e, [p, name]) => {
        const css = getComputedStyle(e, p);
        const probe = document.createElement('span');
        probe.style.color = `var(--ui-${name})`;
        document.body.append(probe);
        const focus = getComputedStyle(probe).color;
        probe.remove();
        const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px'));
        return {
          style: css.outlineStyle,
          width: parseFloat(css.outlineWidth),
          px,
          colour: css.outlineColor,
          focus,
        };
      },
      [pseudo, role] as const,
    );
  }

  const expectRing = async (
    page: Page,
    name: string,
    target: Locator,
    pseudo: '::before' | null = null,
    role = 'focus',
  ) => {
    const r = await ring(page, target, pseudo, role);
    expect(r.style, `${name}: outline style`).toBe('solid');
    // 2 logical px, as every ring of the skin (role `focus`).
    expect(r.width, `${name}: outline width`).toBeGreaterThanOrEqual(2 * r.px - 0.01);
    expect(r.colour, `${name}: outline colour = --ui-${role}`).toBe(r.focus);
  };

  test('shell controls: the gear, a tab, a HUD chip, the picker, the handle', async ({ page }) => {
    await gotoReady(page, PRESET);
    await page.getByRole('tab', { name: 'Хутір' }).click();
    await expectRing(page, 'gear', page.locator('header').getByRole('button', { name: 'Налаштування' }));
    // On the blue bar the navy ring would vanish: the tabs wear the bar's own light one.
    await expectRing(page, 'tab', page.getByRole('tab', { name: 'Січ' }), null, 'nav-text');
    await expectRing(page, 'HUD chip', page.locator('header button[data-chip]').first());
    // The chosen segment is blue: its ring, inside it, is in its words' colour.
    await expectRing(page, 'mode picker', modePicker(page).getByRole('radio', { checked: true }), null, 'on-text');
    await expectRing(page, 'handle', page.getByRole('button', { name: 'Шторка' }), '::before');
  });

  test('settings page: back, language, motion radio, switches, slider, paste field, buttons', async ({ page }) => {
    await gotoReady(page, PRESET);
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    await expectRing(page, '«‹ Назад»', moreBack(page));
    await expectRing(page, 'language', settings.getByRole('radio', { name: 'English' }));
    await expectRing(
      page,
      'motion radio',
      settings.getByRole('radiogroup', { name: 'Менше руху' }).getByRole('radio', { name: 'Увімк.' }),
    );
    await expectRing(page, 'switch', settings.getByRole('switch', { name: 'Більший текст' }));
    await expectRing(page, 'slider', settings.getByRole('slider', { name: 'Музика' }));
    await expectRing(page, 'paste field', settings.getByLabel('Вставте збереження'));
    await expectRing(page, 'reset', settings.getByRole('button', { name: 'Скинути прогрес' }));
  });

  test('the «Ще» menu entries', async ({ page }) => {
    await gotoReady(page, PRESET);
    await page.getByRole('tab', { name: 'Ще' }).click();
    await expectRing(
      page,
      'menu entry',
      page.getByRole('list', { name: 'Сторінки «Ще»' }).getByRole('button', { name: 'Про гру', exact: true }),
    );
  });
});

test.describe('UI-16 «менше руху» in the DOM, live (AC 6)', () => {
  const sheetTransition = (page: Page) =>
    page.locator('section[data-state]').evaluate((e) => getComputedStyle(e).transitionDuration);

  test('the sheet tween stops with the setting and the system, and comes back, without a reload', async ({ page }) => {
    await gotoReady(page, PRESET);
    await page.evaluate(() => {
      document.documentElement.dataset['e2eMark'] = '1';
    });
    const full = await sheetTransition(page);
    expect(parseFloat(full), 'the sheet tweens by default (else this test proves nothing)').toBeGreaterThan(0);

    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ motion: 'less' }));
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
    expect(parseFloat(await sheetTransition(page))).toBe(0);

    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ motion: 'full' }));
    await expect(page.locator('html')).not.toHaveAttribute('data-motion', 'reduced');
    expect(await sheetTransition(page)).toBe(full);

    // «Система» follows the OS both ways.
    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ motion: 'system' }));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(() => sheetTransition(page)).toBe('0s');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(() => sheetTransition(page)).toBe(full);
    expect(await page.evaluate(() => document.documentElement.dataset['e2eMark'])).toBe('1');
  });
});

test.describe('UI-16 HUD height and world budgets (AC 2, 7)', () => {
  test('the HUD is as tall on the menu and on every «Ще» page as on the tabs', async ({ page }) => {
    await gotoReady(page, PRESET);
    await page.evaluate(() => document.fonts.ready);
    const heights = new Map<string, number>();
    for (const tab of ['Хутір', 'Січ', 'Культура']) {
      await page.getByRole('tab', { name: tab }).click();
      heights.set(`tab ${tab}`, await hudLogical(page));
    }
    for (const entry of ['Завдання', 'Скарбниця', 'Налаштування', 'Про гру']) {
      await openMorePage(page, 'Ще', entry);
      heights.set(`page ${entry}`, await hudLogical(page));
      await moreBack(page).click();
    }
    heights.set('menu', await hudLogical(page));
    // Layout rounds to 1/64 css px; one value for all of them, the same as the tabs'.
    const reference = heights.get('tab Хутір') ?? 0;
    expect(reference).toBeGreaterThan(0);
    for (const [where, h] of heights) expect(Math.abs(h - reference), `${where}: ${h.toFixed(2)}`).toBeLessThan(0.05);
  });

  for (const time of ['13:00', '23:00'])
    test(`the DOM shell draws nothing into the world: same draw calls and particles with ui on and off (${time})`, async ({
      page,
    }) => {
      const scene = `/?time=${time}&freeze&seed=1&state=showcase`;
      await gotoReady(page, `${scene}&ui=0`);
      const bare = await readStats(page);
      await gotoReady(page, `${scene}&ui=1`);
      const shell = await readStats(page);
      expect(shell.drawCalls).toBe(bare.drawCalls);
      expect(shell.particles).toBe(bare.particles);
      expect(shell.drawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
      expect(shell.particles).toBeLessThanOrEqual(PARTICLE_BUDGET);
    });
});
