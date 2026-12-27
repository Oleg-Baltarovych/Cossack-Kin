// Live weather on the scene (plan M6-13, SPEC §6.3). `@weather` (functional): the game's own weather reaches the world
// (`?weather=live`; the test build pins clear summer without it), a world opened in rain starts in rain, a change comes
// over the four seconds and not at once, winter's rain is snow, a storm flashes unless «менше руху» is on — every scene
// within the draw-call and particle budgets. `@screens`: Linux baselines `m6-weather-<look>-<hhmm>`.
import type { Page } from '@playwright/test';
import { weatherView } from '../../../src/core/scene-selectors.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { weatherAt, weatherChanges } from '../../../src/core/systems/meta-time.ts';
import { WEATHER_SHIFT } from '../../../src/render/atmosphere/config.ts';
import { flashAt, skyScene } from '../../../src/render/atmosphere/weather.ts';
import { FROZEN_NOW } from '../../../src/ui/debug/gameDebug.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { MAX_CHANGE_DRAW_CALLS, MAX_DRAW_CALLS, PARTICLE_BUDGET } from '../helpers/budgets.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, gotoReadyPaused, readStats, type WorldStats } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

/** What the game's weather of `seed` at `now` looks like (render `skyScene` with nothing pinned). */
const live = (seed: number, now: number) => {
  const s = createInitialState({ seed, now });
  return skyScene(
    { weather: null, season: null, fixedWind: null },
    { wind: 0.3, weather: { ...weatherView({ ...s, time: { ...s.time, lastSeen: now } }), windless: false } },
  );
};
const seedWhere = (ok: (seed: number) => boolean): number => {
  for (let seed = 1; seed < 5000; seed++) if (ok(seed)) return seed;
  throw new Error('no such seed');
};
/** A game whose rain is on at the frozen clock. */
const RAINY_SEED = seedWhere((seed) => live(seed, FROZEN_NOW).look === 'rain');
/** When clear weather turns to rain in the game of seed 1. */
const TURN = weatherChanges(1, FROZEN_NOW, FROZEN_NOW + 7 * 86_400_000).find(
  (t) => weatherAt(1, t) === 'rain' && weatherAt(1, t - 1) === 'clear',
);
/** Two minutes into a rainbow of seed 1's game (its first within a month). */
const BOW = (() => {
  for (const t of weatherChanges(1, FROZEN_NOW, FROZEN_NOW + 30 * 86_400_000))
    if (live(1, t).rainbowFrom === t) return t + 120_000;
  throw new Error('no rainbow in a month');
})();
/** The first strike of a pinned storm at its brightest (s of the animation clock). */
const STRIKE = (() => {
  const { draw } = skyScene({ weather: 'rain', season: 'summer', fixedWind: 'storm' }, { wind: 1 });
  for (let i = 0; i < 6000; i++) if (flashAt(draw, i / 100) >= 0.9) return i / 100;
  throw new Error('no strike in a minute');
})();

/** Runs the paused clock for `ms`, then waits for one native frame: the world is drawn at the new moment. */
async function step(page: Page, ms: number): Promise<void> {
  await page.clock.runFor(ms);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      }),
  );
}

async function within(page: Page, name: string, maxDrawCalls = MAX_DRAW_CALLS): Promise<WorldStats> {
  const s = await readStats(page);
  expect(s.drawCalls, `${name}: draw calls`).toBeGreaterThan(0);
  expect(s.drawCalls, `${name}: draw calls`).toBeLessThanOrEqual(maxDrawCalls);
  expect(s.particles, `${name}: particles`).toBeLessThanOrEqual(PARTICLE_BUDGET);
  return s;
}

/**
 * Opens the game of seed 1 under a clear sky on a paused clock, a few seconds before its rain, then sets the clock past
 * the turn and has the game look at it at once (a tap; its own tick would come at a moment that varies with the load).
 */
async function turnToRain(page: Page, query: string): Promise<void> {
  if (TURN === undefined) throw new Error('seed 1 has no rain after clear weather in a week');
  await page.clock.install({ time: TURN - 60_000 });
  await page.clock.pauseAt(TURN - 20_000);
  await gotoReadyPaused(page, `/?seed=1&weather=live&noswatch&${query}`);
  await step(page, 1000);
  expect((await readStats(page)).sky.mix.clear).toBe(1);
  await page.clock.setSystemTime(TURN + 1);
  await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'tap' }));
}

test.describe('M6-13 live weather @weather', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('the game’s rain comes over the sky in four seconds: no jump on the way', async ({ page }) => {
    await turnToRain(page, 'zone=farm&time=13:00');
    let last = 0;
    let steps = 0;
    for (let ms = 0; ms < WEATHER_SHIFT.seconds * 1000 + 500; ms += 250) {
      await step(page, 250);
      const { sky } = await within(page, `+${String(ms)} ms`);
      expect(sky.mix.rain).toBeGreaterThanOrEqual(last);
      expect(sky.mix.rain - last).toBeLessThan(0.15);
      expect(sky.mix.rain + sky.mix.clear).toBeCloseTo(1, 6);
      if (sky.mix.rain > last) steps++;
      last = sky.mix.rain;
    }
    expect(last).toBe(1);
    expect(steps).toBeGreaterThan(10);
  });

  test('the busiest scene, the suburb at night, stays near its budget through a change and is back in it after', async ({
    page,
  }) => {
    await turnToRain(page, 'zone=suburb&time=23:00&state=showcase');
    let changing = 0;
    for (let ms = 0; ms < WEATHER_SHIFT.seconds * 1000; ms += 500) {
      await step(page, 500);
      const { sky } = await within(page, `+${String(ms)} ms`, MAX_CHANGE_DRAW_CALLS);
      if (sky.mix.rain > 0 && sky.mix.rain < 1) changing++;
    }
    expect(changing).toBeGreaterThan(5);
    await step(page, 500);
    const settled = await within(page, 'settled');
    expect(settled.sky.mix.rain).toBe(1);
    // Nothing of the change stays behind: it draws as a world opened in rain does.
    await gotoReadyPaused(page, '/?seed=1&weather=rain&noswatch&zone=suburb&time=23:00&state=showcase');
    expect(settled.drawCalls).toBe((await within(page, 'opened in rain')).drawCalls);
  });

  test('a running game opened in rain has it on the first frame: nothing fades in', async ({ page }) => {
    await page.clock.install({ time: FROZEN_NOW - 1000 });
    await page.clock.pauseAt(FROZEN_NOW);
    await gotoReadyPaused(page, `/?seed=${String(RAINY_SEED)}&zone=farm&time=13:00&weather=live`);
    expect((await within(page, 'first frame')).sky.mix.rain).toBe(1);
  });

  test('a world opened in rain starts in rain; without `live` the test build is clear', async ({ page }) => {
    await gotoReady(page, `/?seed=${String(RAINY_SEED)}&freeze&zone=farm&time=13:00&weather=live`);
    expect((await within(page, 'live')).sky.mix.rain).toBe(1);
    await gotoReady(page, `/?seed=${String(RAINY_SEED)}&freeze&zone=farm&time=13:00`);
    expect((await within(page, 'pinned')).sky.mix.clear).toBe(1);
  });

  test('winter’s rain is snow, with no particles of its own', async ({ page }) => {
    await gotoReady(page, '/?seed=1&freeze=1.3&zone=farm&time=13:00&weather=rain');
    const rain = await within(page, 'rain');
    await gotoReady(page, '/?seed=1&freeze=1.3&zone=farm&time=13:00&weather=rain&season=winter');
    const snow = await within(page, 'snow');
    expect(snow.sky.mix.snow).toBe(1);
    expect(snow.particles).toBeLessThan(rain.particles);
    // Against the same winter under a clear sky: the winter land has draw calls of its own (m6-seasons.spec.ts).
    await gotoReady(page, '/?seed=1&freeze=1.3&zone=farm&time=13:00&weather=clear&season=winter');
    expect(snow.drawCalls).toBeLessThanOrEqual((await within(page, 'winter, clear')).drawCalls);
  });

  test('the flakes fall: under winter’s closed sky nothing else moves at the top of the view', async ({ page }) => {
    const top = async (seconds: number): Promise<Buffer> => {
      await gotoReady(page, `/?seed=1&ui=0&freeze=${String(seconds)}&zone=farm&time=13:00&weather=rain&season=winter`);
      return page.screenshot({ clip: { x: 0, y: 0, width: 390, height: 120 } });
    };
    const before = await top(1.3);
    expect(before.equals(await top(1.3))).toBe(true);
    expect(before.equals(await top(1.8))).toBe(false);
  });

  test('a storm flashes; under «менше руху» it does not', async ({ page }) => {
    const url = `/?seed=1&freeze=${String(STRIKE)}&zone=farm&time=23:00&weather=rain&wind=storm`;
    await gotoReady(page, url);
    expect((await within(page, 'strike')).sky.flash).toBeGreaterThan(0.8);
    await gotoReady(page, `${url}&still`);
    expect((await within(page, 'strike, still')).sky.flash).toBe(0);
  });
});

test.describe('M6-13 weather @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  const SHOTS: readonly (readonly [name: string, query: string])[] = [
    ...(['clear', 'rain', 'fog'] as const).flatMap((w) =>
      (['13:00', '23:00'] as const).map(
        (t) => [`${w}-${t.replace(':', '')}`, `seed=1&freeze=1.3&time=${t}&weather=${w}`] as const,
      ),
    ),
    ['snow-1300', 'seed=1&freeze=1.3&time=13:00&weather=rain&season=winter'],
    ['snow-2300', 'seed=1&freeze=1.3&time=23:00&weather=rain&season=winter'],
    ['storm-2300', `seed=1&freeze=${String(STRIKE)}&time=23:00&weather=rain&wind=storm`],
  ];
  for (const [name, query] of SHOTS)
    test(name, async ({ page }) => {
      await page.clock.setFixedTime(FROZEN_NOW);
      await gotoReady(page, `/?${query}&zone=farm&noswatch`);
      const { sky } = await within(page, name);
      expect(sky.flash > 0).toBe(name.startsWith('storm'));
      await expectBaseline(page, `m6-weather-${name}`);
    });

  test('the rainbow after the rain', async ({ page }) => {
    await page.clock.install({ time: BOW - 60_000 });
    await page.clock.pauseAt(BOW);
    await gotoReadyPaused(page, '/?seed=1&weather=live&zone=farm&noswatch&time=18:00');
    await step(page, 1300);
    expect((await within(page, 'rainbow')).sky.rainbow).toBe(1);
    await expectBaseline(page, 'm6-weather-rainbow-1800', { pausedClock: true });
  });

  test('the turn from clear to rain, half way', async ({ page }) => {
    await turnToRain(page, 'zone=farm&time=13:00');
    // In steps: the incoming weather is painted one layer a frame.
    for (let i = 0; i < 8; i++) await step(page, (WEATHER_SHIFT.seconds * 1000) / 16);
    const { sky } = await within(page, 'turn');
    expect(sky.mix.rain).toBeCloseTo(0.5, 1);
    await expectBaseline(page, 'm6-weather-turn-1300', { pausedClock: true });
  });
});
