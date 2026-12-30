// The seasons on the scene (plan M6-14, SPEC §6.3, ADR 028). `@seasons` (functional): clear summer asks for no season
// sheet, the others for their land's and stay in the budgets, a sheet that does not come leaves summer, a running world turns
// to winter at the local midnight. `@screens`: Linux baselines `m6-<season>-<land>-<zone>-<hhmm>`.
import type { Page } from '@playwright/test';
import { decodePng } from '../../../tools/lib/png.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { MAX_DRAW_CALLS, PARTICLE_BUDGET } from '../helpers/budgets.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, gotoReadyPaused, readStats, type WorldStats } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

/** A Monday, 00:00 where the player lives (UTC here), when the week of winter follows autumn's (ADR 031). */
const WINTER_COMES = Date.UTC(2026, 10, 30);
/** The Monday autumn came, a week before. */
const SUMMER_ENDS = Date.UTC(2026, 10, 23);
/** The Monday of the next summer: after winter's week and spring's. */
const SUMMER_COMES = Date.UTC(2026, 11, 14);
const SEASON_SHEET = /\/atlases\/[a-z-]+-(?:winter|autumn|spring)\.(?:json|png)$/;
const FARM = 'seed=1&freeze=1.3&noswatch&weather=clear&zone=farm&time=13:00';

/** Season sheets this page asks the server for, from now on. */
function seasonRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    const { pathname } = new URL(r.url());
    if (SEASON_SHEET.test(pathname)) seen.push(pathname.split('/').at(-1) ?? '');
  });
  return seen;
}
/** Season sheets the world holds. */
const held = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window.__CK__?.atlases() ?? []).filter((url) => /-(?:winter|autumn|spring)\./.test(url)));

/** Share of the ground (the lower half of the view) that is green. */
async function greenShare(page: Page): Promise<number> {
  const { data, width, height } = decodePng(await page.screenshot());
  let green = 0;
  let all = 0;
  for (let i = Math.floor(height / 2) * width * 4; i < data.length; i += 4 * 7) {
    const [r = 0, g = 0, b = 0] = data.subarray(i, i + 3);
    all++;
    if (g > r && g > b + 24) green++;
  }
  return green / all;
}

async function within(page: Page, name: string): Promise<WorldStats> {
  const s = await readStats(page);
  expect(s.drawCalls, `${name}: draw calls`).toBeGreaterThan(0);
  expect(s.drawCalls, `${name}: draw calls`).toBeLessThanOrEqual(MAX_DRAW_CALLS);
  expect(s.particles, `${name}: particles`).toBeLessThanOrEqual(PARTICLE_BUDGET);
  return s;
}

test.describe('M6-14 seasons @seasons', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('autumn and spring ask for their own land’s sheets and dress the ground', async ({ page }) => {
    const ground = async (): Promise<Uint8Array> => {
      const { data, width, height } = decodePng(await page.screenshot());
      return data.subarray(Math.floor((height * 2) / 3) * width * 4);
    };
    await gotoReady(page, `/?${FARM}`);
    const summer = await ground();
    const asked = seasonRequests(page);
    for (const season of ['autumn', 'spring'] as const) {
      await gotoReady(page, `/?${FARM}&season=${season}`);
      expect(asked.filter((f) => f.endsWith('.json'))).toEqual([`khortytsia-${season}.json`]);
      expect(await held(page)).toHaveLength(1);
      const now = await ground();
      let turned = 0;
      for (let i = 0; i < now.length; i += 4) if (now[i] !== summer[i] || now[i + 1] !== summer[i + 1]) turned++;
      // The tufts, the dry streaks, the steppe's green tussocks: a part of the ground, never all of it.
      expect(turned / (now.length / 4), season).toBeGreaterThan(0.02);
      expect(turned / (now.length / 4), season).toBeLessThan(0.6);
      asked.length = 0;
      await gotoReady(page, `/?${FARM}&season=${season}&state=luh`);
      expect(asked.filter((f) => f.endsWith('.json')).sort()).toEqual([
        `khortytsia-${season}.json`,
        `velykyi-luh-${season}.json`,
      ]);
      asked.length = 0;
    }
  });

  test('autumn leaves fall in the live scene, not in the rain nor under «менше руху»', async ({ page }) => {
    // Spring is the same scene without leaves (no fireflies in either).
    const particles = async (season: 'autumn' | 'spring', query: string): Promise<number> => {
      await gotoReady(page, `/?seed=1&freeze=20&noswatch&zone=farm&time=13:00&quality=high&season=${season}&${query}`);
      return (await within(page, `${season} ${query}`)).particles;
    };
    expect((await particles('autumn', 'weather=clear')) - (await particles('spring', 'weather=clear'))).toBe(40);
    for (const q of ['weather=rain', 'weather=clear&still'])
      expect(await particles('autumn', q), q).toBe(await particles('spring', q));
  });

  test('clear summer asks for no season sheet; winter for its own land’s', async ({ page }) => {
    const asked = seasonRequests(page);
    await gotoReady(page, `/?${FARM}`);
    expect(await greenShare(page)).toBeGreaterThan(0.3);
    expect(asked).toEqual([]);
    await gotoReady(page, `/?${FARM}&season=winter`);
    expect([...asked].sort()).toEqual(['khortytsia-winter.json', 'khortytsia-winter.png']);
    expect(await greenShare(page)).toBeLessThan(0.02);
    asked.length = 0;
    await gotoReady(page, `/?${FARM}&season=winter&state=luh`);
    expect(asked.filter((f) => f.endsWith('.json')).sort()).toEqual([
      'khortytsia-winter.json',
      'velykyi-luh-winter.json',
    ]);
  });

  for (const [land, state] of [
    ['land 1', 'showcase'],
    ['land 2', 'luh'],
  ] as const)
    for (const zone of ['farm', 'suburb', 'sich'] as const)
      test(`${land}, ${zone}: no season costs more than two draw calls over summer, all stay in the budgets`, async ({
        page,
      }) => {
        for (const time of ['13:00', '23:00']) {
          const url = `/?seed=1&freeze=1.3&noswatch&weather=clear&state=${state}&zone=${zone}&time=${time}`;
          await gotoReady(page, url);
          const summer = await within(page, `summer ${time}`);
          for (const season of ['autumn', 'winter', 'spring'] as const) {
            await gotoReady(page, `${url}&season=${season}`);
            const s = await within(page, `${season} ${time}`);
            expect(s.drawCalls, `${season} ${time}`).toBeLessThanOrEqual(summer.drawCalls + 2);
          }
        }
      });

  test('a winter sheet that does not come leaves the summer look, not an error', async ({ page }) => {
    await gotoReady(page, `/?${FARM}&state=luh`);
    const summer = await greenShare(page);
    // One of land 2's two: the other came, and must not dress half the scene.
    await page.route('**/atlases/velykyi-luh-winter.json', (route) => route.abort());
    await gotoReady(page, `/?${FARM}&state=luh&season=winter`);
    expect(await held(page)).toEqual([]);
    expect(await greenShare(page)).toBeCloseTo(summer, 1);
  });

  test('a running world turns to winter at the local midnight, once its sheet is here', async ({ page }) => {
    await page.clock.install({ time: WINTER_COMES - 60_000 });
    await page.clock.pauseAt(WINTER_COMES - 20_000);
    await gotoReadyPaused(page, '/?seed=1&season=live&weather=clear&noswatch&zone=farm&time=13:00');
    expect(await held(page)).toEqual([expect.stringContaining('khortytsia-autumn')]);
    expect(await greenShare(page)).toBeGreaterThan(0.3);
    await page.clock.setSystemTime(WINTER_COMES + 1);
    await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'tap' }));
    await expect
      .poll(async () => {
        await page.clock.runFor(50);
        return greenShare(page);
      })
      .toBeLessThan(0.02);
    expect(await held(page)).toEqual([expect.stringContaining('khortytsia-winter')]);
    await within(page, 'after the turn');
  });

  test('winter’s golden hour has its own light: it comes with the season at midnight, goes with it, and may fail', async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/luts/')) asked.push(new URL(r.url()).pathname.split('/').at(-1) ?? '');
    });
    const url = '/?seed=1&season=live&weather=clear&noswatch&still&zone=farm&time=19:30';
    /** Mean blue less mean red of the ground (the lower third of the view). */
    const coolness = async (): Promise<number> => {
      const { data, width, height } = decodePng(await page.screenshot());
      let sum = 0;
      let n = 0;
      for (let i = Math.floor((height * 2) / 3) * width * 4; i < data.length; i += 4 * 7, n++) {
        sum += (data[i + 2] ?? 0) - (data[i] ?? 0);
      }
      return sum / n;
    };
    const turn = async (to: number): Promise<void> => {
      await page.clock.setSystemTime(to);
      await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'tap' }));
    };
    const settled = (): Promise<number> => page.clock.runFor(50).then(coolness);
    // From summer, whose light it is compared with.
    await page.clock.install({ time: SUMMER_ENDS - 60_000 });
    await page.clock.pauseAt(SUMMER_ENDS - 20_000);
    await gotoReadyPaused(page, url);
    const summer = await coolness();
    expect(asked).not.toContain('1930-winter.png');
    await turn(WINTER_COMES + 1);
    await expect.poll(() => held(page).then((h) => h.length)).toBe(1);
    await expect.poll(settled).toBeGreaterThan(-20);
    expect(asked).toContain('1930-winter.png');
    await turn(SUMMER_COMES + 1);
    await expect.poll(settled).toBeCloseTo(summer, 0);

    await page.route('**/luts/1930-winter.png', (route) => route.abort());
    await turn(WINTER_COMES + 1);
    await gotoReadyPaused(page, url);
    expect(await held(page)).toHaveLength(1);
    expect(await coolness()).toBeLessThan(-20);
  });
});

test.describe('M6-14 seasons @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  const SHOTS: readonly (readonly [name: string, query: string])[] = [
    ...(['farm', 'suburb', 'sich'] as const).flatMap((zone) =>
      (['13:00', '23:00'] as const).map(
        (t) => [`khortytsia-${zone}-${t.replace(':', '')}`, `zone=${zone}&time=${t}`] as const,
      ),
    ),
    ['khortytsia-farm-1930', 'zone=farm&time=19:30'],
    ['luh-farm-1300', 'zone=farm&time=13:00&state=luh'],
    ['luh-suburb-2300', 'zone=suburb&time=23:00&state=luh'],
  ];
  /** The mild seasons change less: the farm by day and night, the suburb's cherry, one of land 2. */
  const MILD = ['khortytsia-farm-1300', 'khortytsia-farm-2300', 'khortytsia-suburb-1300', 'luh-farm-1300'];
  const all = [
    ...SHOTS.map(([name, query]) => ['winter', name, query] as const),
    ...(['autumn', 'spring'] as const).flatMap((season) =>
      SHOTS.filter(([name]) => MILD.includes(name)).map(([name, query]) => [season, name, query] as const),
    ),
  ];
  for (const [season, name, query] of all)
    test(`${season} ${name}`, async ({ page }) => {
      await gotoReady(page, `/?seed=1&freeze=1.3&still&noswatch&weather=clear&season=${season}&${query}`);
      await within(page, name);
      await expectBaseline(page, `m6-${season}-${name}`);
    });
});
