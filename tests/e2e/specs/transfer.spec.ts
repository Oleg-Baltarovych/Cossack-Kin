// Export / import / reset in the real page (plan M4.5 UI-05; SPEC §9.5, Q3/Q12/Q13). Until the settings page (UI-12)
// the switch is the dev/test hook `__CK_GAME__.transfer`, which runs the same `platform/transfer.ts`. A normal page (no
// preset): the import and the reset are written to `ck.save_a/b`; device prefs (`ck.prefs`, ADR 016) never change.
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { chooseSave } from '../../../src/core/save/load.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { type GameState } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { closeWelcome } from '../helpers/story.ts';
import { waitReady } from '../helpers/world.ts';
import { levelOf } from '../../../src/core/levels.ts';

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

/** The game the next boot would load from the slots (the real choice, ADR 017: the last write). */
function newestSaved(slots: { a: string | null; b: string | null }): GameState | null {
  const choice = chooseSave(slots.a, slots.b, MIGRATIONS);
  return choice.kind === 'loaded' ? choice.state : null;
}

test.describe('UI-05 export / import / reset', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('export → play on → import: the exported game is back and saved; a bad text changes nothing', async ({
    page,
  }) => {
    await page.goto(URL);
    await waitReady(page);
    await closeWelcome(page);
    // A device pref the player chose: ck.prefs exists and must stay byte for byte.
    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large', vibration: false }));
    const exported = await page.evaluate(() => window.__CK_GAME__?.transfer.exportText() ?? '');
    const before = await gameState(page);
    expect(levelOf(before.village, 'field')).toBe(0);

    await page.getByRole('button', { name: /^Купити .*Пшеничне поле/ }).click();
    expect(levelOf((await gameState(page)).village, 'field')).toBe(1);
    const prefs = (await stored(page)).prefs;
    expect(prefs).not.toBeNull();

    // A refusal: typed, no write.
    const slots = await stored(page);
    expect(await page.evaluate(() => window.__CK_GAME__?.transfer.importGame('not a save'))).toEqual({
      ok: false,
      reason: 'json',
    });
    const check = await page.evaluate((t) => window.__CK_GAME__?.transfer.checkImport(t), exported);
    expect(check).toMatchObject({ ok: true, land: 'khortytsia' });
    const afterRefusal = await stored(page);
    expect([afterRefusal.prefs, afterRefusal.a, afterRefusal.b]).toEqual([slots.prefs, slots.a, slots.b]);

    expect(await page.evaluate((t) => window.__CK_GAME__?.transfer.importGame(t), exported)).toEqual({
      ok: true,
      saved: true,
    });
    const after = await gameState(page);
    expect([after.seed, levelOf(after.village, 'field'), after.stats.purchases]).toEqual([before.seed, 0, 0]);
    const saved = await stored(page);
    expect(saved.prefs).toBe(prefs);
    const newest = newestSaved(saved);
    expect(newest && levelOf(newest.village, 'field')).toBe(0);

    await page.reload();
    await waitReady(page);
    expect(levelOf((await gameState(page)).village, 'field')).toBe(0);
    expect((await stored(page)).prefs).toBe(prefs);
  });

  test('reset: a new game with its welcome, the number format kept, prefs untouched, and it survives a reload', async ({
    page,
  }) => {
    await page.goto(URL);
    await waitReady(page);
    await closeWelcome(page);
    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ motion: 'less' }));
    await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'setSettings', numberFormat: 'short' }));
    await page.getByRole('button', { name: /^Купити .*Пшеничне поле/ }).click();
    const old = await gameState(page);
    expect(levelOf(old.village, 'field')).toBe(1);
    const prefs = (await stored(page)).prefs;

    expect(await page.evaluate(() => window.__CK_GAME__?.transfer.resetGame())).toEqual({ ok: true, saved: true });
    // The onboarding of a new game: its welcome beat again.
    await closeWelcome(page);
    const fresh = await gameState(page);
    expect(levelOf(fresh.village, 'field')).toBe(0);
    expect(fresh.stats.purchases).toBe(0);
    expect(fresh.seed).not.toBe(old.seed);
    expect(fresh.settings).toEqual(old.settings);
    const saved = await stored(page);
    expect(saved.prefs).toBe(prefs);
    expect(newestSaved(saved)?.seed).toBe(fresh.seed);

    await page.reload();
    await waitReady(page);
    const reloaded = await gameState(page);
    expect([reloaded.seed, levelOf(reloaded.village, 'field'), reloaded.settings.numberFormat]).toEqual([
      fresh.seed,
      0,
      'short',
    ]);
    expect((await stored(page)).prefs).toBe(prefs);
  });
});
