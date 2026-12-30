// M8 surfaces for assistive tech (plan M8-18; AC 11 «стан не лише кольором», plan M8-08 «a11y»): the shop, the calendar,
// «Щоденні»/«Тижневі», the return window's «▶» and the order status lines have names and roles, a focus order that
// follows the page, the keyboard ring, and live regions that were mounted BEFORE their text (an inserted region is not
// announced). The same method as m45-a11y.spec (focus ring) and the M8-08/M8-12 unit tests (always-mounted statuses);
// contrast is measured in tests/unit/ui/theme.test.ts, tap size and clipping in daily-ads.spec / shop.spec.
import type { Locator, Page } from '@playwright/test';
import { ADS } from '../../../src/content/monetization.ts';
import { openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });
test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

const memory = (state: string, ads: string, store = 'off') =>
  `/?seed=1&state=${state}&ads=${ads}&store=${store}&freeze&ui=1&still&time=13:00`;

/** The accessible name a button is announced with (`aria-label`, else its text). */
const nameOf = (b: Locator): Promise<string> =>
  b.evaluate((e) => (e.getAttribute('aria-label') ?? e.textContent).trim());

/** Every button of `root` has a name; returns the names. */
async function expectNamedButtons(root: Locator): Promise<string[]> {
  const names = await root
    .getByRole('button')
    .evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? e.textContent).trim()));
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((n) => n === '')).toEqual([]);
  return names;
}

/** What `target` wears when keyboard-focused (a key press first: script focus after a tap is not `:focus-visible`). */
async function ring(page: Page, target: Locator, role: string) {
  await page.keyboard.press('Shift');
  await target.focus();
  return target.evaluate((e, r) => {
    const css = getComputedStyle(e);
    const probe = document.createElement('span');
    probe.style.color = `var(--ui-${r})`;
    document.body.append(probe);
    const focus = getComputedStyle(probe).color;
    probe.remove();
    const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px'));
    return { style: css.outlineStyle, width: parseFloat(css.outlineWidth), colour: css.outlineColor, focus, px };
  }, role);
}

/** The keyboard ring in `role`'s colour: `focus`, or a filled button's own words (its ring is drawn inside it). */
async function expectRing(page: Page, what: string, target: Locator, role = 'focus'): Promise<void> {
  const r = await ring(page, target, role);
  expect(r.style, `${what}: outline style`).toBe('solid');
  expect(r.width, `${what}: outline width`).toBeGreaterThanOrEqual(2 * r.px - 0.01);
  expect(r.colour, `${what}: outline colour = --ui-${role}`).toBe(r.focus);
}

/** Marks the element so a later check knows it is the same node (a live region must not be re-created). */
const mark = (l: Locator, tag: string): Promise<void> =>
  l.evaluate((e, t) => {
    e.setAttribute('data-e2e-mark', t);
  }, tag);

/** The accessible description a control points at with `aria-describedby`. */
const describedBy = (b: Locator): Promise<string> =>
  b.evaluate((e) =>
    (e.getAttribute('aria-describedby')?.split(' ') ?? [])
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim(),
  );

test.describe('M8-18 a11y: calendar', () => {
  test('a named region, seven labelled days that say their state in words, a focus order that follows the page', async ({
    page,
  }) => {
    await gotoReady(page, memory('daily', 'ready'));
    const cal = await openMorePage(page, 'Ще', 'Календар');
    const days = cal.getByRole('list', { name: 'Сім днів' });
    await expect(days.getByRole('listitem')).toHaveCount(7);
    // Each cell's words for readers are its visually hidden span (an `aria-label` on a list item is not read, M8-19).
    const labels = await days
      .getByRole('listitem')
      .evaluateAll((els) => els.map((e) => e.querySelector('span')?.textContent ?? ''));
    // «День N: N писанок. Забрано / Сьогодні / …»: every cell has day + reward, claimed and today say it in words.
    for (const [k, label] of labels.entries())
      expect(label, `day ${String(k + 1)}`).toMatch(new RegExp(`^День ${String(k + 1)}: `, 'u'));
    expect(labels.filter((l) => l.includes('Забрано')).length).toBeGreaterThan(0);
    expect(labels.filter((l) => l.includes('Сьогодні'))).toHaveLength(1);

    const names = await expectNamedButtons(cal);
    expect(names.some((n) => n.startsWith('Забрати нагороду дня'))).toBe(true);
    // Label in name: the ad's name starts with its visible words («▶ ×2» → «×2: реклама, …»).
    expect(names.some((n) => n.startsWith('×2: реклама'))).toBe(true);

    // Tab walks «‹ Назад» → the claim → «▶ ×2», in the page's order.
    await page.getByRole('button', { name: /^Назад до меню/u }).focus();
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Tab');
      seen.push(
        await page.evaluate(
          () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '',
        ),
      );
    }
    const claim = seen.findIndex((n) => n.startsWith('Забрати нагороду дня'));
    const ad = seen.findIndex((n) => n.startsWith('×2: реклама'));
    expect(claim, `Tab order ${seen.join(' | ')}`).toBeGreaterThanOrEqual(0);
    expect(ad).toBeGreaterThan(claim);
  });

  test('the new controls wear the keyboard ring: claim, «▶», the shop’s buy, a reroll', async ({ page }) => {
    await gotoReady(page, memory('daily', 'ready', 'ok'));
    const cal = await openMorePage(page, 'Ще', 'Календар');
    await expectRing(page, 'calendar claim', cal.getByRole('button', { name: /^Забрати нагороду дня/u }), 'buy-text');
    await expectRing(page, 'calendar ▶', cal.locator('[data-ad="calendarDouble"]'), 'name');
    await page.getByRole('button', { name: /^Назад до меню/u }).click();
    const shop = await openMorePage(page, 'Ще', 'Крамниця');
    await expectRing(page, 'gift ▶', shop.locator('[data-ad="gift"]'), 'name');
    await expect(shop.locator('[data-product]').first()).toBeVisible();
    await expectRing(page, 'buy', shop.locator('[data-product] [data-buy]').first(), 'buy-text');
  });

  test('a claim is said in a live region that was already mounted', async ({ page }) => {
    await gotoReady(page, memory('daily', 'off'));
    const cal = await openMorePage(page, 'Ще', 'Календар');
    const statuses = cal.getByRole('status');
    await expect(statuses).not.toHaveCount(0);
    const before = await statuses.evaluateAll((els) => els.map((e) => e.textContent));
    expect(before.every((t) => t.trim() === '')).toBe(true);
    await cal.getByRole('button', { name: /^Забрати нагороду дня/u }).click();
    await expect
      .poll(async () =>
        (await statuses.evaluateAll((els) => els.map((e) => e.textContent.trim()))).some((t) => t !== ''),
      )
      .toBe(true);
  });
});

test.describe('M8-18 a11y: quests page', () => {
  test('«Щоденні» and «Тижневі» are named regions; every line names its action; a failure is a status', async ({
    page,
  }) => {
    await gotoReady(page, memory('daily', 'fail'));
    await openMorePage(page, 'Ще', 'Завдання');
    const quests = page.locator('[data-page="quests"]');
    await expect(quests.getByRole('region', { name: 'Щоденні' })).toBeVisible();
    await expect(quests.getByRole('region', { name: 'Тижневі' })).toBeVisible();
    const names = await expectNamedButtons(quests.locator('[data-daily]'));
    // A claim says WHICH quest and WHAT it pays, a reroll which quest it swaps.
    expect(names.some((n) => /^Забрати нагороду за «.+»: /u.test(n))).toBe(true);
    expect(names.some((n) => /^Інше: реклама, інше завдання замість «.+»/u.test(n))).toBe(true);

    // The ad fails: the always-mounted status next to the button says it, the button points at the same words.
    const line = quests
      .locator('[data-set^="daily."]')
      .filter({ has: page.locator('[data-ad="dailyReroll"]') })
      .first();
    const reroll = line.locator('[data-ad="dailyReroll"]');
    const status = line.getByRole('status');
    await expect(status).toHaveCount(1);
    await expect(status).toHaveText('');
    await mark(status, 'said');
    await reroll.click();
    await expect(line.locator('[data-e2e-mark="said"]')).toHaveText('Реклама недоступна, спробуй пізніше');
    expect(await describedBy(reroll)).toBe('Реклама недоступна, спробуй пізніше');
  });
});

test.describe('M8-18 a11y: return window', () => {
  test('the dialog is named and focuses itself; Tab stays inside and reaches «▶ ×2» and «Забрати»', async ({
    page,
  }) => {
    await gotoReady(page, memory('return2', 'ready'));
    const dialog = page.getByRole('dialog', { name: 'З поверненням!' });
    await expect(dialog).toBeVisible();
    await expect
      .poll(() => dialog.evaluate((e) => e === document.activeElement || e.contains(document.activeElement)))
      .toBe(true);
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(
        await dialog.evaluate((e) => e.contains(document.activeElement)),
        `Tab ${String(i + 1)} stays inside`,
      ).toBe(true);
      seen.add(
        await page.evaluate(
          () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '',
        ),
      );
    }
    expect([...seen].some((n) => n === '×2: реклама, подвоїти дохід за час відсутності')).toBe(true);
    expect([...seen].some((n) => n === 'Забрати')).toBe(true);
    await expectRing(page, 'return ▶', dialog.locator('[data-ad="return"]'), 'name');
  });

  test('«Без реклами»: the one claim says ×2 in its name, no «▶» remains', async ({ page }) => {
    await gotoReady(page, memory('return2', 'noads'));
    const dialog = page.getByRole('dialog', { name: 'З поверненням!' });
    const names = await expectNamedButtons(dialog);
    expect(names).toContain('Забрати ×2');
    expect(names.filter((n) => n.includes('▶') || n.startsWith('Переглянути'))).toEqual([]);
  });
});

test.describe('M8-18 a11y: shop', () => {
  test('a named region; the order status is mounted before it speaks and the button points at it (pending)', async ({
    page,
  }) => {
    await gotoReady(page, memory('daily', 'ready', 'pending'));
    const shop = await openMorePage(page, 'Ще', 'Крамниця');
    await expect(shop.locator('[data-product]').first()).toBeVisible();
    await expectNamedButtons(shop);
    const card = shop.locator('[data-product="basketS"]');
    const buy = card.locator('[data-buy]');
    // Name = what and for how much, never only the price.
    expect(await nameOf(buy)).toMatch(/^Купити: Кошик писанок, .+/u);
    const status = card.getByRole('status');
    await expect(status).toHaveCount(1);
    await expect(status).toHaveText('');
    await mark(status, 'order');
    await buy.click();
    await expect(card.locator('[data-e2e-mark="order"]')).toContainText('Очікує оплати');
    // Disabled, and why — in words, through aria-describedby.
    await expect(buy).toBeDisabled();
    expect(await describedBy(buy)).toContain('Очікує оплати');
  });

  test('the page’s status line (the page-wide read-out) exists before a purchase and speaks the result', async ({
    page,
  }) => {
    await gotoReady(page, memory('daily', 'ready', 'ok'));
    const shop = await openMorePage(page, 'Ще', 'Крамниця');
    await expect(shop.locator('[data-product]').first()).toBeVisible();
    const said = shop.locator('[data-said]');
    await expect(said).toHaveAttribute('role', 'status');
    await expect(said).toHaveText('');
    await mark(said, 'shop');
    await shop.locator('[data-buy="basketS"]').click();
    await expect(shop.locator('[data-e2e-mark="shop"]')).toContainText('Куплено: Кошик писанок');
  });

  test('«Дарунок»: spent, it stays as a disabled button whose reason is words with a countdown', async ({ page }) => {
    await gotoReady(page, memory('daily', 'ready'));
    const shop = await openMorePage(page, 'Ще', 'Крамниця');
    const gift = shop.locator('[data-ad="gift"]');
    await expect(shop.locator('[data-gift]')).toHaveAttribute('aria-labelledby', /.+/u);
    await gift.click();
    await expect(gift).toBeDisabled();
    // Cooldown or limit — either way a sentence, not a colour. The gift's own wait is 2 h (`cooldownSec`).
    expect(await describedBy(gift)).toMatch(/\d|Ліміт вичерпано/u);
    expect(ADS.placements.gift.reward.cooldownSec).toBeGreaterThan(0);
  });
});
