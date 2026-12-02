// «Ще › Налаштування» in the real page (plan M4.5 UI-12; SPEC §10.5, §6.8, §9.5; Q1/Q3/Q9–Q13). A normal page (no
// preset): prefs go to `ck.prefs`, games to `ck.save_a/b`. Every control works and survives a reload; export → import
// (by file and by the clipboard) gives the same game; a refusal names its reason and writes nothing; the reset takes two
// «Так» and ends in the welcome of a new game; a newer save disables import and reset with the reason; import and reset
// leave `ck.prefs` byte for byte; a second tab never writes `ck.prefs`; uk and en. Review shots (@screens @settings).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { chooseSave } from '../../../src/core/save/load.ts';
import { exportSave, IMPORT_MAX_CHARS, importSave, SAVE_VERSION } from '../../../src/core/save/serialize.ts';
import { createInitialState, validateState, type GameState } from '../../../src/core/state.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { openMorePage } from '../helpers/more.ts';
import { screensDir } from '../helpers/reports.ts';
import { closeBeat, closeWelcome } from '../helpers/story.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, waitReady } from '../helpers/world.ts';

const URL = '/?time=13:00&seed=5&ui=1';

async function gameState(page: Page): Promise<GameState> {
  const r = validateState(JSON.parse(await page.evaluate(() => window.__CK_GAME__?.state() ?? 'null')));
  if (!r.ok) throw new Error(`page state invalid: ${r.error.reason} at ${r.error.path}`);
  return r.state;
}

const stored = (page: Page) =>
  page.evaluate(() => ({
    prefs: localStorage.getItem('ck.prefs'),
    a: localStorage.getItem('ck.save_a'),
    b: localStorage.getItem('ck.save_b'),
  }));

/** The game the next boot would load (ADR 017: the last write). */
function newestSaved(slots: { a: string | null; b: string | null }): GameState | null {
  const choice = chooseSave(slots.a, slots.b);
  return choice.kind === 'loaded' ? choice.state : null;
}

/** A fresh live game with its welcome closed, on the settings page. */
async function settingsPage(page: Page, url = URL): Promise<Locator> {
  await page.goto(url);
  await waitReady(page);
  await closeWelcome(page);
  return openMorePage(page, 'Ще', 'Налаштування');
}

const saveGroup = (settings: Locator) => settings.getByRole('group', { name: /^(Збереження|Save)$/u });
const saveStatus = (settings: Locator) => saveGroup(settings).getByRole('status');

/** An export of a game last played 3 hours after the page's clock: a save «from the future». */
async function futureSave(page: Page): Promise<string> {
  const lastSeen = (await gameState(page)).time.lastSeen;
  return exportSave(createInitialState({ seed: 9, now: lastSeen + 3 * 3_600_000 }));
}

/** A text that claims a newer save version (the import refuses it as `newer`). */
const NEWER_ENVELOPE = JSON.stringify({ version: SAVE_VERSION + 1, seq: 1, checksum: 0, payload: '{}' });

test.describe('UI-12 settings page', () => {
  test('every control works and survives a reload', async ({ page }) => {
    let settings = await settingsPage(page);
    await settings.getByRole('button', { name: 'K, M' }).click();
    const motion = settings.getByRole('radiogroup', { name: 'Менше руху' });
    await motion.getByRole('radio', { name: 'Увімк.' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
    await settings.getByRole('switch', { name: 'Більший текст' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
    const vibration = settings.getByRole('switch', { name: 'Вібрація' });
    await expect(vibration).toHaveAttribute('aria-checked', 'true');
    await vibration.click();
    await settings.getByRole('slider', { name: 'Музика' }).fill('3');
    await settings.getByRole('slider', { name: 'Звуки' }).fill('0');
    await settings.getByRole('button', { name: 'English' }).click();
    await expect(page.getByRole('tab', { name: 'More' })).toBeVisible();
    expect(JSON.parse((await stored(page)).prefs ?? '{}')).toEqual({
      v: 1,
      motion: 'less',
      text: 'large',
      vibration: false,
      music: 3,
      sfx: 0,
    });
    expect((await gameState(page)).settings).toMatchObject({ lang: 'en', numberFormat: 'short' });

    await page.reload();
    await waitReady(page);
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
    await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
    settings = await openMorePage(page, 'More', 'Settings');
    await expect(settings.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    await expect(settings.getByRole('button', { name: 'K, M' })).toHaveAttribute('aria-pressed', 'true');
    await expect(
      settings.getByRole('radiogroup', { name: 'Less motion' }).getByRole('radio', { name: 'On' }),
    ).toHaveAttribute('aria-checked', 'true');
    await expect(settings.getByRole('switch', { name: 'Larger text' })).toHaveAttribute('aria-checked', 'true');
    await expect(settings.getByRole('switch', { name: 'Vibration' })).toHaveAttribute('aria-checked', 'false');
    await expect(settings.getByRole('slider', { name: 'Music' })).toHaveValue('3');
    await expect(settings.getByRole('slider', { name: 'Effects' })).toHaveValue('0');
    // Back to the defaults by the same controls, live.
    await settings.getByRole('radiogroup', { name: 'Less motion' }).getByRole('radio', { name: 'System' }).click();
    await settings.getByRole('switch', { name: 'Larger text' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-text', 'normal');
  });

  test('a second tab (the game runs elsewhere) never writes ck.prefs', async ({ page, context }) => {
    const settings = await settingsPage(page);
    await settings.getByRole('switch', { name: 'Більший текст' }).click();
    const prefs = (await stored(page)).prefs;
    const other = await context.newPage();
    await other.goto(URL);
    await expect(other.getByRole('alertdialog', { name: 'Гра вже відкрита' })).toBeVisible();
    expect(await other.evaluate(() => localStorage.getItem('ck.prefs'))).toBe(prefs);
    await other.close();
    expect((await stored(page)).prefs).toBe(prefs);
  });
});

test.describe('UI-12 export / import / reset through the page', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('export by file → play on → import by file: the exported game is back and saved; ck.prefs untouched', async ({
    page,
  }) => {
    const settings = await settingsPage(page);
    await settings.getByRole('switch', { name: 'Більший текст' }).click();
    const prefs = (await stored(page)).prefs;
    const before = await gameState(page);
    const download = page.waitForEvent('download');
    await saveGroup(settings).getByRole('button', { name: 'Зберегти файлом' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('cossack-kin-save.txt');
    const exported = readFileSync(await file.path(), 'utf8');
    await expect(saveStatus(settings)).toContainText('cossack-kin-save.txt');

    // Play on: a field bought.
    await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }));
    expect((await gameState(page)).village.levels.field).toBe(1);

    const chooser = page.waitForEvent('filechooser');
    await saveGroup(settings).getByRole('button', { name: 'Відкрити файл' }).click();
    await (await chooser).setFiles({ name: 'save.txt', mimeType: 'text/plain', buffer: Buffer.from(exported) });
    const win = page.getByRole('alertdialog', { name: 'Імпортувати гру?' });
    await expect(win).toContainText('Хортиця');
    await expect(win).toContainText('щойно');
    // The game under it is inert while the window is open.
    await expect(page.locator('[inert]').first()).toBeAttached();
    await win.getByRole('button', { name: 'Так, імпортувати' }).click();
    await expect(win).toBeHidden();
    await expect(saveStatus(settings)).toHaveText('Гру імпортовано.');

    const after = await gameState(page);
    expect([after.seed, after.village.levels.field, after.stats.purchases]).toEqual([before.seed, 0, 0]);
    const saved = await stored(page);
    expect(saved.prefs).toBe(prefs);
    expect(newestSaved(saved)?.village.levels.field).toBe(0);
    await page.reload();
    await waitReady(page);
    expect((await gameState(page)).village.levels.field).toBe(0);
    expect((await stored(page)).prefs).toBe(prefs);
  });

  test('copy → paste → import (en): the same game', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await (await settingsPage(page)).getByRole('button', { name: 'English' }).click();
    // The page stays, now in English (en is its own chunk: the switch waits for it).
    const settings = page.getByRole('region', { name: 'Settings', exact: true });
    await expect(settings).toBeVisible();
    const before = await gameState(page);
    await saveGroup(settings).getByRole('button', { name: 'Copy the save' }).click();
    await expect(saveStatus(settings)).toHaveText('Save copied.');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    // The live clock moves `lastSeen` between the copy and any second export: check the copy decodes as this game.
    const copiedState = importSave(copied);
    expect(copiedState.ok && copiedState.state.seed).toBe(before.seed);
    await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }));

    await settings.getByLabel('Paste a save').fill(copied);
    await saveGroup(settings).getByRole('button', { name: 'Import', exact: true }).click();
    const win = page.getByRole('alertdialog', { name: 'Import this game?' });
    await expect(win).toContainText('Ducats');
    await expect(win.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await win.getByRole('button', { name: 'Yes, import' }).click();
    await expect(saveStatus(settings)).toHaveText('Game imported.');
    const after = await gameState(page);
    expect([after.seed, after.village.levels.field]).toEqual([before.seed, 0]);
  });

  test('refusals name their reason and overwrite nothing (slots and prefs byte for byte)', async ({ page }) => {
    await page.clock.install();
    const settings = await settingsPage(page);
    await settings.getByRole('switch', { name: 'Більший текст' }).click();
    // The clock stands from here: no 10-s autosave can move the slots while the refusals run.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    const slots = await stored(page);
    const game = await gameState(page);
    const cases: readonly [string, RegExp][] = [
      ['not a save', /^Не імпортовано: це не збереження гри або воно неповне\.$/u],
      [Buffer.from(NEWER_ENVELOPE).toString('base64'), /^Не імпортовано: збереження з новішої версії гри/u],
      [Buffer.from('{"a":1}').toString('base64'), /^Не імпортовано: це не збереження цієї гри\.$/u],
    ];
    for (const [text, reason] of cases) {
      await settings.getByLabel('Вставте збереження').fill(text);
      await saveGroup(settings).getByRole('button', { name: 'Імпортувати', exact: true }).click();
      await expect(saveStatus(settings)).toHaveText(reason);
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
    }
    // A file past the import bound: refused before it is read.
    const chooser = page.waitForEvent('filechooser');
    await saveGroup(settings).getByRole('button', { name: 'Відкрити файл' }).click();
    await (
      await chooser
    ).setFiles({ name: 'big.txt', mimeType: 'text/plain', buffer: Buffer.alloc(IMPORT_MAX_CHARS + 1, 65) });
    await expect(saveStatus(settings)).toHaveText('Не імпортовано: текст завеликий для збереження гри.');

    const after = await stored(page);
    expect([after.prefs, after.a, after.b]).toEqual([slots.prefs, slots.a, slots.b]);
    expect((await gameState(page)).seed).toBe(game.seed);
  });

  test('reset after two «Так»: the welcome of a new game; settings and ck.prefs kept', async ({ page }) => {
    const settings = await settingsPage(page);
    await settings.getByRole('button', { name: 'K, M' }).click();
    await settings.getByRole('switch', { name: 'Більший текст' }).click();
    await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }));
    const old = await gameState(page);
    const prefs = (await stored(page)).prefs;

    await settings.getByRole('button', { name: 'Скинути прогрес' }).click();
    const first = page.getByRole('alertdialog', { name: 'Скинути прогрес?' });
    await expect(first).toContainText('Спершу експортуйте гру');
    // Esc on the first window: nothing happens.
    await page.keyboard.press('Escape');
    await expect(first).toBeHidden();
    expect((await gameState(page)).village.levels.field).toBe(1);

    await settings.getByRole('button', { name: 'Скинути прогрес' }).click();
    await first.getByRole('button', { name: 'Далі до скидання' }).click();
    const second = page.getByRole('alertdialog', { name: 'Скинути прогрес', exact: true });
    await expect(second.getByRole('button', { name: 'Скасувати' })).toBeFocused();
    await second.getByRole('button', { name: 'Так, скинути прогрес' }).click();
    await closeBeat(page, 'Берег Дніпра');
    const fresh = await gameState(page);
    expect([fresh.village.levels.field, fresh.stats.purchases]).toEqual([0, 0]);
    expect(fresh.seed).not.toBe(old.seed);
    expect(fresh.settings).toEqual(old.settings);
    const saved = await stored(page);
    expect(saved.prefs).toBe(prefs);
    expect(newestSaved(saved)?.seed).toBe(fresh.seed);
  });

  test('a newer save: import, open file and reset are disabled with the reason; export still works', async ({
    page,
  }) => {
    await page.addInitScript((env) => {
      localStorage.setItem('ck.save_a', env);
    }, NEWER_ENVELOPE);
    await page.goto(URL);
    await waitReady(page);
    await page.getByRole('alertdialog', { name: 'Онови гру' }).getByRole('button', { name: 'Зрозуміло' }).click();
    await closeWelcome(page);
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    for (const name of ['Імпортувати', 'Відкрити файл', 'Скинути прогрес'])
      await expect(settings.getByRole('button', { name, exact: true })).toBeDisabled();
    await expect(saveGroup(settings)).toContainText('Імпорт і скидання вимкнені: збереження з новішої версії гри');
    await expect(settings.getByRole('button', { name: 'Зберегти файлом' })).toBeEnabled();
    expect((await stored(page)).a).toBe(NEWER_ENVELOPE);
  });
});

// Baselines (Linux, uk, 13:00, frozen, still): the page's bottom (save, reset) and its three windows.
test.describe('UI-12 settings baselines @screens', () => {
  test.use({ timezoneId: 'UTC' });

  test('the save block and the confirmation windows (uk)', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z').getTime());
    await gotoReady(page, '/?time=13:00&freeze&seed=1&state=raids&ui=1&still');
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    await page.evaluate(() => document.fonts.ready);
    await settings.getByRole('button', { name: 'Скинути прогрес' }).scrollIntoViewIfNeeded();
    await expectBaseline(page, 'ui12-settings-bottom');
    const exported = await page.evaluate(() => window.__CK_GAME__?.transfer.exportText() ?? '');
    await settings.getByLabel('Вставте збереження').fill(exported);
    await settings.getByRole('button', { name: 'Імпортувати', exact: true }).click();
    await expect(page.getByRole('alertdialog', { name: 'Імпортувати гру?' })).toBeVisible();
    await expectBaseline(page, 'ui12-settings-import');
    await page.keyboard.press('Escape');
    await settings.getByLabel('Вставте збереження').fill(await futureSave(page));
    await settings.getByRole('button', { name: 'Імпортувати', exact: true }).click();
    await expect(page.getByRole('alertdialog', { name: 'Імпортувати гру?' })).toContainText('у майбутньому');
    await expectBaseline(page, 'ui12-settings-import-future');
    await page.keyboard.press('Escape');
    await settings.getByRole('button', { name: 'Скинути прогрес' }).click();
    await expectBaseline(page, 'ui12-settings-reset1');
    await page.getByRole('button', { name: 'Далі до скидання' }).click();
    await expect(page.getByRole('alertdialog', { name: 'Скинути прогрес', exact: true })).toBeVisible();
    await expectBaseline(page, 'ui12-settings-reset2');
  });
});

// Review shots for ui-reviewer / platform-reviewer / art-director (not baselines): the page top and bottom, both windows,
// 13:00 and 23:00, uk and en, and larger text. → reports/screens/<date>/ui12-*.png
// Temporary (testing.md): delete before merge, after the reviews.
test.describe('UI-12 settings review shots @screens @settings', () => {
  test.use({ timezoneId: 'UTC' });
  const T0 = new Date('2026-06-01T10:00:00Z').getTime();

  for (const [lang, time, text] of [
    ['uk', '13:00', 'normal'],
    ['uk', '23:00', 'normal'],
    ['en', '13:00', 'normal'],
    ['en', '23:00', 'normal'],
    ['uk', '13:00', 'large'],
    ['en', '13:00', 'large'],
  ] as const) {
    test(`${lang} ${time} ${text}`, async ({ page }, info) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, `/?time=${time}&freeze&seed=1&state=raids&ui=1&lang=${lang}&still`);
      await page.evaluate((t) => window.__CK_GAME__?.prefs.set({ text: t }), text);
      const L =
        lang === 'uk'
          ? {
              more: 'Ще',
              page: 'Налаштування',
              reset: 'Скинути прогрес',
              sound: 'Звук',
              next: 'Далі до скидання',
              paste: 'Вставте збереження',
            }
          : {
              more: 'More',
              page: 'Settings',
              reset: 'Reset progress',
              sound: 'Sound',
              next: 'Continue to reset',
              paste: 'Paste a save',
            };
      const settings = await openMorePage(page, L.more, L.page);
      await page.evaluate(() => document.fonts.ready);
      const shot = async (name: string): Promise<void> => {
        await page.screenshot({
          path: join(screensDir(), `ui12-${name}-${lang}-${time.slice(0, 2)}-${text}-${info.project.name}.png`),
        });
      };
      await shot('top');
      // The middle of the page: the sound block at the top of the list (a plain «if needed» scroll did not move).
      await settings.getByRole('group', { name: L.sound }).evaluate((el) => {
        el.scrollIntoView({ block: 'start' });
      });
      await shot('mid');
      await settings.getByRole('button', { name: L.reset }).scrollIntoViewIfNeeded();
      await shot('bottom');
      const exported = await page.evaluate(() => window.__CK_GAME__?.transfer.exportText() ?? '');
      await settings.getByLabel(L.paste).fill(exported);
      await settings.getByRole('button', { name: lang === 'uk' ? 'Імпортувати' : 'Import', exact: true }).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await shot('import');
      await page.keyboard.press('Escape');
      await settings.getByLabel(L.paste).fill(await futureSave(page));
      await settings.getByRole('button', { name: lang === 'uk' ? 'Імпортувати' : 'Import', exact: true }).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await shot('import-future');
      await page.keyboard.press('Escape');
      await settings.getByRole('button', { name: L.reset }).click();
      await shot('reset1');
      await page.getByRole('button', { name: L.next }).click();
      await shot('reset2');
    });
  }
});
