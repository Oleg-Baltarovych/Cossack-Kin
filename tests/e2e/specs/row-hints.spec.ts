// The sheet's head and rows in the M4.5 skin (plan UI-10, SPEC §6.1 «Підказки рядків»), on the three phones: the
// buy-amount chip is one tap target in the head; «Найвигідніше» sits on exactly one farm row, the one core `bestBuy`
// names (`__CK_GAME__.bestBuy`) for the chip's mode; nothing in a row is cut on farm and Sich, uk and en, normal and
// larger text. `@screens`: the farm list at half height (uk, day) and the quiet «Найкраще» over an unaffordable price
// (full, UI-19) are Linux baselines; review shots of farm and Sich, half and full, day and night, uk and en (+ larger
// text) → reports/screens/<date>/ui10-*.png.
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expectBaseline } from '../helpers/baseline.ts';
import { MODE_CHIP, pickMode } from '../helpers/mode.ts';
import { screensDir } from '../helpers/reports.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z'));
});

const LANGS = ['uk', 'en'] as const;
const T = {
  uk: { farm: 'Хутір', sich: 'Січ', sheet: 'Шторка', max: 'Макс' },
  en: { farm: 'Farm', sich: 'Sich', sheet: 'Sheet', max: 'Max' },
} as const;
const url = (lang: string, time = '13:00', state = 'mid') =>
  `/?time=${time}&freeze&still&seed=1&state=${state}&ui=1&lang=${lang}`;

/** Rows whose words or button face are cut (wider than their box), or that reach past the screen. */
const rowProblems = (page: Page) =>
  page.locator('[role="tabpanel"]').evaluate((panel) => {
    const out: string[] = [];
    for (const li of panel.querySelectorAll<HTMLElement>('li[data-target]')) {
      if (li.getBoundingClientRect().right > innerWidth + 0.5) out.push(`wide: ${li.dataset['target'] ?? ''}`);
      // A visually hidden note (read with its button only) is clipped on purpose.
      for (const e of li.querySelectorAll<HTMLElement>('p, span, button'))
        if (
          e.closest('[data-note="hidden"]') === null &&
          e.scrollWidth > e.clientWidth + 1 &&
          getComputedStyle(e).position !== 'absolute'
        )
          out.push(`cut: ${li.dataset['target'] ?? ''} «${e.textContent}»`);
    }
    return out;
  });

/** The «Найкраще» plate's colours beside the skin's roles, and whether its row's button is disabled. */
const plateLook = (marked: Locator) =>
  marked.evaluate((li) => {
    const role = (name: string): string => {
      const probe = document.createElement('i');
      probe.style.color = `var(--ui-${name})`;
      document.body.append(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    };
    const plate = li.querySelector('[data-badge] > span');
    const button = li.querySelector('button');
    return {
      off: button?.disabled ?? false,
      bg: plate ? getComputedStyle(plate).backgroundColor : '',
      ink: plate ? getComputedStyle(plate).color : '',
      roles: { buy: role('buy'), brass: role('brass'), frame: role('frame'), heading: role('heading') },
    };
  });

/** Waits until no CSS animation or transition runs (the sheet's height tween, a tab's move). */
const still = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

async function openFull(page: Page, lang: (typeof LANGS)[number]): Promise<void> {
  await page.getByRole('button', { name: T[lang].sheet }).click();
  await expect(page.locator('section[data-state="full"]')).toBeVisible();
  await still(page);
}

async function tab(page: Page, name: string): Promise<void> {
  await page.getByRole('tab', { name }).click();
  await still(page);
}

test.describe('UI-10 sheet head and rows', () => {
  test('«Найвигідніше» is on exactly one row, the one core bestBuy names, for ×1 and ×10', async ({ page }) => {
    await gotoReady(page, url('uk'));
    await page.getByRole('tab', { name: T.uk.farm }).click();
    const chip = page.getByRole('button', { name: MODE_CHIP });
    const tap = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap')),
    );
    const box = await chip.boundingBox();
    expect(box && box.height >= tap - 1 && box.width >= tap - 1, 'the chip is one tap target').toBe(true);
    // Its tap box meets none of the quest strip's (the title's lead, «Забрати»): one press, one meaning. (The chip ends
    // the strip's action group since UI-15: the line's other buttons.)
    const strip = await page
      .getByRole('region', { name: 'Завдання' })
      .locator('[data-quest] button:not([data-mode])')
      .evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().toJSON() as DOMRect));
    for (const r of strip)
      expect(
        box && r.right <= box.x + 0.5 ? true : box ? r.left >= box.x + box.width - 0.5 : false,
        'the chip and a quest button overlap',
      ).toBe(true);
    for (const [shown, mode] of [
      ['×1', 1],
      ['×10', 10],
    ] as const) {
      await pickMode(page, shown);
      const best = await page.evaluate((m) => window.__CK_GAME__?.bestBuy(m) ?? null, mode);
      expect(best, `bestBuy(${String(mode)})`).not.toBeNull();
      const marked = page.locator('[role="tabpanel"] li[data-best]');
      await expect(marked).toHaveCount(1);
      await expect(marked).toHaveAttribute('data-building', best ?? '');
      await expect(marked).toContainText('Найвигідніше');
      // Gold only on what can be bought now (ADR 014, UI-17): a plate over a disabled price is quiet wood 0 with
      // ochre words; over a price that buys, the brass plate — never the buy gold either way.
      const look = await plateLook(marked);
      expect(look.bg, 'the plate is never the buy gold').not.toBe(look.roles.buy);
      if (look.off)
        expect([look.bg, look.ink], 'out of reach: wood 0 plate, ochre words').toEqual([
          look.roles.frame,
          look.roles.heading,
        ]);
      else expect(look.bg, 'buyable: the brass plate').toBe(look.roles.brass);
    }
    // The mid preset's ×1 best row (the mill) is out of reach: the quiet branch above ran at least once.
    await pickMode(page, '×1');
    await expect(page.locator('[role="tabpanel"] li[data-best] button')).toBeDisabled();
  });

  for (const lang of LANGS)
    for (const text of ['normal', 'large'] as const)
      test(`nothing in a row is cut: farm and Sich, ×1 and Max (${lang}, ${text} text)`, async ({ page }) => {
        await gotoReady(page, url(lang, '13:00', 'showcase'));
        if (text === 'large') {
          await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large' }));
          await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
        }
        await page.evaluate(() => document.fonts.ready);
        for (const name of [T[lang].farm, T[lang].sich]) {
          await tab(page, name);
          for (const mode of ['×1', T[lang].max]) {
            await pickMode(page, mode);
            expect(await rowProblems(page), `${name} ${mode}`).toEqual([]);
          }
        }
      });
});

async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(screensDir(), `ui10-${name}-${test.info().project.name}.png`) });
}

test.describe('UI-10 rows @screens', () => {
  for (const lang of LANGS)
    for (const time of ['13:00', '23:00'] as const)
      test(`farm and Sich, half and full (${lang}, ${time})`, async ({ page }) => {
        const key = `${lang}-${time.replace(':', '')}`;
        await gotoReady(page, url(lang, time));
        await tab(page, T[lang].farm);
        await shot(page, `farm-half-${key}`);
        if (lang === 'uk' && time === '13:00') await expectBaseline(page, 'ui10-farm-half');
        await tab(page, T[lang].sich);
        await shot(page, `sich-half-${key}`);
        await openFull(page, lang);
        await shot(page, `sich-full-${key}`);
        await tab(page, T[lang].farm);
        await shot(page, `farm-full-${key}`);
      });

  test('larger text: farm and Sich, full (uk, 13:00)', async ({ page }) => {
    await gotoReady(page, url('uk'));
    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large' }));
    await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
    await tab(page, T.uk.farm);
    await openFull(page, 'uk');
    await shot(page, 'farm-full-large');
    await tab(page, T.uk.sich);
    await shot(page, 'sich-full-large');
  });

  // UI-19 (reviewers' gap): no baseline showed the quiet «Найкраще» over a price the player cannot pay (UI-17 `bestOff`).
  // The mid preset's ×1 best row (the mill) is out of reach; at full height it is scrolled to the list's middle.
  test('«Найкраще» over an unaffordable price: the quiet plate (uk, 13:00)', async ({ page }) => {
    await gotoReady(page, url('uk'));
    await tab(page, T.uk.farm);
    await openFull(page, 'uk');
    await pickMode(page, '×1');
    const marked = page.locator('[role="tabpanel"] li[data-best]');
    await expect(marked).toHaveCount(1);
    await expect(marked.locator('button')).toBeDisabled();
    const look = await plateLook(marked);
    expect([look.off, look.bg, look.ink], 'out of reach: wood 0 plate, ochre words').toEqual([
      true,
      look.roles.frame,
      look.roles.heading,
    ]);
    await marked.evaluate((li) => {
      li.scrollIntoView({ block: 'center' });
    });
    await still(page);
    await expectBaseline(page, 'ui19-farm-best-off');
  });
});
