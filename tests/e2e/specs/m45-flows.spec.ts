// M4.5 closing flows (plan UI-16; AC 3 and 8). What settings.spec / transfer.spec / back.spec / more.spec leave open:
// export → import is the SAME game (`encodeSave` of the live state, equal before and after); a damaged checksum is a
// typed refusal that overwrites no slot; unreadable storage disables import and reset with the reason; the Android
// «Назад» (browser Back in the web build) peels the layers one by one — the window over a «Ще» page, the page, then the
// browser's own — and a purchase vibrates through `navigator.vibrate` until the setting is off.
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { HAPTICS } from '../../../src/content/juice.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { dispatch, gameState, stored } from '../helpers/gameState.ts';
import { moreMenu, openMorePage } from '../helpers/more.ts';
import { closeWelcome } from '../helpers/story.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, waitReady } from '../helpers/world.ts';
import { levelOf } from '../../../src/core/levels.ts';

declare global {
  interface Window {
    /** The spy on `navigator.vibrate` (installed before the game boots). */
    __vibrations?: unknown[];
  }
}

const NEW_GAME = '/?time=13:00&seed=5&ui=1';
const PRESET = '/?seed=1&state=mid&ui=1&time=13:00&freeze';

const saveGroup = (settings: Locator) => settings.getByRole('group', { name: /^(Збереження|Save)$/u });
const saveStatus = (settings: Locator) => saveGroup(settings).getByRole('status');

/** A live new game with its welcome closed, on the settings page. */
async function settingsPage(page: Page): Promise<Locator> {
  await page.goto(NEW_GAME);
  await waitReady(page);
  await closeWelcome(page);
  return openMorePage(page, 'Ще', 'Налаштування');
}

test.use({ timezoneId: 'Europe/Kyiv' });

test.describe('UI-16 export / import / refusals (AC 3)', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('export by file → change the game → import: encodeSave of the live state is the exported one again', async ({
    page,
  }) => {
    await page.clock.install();
    const settings = await settingsPage(page);
    await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 1 });
    // The clock stands from here: the exported moment is the moment the import resumes at.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);

    const download = page.waitForEvent('download');
    await saveGroup(settings).getByRole('button', { name: 'Зберегти файлом' }).click();
    const exported = readFileSync(await (await download).path(), 'utf8');
    const before = await gameState(page);
    expect(levelOf(before.village, 'field')).toBe(1);

    // Play on: the number format and a second field, so the live game no longer equals the file.
    await dispatch(page, { type: 'setSettings', numberFormat: 'short' });
    await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 1 });
    expect(encodeSave(await gameState(page))).not.toBe(encodeSave(before));

    await settings.getByLabel('Вставте збереження').fill(exported);
    await saveGroup(settings).getByRole('button', { name: 'Імпортувати', exact: true }).click();
    await page
      .getByRole('alertdialog', { name: 'Імпортувати гру?' })
      .getByRole('button', { name: 'Так, імпортувати' })
      .click();
    await expect(saveStatus(settings)).toHaveText('Гру імпортовано.');

    // `encodeSave` without the slot counter (`seq` is the saver's, not the game's): the game itself is byte-equal.
    expect(encodeSave(await gameState(page))).toBe(encodeSave(before));
  });

  test('a damaged checksum: a typed refusal, no slot and no pref written', async ({ page }) => {
    await page.clock.install();
    const settings = await settingsPage(page);
    await settings.getByRole('switch', { name: 'Більший текст' }).click();
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    const slots = await stored(page);
    const game = await gameState(page);

    const exported = await page.evaluate(() => window.__CK_GAME__?.transfer.exportText() ?? '');
    const envelope: unknown = JSON.parse(Buffer.from(exported, 'base64').toString('utf8'));
    if (typeof envelope !== 'object' || envelope === null || !('checksum' in envelope))
      throw new Error('the export is not an envelope');
    // The checksum is a hex string: one more digit can never be the payload's.
    const damaged = Buffer.from(JSON.stringify({ ...envelope, checksum: `${String(envelope.checksum)}0` })).toString(
      'base64',
    );
    await settings.getByLabel('Вставте збереження').fill(damaged);
    await saveGroup(settings).getByRole('button', { name: 'Імпортувати', exact: true }).click();
    await expect(saveStatus(settings)).toHaveText('Не імпортовано: збереження пошкоджене.');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);

    const after = await stored(page);
    expect([after.prefs, after.a, after.b]).toEqual([slots.prefs, slots.a, slots.b]);
    expect((await gameState(page)).seed).toBe(game.seed);
  });

  test('unreadable storage: import, open file and reset are disabled and say why; export still works', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const read = Storage.prototype.getItem.bind(localStorage);
      Storage.prototype.getItem = function (key: string): string | null {
        if (key.startsWith('ck.save_')) throw new Error('storage blocked');
        return read(key);
      };
    });
    await page.goto(NEW_GAME);
    await waitReady(page);
    await page.getByRole('alertdialog', { name: 'Збереження недоступне' }).getByRole('button').click();
    await closeWelcome(page);
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    for (const name of ['Імпортувати', 'Відкрити файл', 'Скинути прогрес'])
      await expect(settings.getByRole('button', { name, exact: true })).toBeDisabled();
    await expect(saveGroup(settings)).toContainText(
      'Імпорт і скидання вимкнені: браузер не дає записувати збереження.',
    );
    await expect(settings.getByRole('button', { name: 'Зберегти файлом' })).toBeEnabled();
  });
});

test.describe('UI-16 «Назад»: layers (AC 8)', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('a window over a «Ще» page: Back closes the window, then the page, then leaves the game', async ({ page }) => {
    await page.goto('/atlases/index.json');
    await gotoReady(page, PRESET);
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    const exported = await page.evaluate(() => window.__CK_GAME__?.transfer.exportText() ?? '');
    await settings.getByLabel('Вставте збереження').fill(exported);
    await saveGroup(settings).getByRole('button', { name: 'Імпортувати', exact: true }).click();
    const window_ = page.getByRole('alertdialog', { name: 'Імпортувати гру?' });
    await expect(window_).toBeVisible();

    await page.goBack();
    await expect(window_).toBeHidden();
    await expect(settings).toBeVisible();
    await expect.poll(() => page.evaluate(() => new URL(location.href).searchParams.get('state'))).toBe('mid');

    await page.goBack();
    await expect(moreMenu(page)).toBeVisible();
    await expect(settings).toBeHidden();
    await expect.poll(() => page.evaluate(() => new URL(location.href).searchParams.get('state'))).toBe('mid');

    // Nothing left to close: the next Back is the browser's.
    await page.goBack();
    await expect.poll(() => page.evaluate(() => location.pathname)).toBe('/atlases/index.json');
  });
});

test.describe('UI-16 vibration on purchases (AC 8)', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('a purchase vibrates for the content length; the setting turns it off, and on again', async ({ page }) => {
    await page.addInitScript(() => {
      const calls: unknown[] = [];
      window.__vibrations = calls;
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        value: (pattern: unknown): boolean => {
          calls.push(pattern);
          return true;
        },
      });
    });
    await gotoReady(page, PRESET);
    const vibrations = () => page.evaluate(() => window.__vibrations ?? []);
    expect(await vibrations()).toEqual([]);

    // A real tap on a real row (a touch: the browser lets a page vibrate only after one).
    await page.locator('li[data-building="field"] button:not([data-show])').click();
    await expect.poll(vibrations).toEqual([HAPTICS.buy]);

    // The setting off: purchases go on, the phone stays quiet.
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    await settings.getByRole('switch', { name: 'Вібрація' }).click();
    await expect(settings.getByRole('switch', { name: 'Вібрація' })).toHaveAttribute('aria-checked', 'false');
    expect(await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 1 })).toContain('BuildingUpgraded');
    expect(await vibrations()).toEqual([HAPTICS.buy]);

    // And back on.
    await settings.getByRole('switch', { name: 'Вібрація' }).click();
    expect(await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 1 })).toContain('BuildingUpgraded');
    await expect.poll(vibrations).toEqual([HAPTICS.buy, HAPTICS.buy]);
  });
});
