// M6 budgets (plan M6-17; AC 12, 13; SPEC §12.4): (1) the busiest new scenes — winter's snowfall and autumn's leaf fall
// with the bird in the air, every zone, day and night — stay within 30 draw calls and 300 particles (each season alone
// is m6-seasons, the guests' own cost m6-guests). (2) A fresh start fetches no lazy chunk of M6; each of them is then
// fetched where it is asked for, so none has slipped into another chunk. The byte ceiling is startup.spec and
// `pnpm check:dist`.
import { PARTICLE_BUDGET, SPEC_MAX_DRAW_CALLS } from '../helpers/budgets.ts';
import { moreMenu, openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, readStats } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });
test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

/** A bird takes off at the frozen clock in the game of seed 160; 9 s on it is over the view (m6-guests). */
const BIRD = '/?seed=160&freeze=9&guests=on&noswatch&quality=high&state=showcase';
const SCENES = [
  ['snowfall', 'weather=rain&season=winter', 'magpie'],
  ['leaf fall', 'weather=clear&season=autumn', 'stork'],
] as const;

test.describe('M6-17 budgets: the new scenes', () => {
  for (const [name, query, bird] of SCENES)
    for (const zone of ['farm', 'suburb', 'sich'] as const)
      test(`${name} with the ${bird}, ${zone}: 30 draw calls, 300 particles`, async ({ page }) => {
        for (const time of ['13:00', '23:00']) {
          await gotoReady(page, `${BIRD}&${query}&zone=${zone}&time=${time}`);
          const s = await readStats(page);
          expect(s.drawCalls, time).toBeGreaterThan(0);
          expect(s.drawCalls, time).toBeLessThanOrEqual(SPEC_MAX_DRAW_CALLS);
          expect(s.particles, time).toBeGreaterThan(0);
          expect(s.particles, time).toBeLessThanOrEqual(PARTICLE_BUDGET);
          // The scene asked for is the scene counted.
          expect(await page.evaluate(() => window.__CK__?.guests.now().bird?.kind)).toBe(bird);
          if (name === 'snowfall') expect(s.sky.mix.snow).toBe(1);
        }
      });
});

/**
 * The lazy chunks M6 added: windows, views, the guests' ads and the phone's notifications. (The sources' chunks are
 * M4's: the preloaded «▶» button brings them with its lines.)
 */
const M6 = ['NewsWindow', 'Achievements', 'meta-selectors', 'GuestAds', 'localNotifications'] as const;

test.describe('M6-17 budgets: the start', () => {
  test('a new game fetches no lazy chunk of M6; each comes when it is asked for', async ({ page }) => {
    const fetched: string[] = [];
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname.replace(/^\/+/, '');
      if (path.endsWith('.js')) fetched.push(path);
    });
    const got = (name: string): boolean =>
      fetched.some((p) => new RegExp(`^assets/${name}-[\\w-]+\\.js$`, 'u').test(p));
    await gotoReady(page, '/?seed=160&freeze=9&ui=1&still&time=13:00&state=fresh&guests=on&ads=ready&notify=ask');
    // What the boot itself asks for after its first frame has come (the guests; the raid UI, later).
    await expect.poll(() => got('Guests')).toBe(true);
    await expect.poll(() => got('Raids')).toBe(true);
    await page.waitForLoadState('networkidle');
    expect(M6.filter(got)).toEqual([]);

    await openMorePage(page, 'Ще', 'Досягнення');
    await page.getByRole('button', { name: /^Назад до меню/u }).click();
    await moreMenu(page)
      .getByRole('button', { name: /^Вісті дня/u })
      .click();
    await expect.poll(() => got('NewsWindow')).toBe(true);
    await page.keyboard.press('Escape');
    await page.locator('[data-guest="bird"]').focus();
    await page.keyboard.press('Enter');
    // `localNotifications` is the native shell's alone: a web page never asks for it (the name is pinned by `check:dist`).
    await expect.poll(() => M6.filter((n) => n !== 'localNotifications' && !got(n))).toEqual([]);
  });
});
