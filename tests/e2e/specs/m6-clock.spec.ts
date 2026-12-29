// M6 on Playwright's fake clock (plan M6-17; AC 2): an absence across changes of the weather and of the deal of the
// day — the return window's amount is what the HUD gains, and it is the sum of the core's rates second by second (an
// integral of its own, so a boundary `advance` forgets shows); nothing of the bird, the visitor or the news is granted
// while away; a clock set back gives nothing, and none of it is counted again when the clock is right.
import type { Page } from '@playwright/test';
import { Big } from '../../../src/core/big.ts';
import { collectModifiers, farmIncomeRate, steadyModifiers } from '../../../src/core/modifiers.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import type { GameState } from '../../../src/core/state.ts';
import { dealAt, weatherChanges } from '../../../src/core/systems/meta-time.ts';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { gameState, seedSaveOnce } from '../helpers/gameState.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, gotoReadyPaused, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });
test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

const DAY = 86_400_000;
const URL = '/?time=13:00&still&noswatch&ui=1&lang=uk&ads=off&guests=on&state=';

async function setVisibility(page: Page, state: 'visible' | 'hidden'): Promise<void> {
  await page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

/** What the farm of `s` earns from `from` to `to`, each second at the rates in force at its start. */
function earned(s: GameState, from: number, to: number): Big {
  let sum = Big.ZERO;
  for (let t = from; t < to;) {
    const next = Math.min(to, (Math.floor(t / 1000) + 1) * 1000);
    sum = sum.add(farmIncomeRate(s, collectModifiers(s, t)).mul((next - t) / 1000));
    t = next;
  }
  return sum;
}

/** What an absence never gives: the bird, the visitor, the news, the pysanky. */
const guestsOf = (s: GameState) => ({
  pysanky: s.currencies.pysanky,
  stork: s.stork,
  visitors: s.visitors,
  buff: s.boosts.visitor,
  news: s.news,
  achievements: s.achievements,
  storks: s.stats.storks,
  visitorBuffs: s.stats.visitorBuffs,
  newsAnswered: s.stats.newsAnswered,
});

test.describe('M6-17 the clock', () => {
  test('away across the weather and midnight: the window, the HUD and a second-by-second sum agree', async ({
    page,
  }) => {
    // Three quarters of the offline limit, centred on a midnight.
    const limit = steadyModifiers(presetState('news', 1, FROZEN_NOW)).offlineCapSec;
    const away = Math.floor(limit * 0.75) * 1000;
    const midnight = (Math.floor(FROZEN_NOW / DAY) + 1) * DAY;
    const start = midnight - away / 2;
    // A game whose deal moves at that midnight and whose weather turns at least twice on the way.
    let seed = 1;
    while (
      dealAt(seed, start, 0, 'khortytsia') === dealAt(seed, start + away, 0, 'khortytsia') ||
      weatherChanges(seed, start, start + away).length < 2
    )
      seed++;
    const preset = presetState('news', seed, start);
    // An empty purse: what the HUD shows after «Забрати» is what was gained.
    const save = encodeSave({ ...preset, currencies: { ...preset.currencies, ducats: Big.ZERO } });
    await seedSaveOnce(page, save);
    await page.clock.install({ time: start - 1000 });
    await page.clock.pauseAt(start);
    await gotoReadyPaused(page, URL);
    await setVisibility(page, 'hidden');
    const left = await gameState(page);
    await page.clock.pauseAt(start + away);
    await setVisibility(page, 'visible');

    const dialog = page.getByRole('dialog', { name: 'З поверненням!' });
    await expect(dialog).toBeVisible();
    const back = await gameState(page);
    const report = back.returnReport;
    if (!report) throw new Error('no return report');
    const from = left.time.lastSeen;
    // An absence is counted in whole seconds.
    const to = from + Math.round((start + away - from) / 1000) * 1000;
    expect(report.countedSec).toBe((to - from) / 1000);
    const want = earned(left, from, to).mul(collectModifiers(left, from).offlineMult);
    expect(report.ducats.div(want).toNumber()).toBeCloseTo(1, 9);
    // The control: the boundaries matter here — the rate at departure all the way would give another sum.
    const flat = farmIncomeRate(left, collectModifiers(left, from)).mul(report.countedSec);
    expect(Math.abs(flat.div(want).toNumber() - 1)).toBeGreaterThan(1e-4);
    expect(guestsOf(back)).toEqual(guestsOf(left));

    const shown = (await dialog.locator('dd').first().textContent()) ?? '';
    expect(shown.startsWith('+')).toBe(true);
    await dialog.getByRole('button', { name: 'Забрати' }).click();
    await expect(dialog).toBeHidden();
    const claimed = await gameState(page);
    expect(claimed.currencies.ducats.sub(left.currencies.ducats).div(report.ducats).toNumber()).toBeCloseTo(1, 9);
    // The HUD's full value of the purse is the number the window said.
    await expect(page.getByText(`Дукати: ${shown.slice(1)}`, { exact: true })).toBeAttached();
    expect(guestsOf(claimed)).toEqual(guestsOf(left));
  });

  test('a clock set back a day gives nothing, and the day is not counted again when it is right', async ({ page }) => {
    const saved = presetState('news', 1, FROZEN_NOW);
    await seedSaveOnce(page, encodeSave(saved));
    await page.clock.setFixedTime(FROZEN_NOW - DAY);
    await gotoReady(page, URL);
    const same = async (): Promise<void> => {
      const s = await gameState(page);
      expect(s.currencies.ducats.eq(saved.currencies.ducats)).toBe(true);
      expect(s.currencies.glory.eq(saved.currencies.glory)).toBe(true);
      expect(guestsOf(s)).toEqual(guestsOf(saved));
      expect(s.time.lastSeen).toBe(saved.time.lastSeen);
    };
    const dialog = page.getByRole('dialog', { name: 'З поверненням!' });
    await expect(dialog).toContainText(/годинник/iu);
    await dialog.getByRole('button', { name: 'Забрати' }).click();
    await expect(dialog).toBeHidden();
    await same();

    await page.clock.setFixedTime(FROZEN_NOW);
    await page.reload();
    await waitReady(page);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await same();
  });
});
