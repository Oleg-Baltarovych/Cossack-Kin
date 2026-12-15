// The shop and the fair on the scene (plan M8-14): `state=festive` (every cosmetic of the land worn, the fair day on,
// squads 1–2 back, squad 3 hurried on the road) and `state=starter` (the starter pack only), in both lands. Every
// frame within the draw-call and particle budgets; the hurried squad comes back at the hurried time, not the tier's.
// `@screens`: Linux baselines `m8-<state>-<land>-<zone>-<hhmm>` at 13:00 and 23:00 (frozen world, `?noswatch`).
import type { Page } from '@playwright/test';
import { expectBaseline } from '../helpers/baseline.ts';
import { MAX_DRAW_CALLS, PARTICLE_BUDGET } from '../helpers/budgets.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, gotoReadyPaused, readStats, type WorldStats } from '../helpers/world.ts';
import { AGENT_BUDGET } from '../../../src/content/agents.ts';
// Type-only: the window.__CK_GAME__ declaration.
import type {} from '../../../src/ui/debug/gameDebug.ts';

test.use({ timezoneId: 'UTC' });

const LANDS = ['khortytsia', 'velykyi-luh'] as const;
const ZONES = ['farm', 'suburb', 'sich'] as const;
const TIMES = ['13:00', '23:00'] as const;

const url = (state: string, land: string, zone: string, time: string): string =>
  `/?seed=1&freeze&noswatch&state=${state}&land=${land}&zone=${zone}&time=${time}`;

/** Runs the paused clock for `ms`, then waits for one native frame: the world is drawn at the new moment (as raid-squad). */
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

async function within(page: Page, name: string): Promise<WorldStats> {
  const s = await readStats(page);
  expect(s.drawCalls, `${name}: draw calls`).toBeGreaterThan(0);
  expect(s.drawCalls, `${name}: draw calls`).toBeLessThanOrEqual(MAX_DRAW_CALLS);
  expect(s.particles, `${name}: particles`).toBeLessThanOrEqual(PARTICLE_BUDGET);
  return s;
}

test.describe('M8-14 festive scene', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('state=festive in both lands: every zone by day and night within budget, squad 3 on the road', async ({
    page,
  }) => {
    for (const land of LANDS)
      for (const zone of ZONES)
        for (const time of TIMES) {
          await gotoReady(page, url('festive', land, zone, time));
          const s = await within(page, `${land} ${zone} ${time}`);
          expect(s.squads).toEqual(['home', 'home', 'away']);
        }
  });

  test('the hurried squad 3 comes back at its hurried time, three squads within budget', async ({ page }) => {
    const t0 = new Date('2026-06-01T10:00:00Z').getTime();
    await page.clock.install({ time: t0 });
    await page.clock.pauseAt(t0 + 60_000);
    await gotoReadyPaused(page, '/?seed=1&time=13:00&zone=sich&state=festive');
    await step(page, 48);
    const back = await page.evaluate(() => {
      const s = JSON.parse(window.__CK_GAME__?.state() ?? 'null') as {
        raids: { slots: { kind: string; raid?: { startedAt: number; returnAt: number } }[] };
      };
      const r = s.raids.slots[2]?.raid;
      return { startedAt: r?.startedAt ?? 0, returnAt: r?.returnAt ?? 0, now: Date.now() };
    });
    // Hurried: due back well before the 5-minute tier would bring it.
    expect(back.returnAt - back.startedAt).toBeLessThan(300_000);
    expect((await within(page, 'loaded')).squads[2]).toBe('away');
    // A second before the hurried return it is still away; then it comes in through the gate.
    await step(page, Math.max(0, back.returnAt - back.now - 1000));
    expect((await readStats(page)).squads[2]).toBe('away');
    let phase = 'away';
    for (let ms = 0; ms <= 10_000 && phase === 'away'; ms += 500) {
      await step(page, 500);
      phase = (await readStats(page)).squads[2] ?? 'none';
    }
    expect(phase).not.toBe('away');
    for (let ms = 0; ms < 20_000; ms += 2000) {
      await step(page, 2000);
      const s = await within(page, `return +${String(ms)} ms`);
      expect(s.agents.cossack).toBeLessThanOrEqual(AGENT_BUDGET.cossack);
    }
  });
});

test.describe('M8-14 festive scene @screens', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z').getTime());
  });

  for (const land of LANDS)
    for (const zone of ZONES)
      for (const time of TIMES)
        test(`festive ${land} ${zone} ${time}`, async ({ page }) => {
          await gotoReady(page, url('festive', land, zone, time));
          await within(page, `${land} ${zone} ${time}`);
          await expectBaseline(page, `m8-festive-${land}-${zone}-${time.replace(':', '')}`);
        });

  for (const time of TIMES)
    test(`starter velykyi-luh sich ${time}`, async ({ page }) => {
      await gotoReady(page, url('starter', 'velykyi-luh', 'sich', time));
      await within(page, `starter ${time}`);
      await expectBaseline(page, `m8-starter-velykyi-luh-sich-${time.replace(':', '')}`);
    });
});
