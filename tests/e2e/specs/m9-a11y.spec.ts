// The game without a finger on the canvas (plan M9-08, M9 AC 3): a new game played to its first raid through the
// accessibility tree alone — every control found by its role and name and pressed with the keyboard, as TalkBack finds
// and presses it — and the closer view by a button (WCAG 2.5.1). TalkBack itself: a phone check of the owner's.
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { gameState } from '../helpers/gameState.ts';
import { screensDir } from '../helpers/reports.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, readStats, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

const T0 = new Date('2026-06-01T10:00:00Z').getTime();
const T = {
  uk: {
    skip: 'Пропустити',
    ground: 'Тапнути по землі хутора',
    closer: 'Ближчий вигляд',
    farm: 'Хутір',
    sich: 'Січ',
    claim: /^Забрати/,
    field: /^Купити .*«Пшеничне поле»/,
    garden: /^Купити .*«Город»/,
    hire: /^Найняти \d+ козак/,
    choose: 'Обрати похід',
    map: /^Мапа походів/,
    send: /^Вирушити: /,
  },
  en: {
    skip: 'Skip',
    ground: 'Tap the khutir’s ground',
    closer: 'Closer view',
    farm: 'Farm',
    sich: 'Sich',
    claim: /^Claim/,
    field: /^Buy .*Wheat field/,
    garden: /^Buy .*garden/,
    hire: /^Hire \d+ Cossack/,
    choose: 'Choose a raid',
    map: /^Raid map/,
    send: /^Set off: /,
  },
} as const;

/** Presses a control the way a reader's user does: it is in the tree, takes the focus, and answers a key. */
async function press(control: Locator): Promise<void> {
  await control.focus();
  await expect(control).toBeFocused();
  await control.press('Enter');
}

const seen = async (page: Page) => {
  const s = await gameState(page);
  const { levels } = s.village;
  if (!('field' in levels)) throw new Error('not on land 1');
  return {
    field: levels.field,
    garden: levels.garden,
    men: s.army.infantry,
    sent: s.raids.slots.some((r) => r.kind !== 'idle'),
  };
};

for (const lang of ['uk', 'en'] as const)
  test(`a new game to its first raid by names and keys alone (${lang})`, async ({ page }) => {
    const t = T[lang];
    const button = (name: string | RegExp) => page.getByRole('button', { name });
    await page.clock.install({ time: T0 });
    await page.goto(`/?time=13:00&seed=1&ui=1&still&state=fresh&lang=${lang}`);
    await waitReady(page);
    await press(button(t.skip));

    /** Taps the ground and lets time pass until the control can be pressed, then presses it. */
    const earnAndPress = async (name: RegExp): Promise<void> => {
      await expect(async () => {
        await press(button(t.ground));
        await page.clock.fastForward(20_000);
        await expect(button(name).first()).toBeEnabled({ timeout: 200 });
        await expect(button(name).first()).not.toHaveAttribute('aria-disabled', 'true', { timeout: 200 });
      }).toPass({ intervals: [50] });
      await press(button(name).first());
    };
    await earnAndPress(t.field);
    await expect.poll(async () => (await seen(page)).field).toBeGreaterThan(0);
    await press(button(t.claim).first());
    // Ten men's food is ten garden levels' or fewer: bought until the hire row lets the first one in.
    await earnAndPress(t.garden);
    await expect.poll(async () => (await seen(page)).garden).toBeGreaterThan(0);
    await press(button(t.claim).first());
    for (let i = 0; i < 12 && (await seen(page)).men === 0; i++) {
      await press(page.getByRole('tab', { name: t.sich }));
      const hire = button(t.hire).first();
      if ((await hire.count()) > 0 && (await hire.isEnabled())) {
        await press(hire);
      } else {
        await press(page.getByRole('tab', { name: t.farm }));
        await earnAndPress(t.garden);
      }
    }
    await expect.poll(async () => (await seen(page)).men).toBeGreaterThan(0);
    await press(page.getByRole('tab', { name: t.sich }));
    await press(button(t.choose).first());
    const map = page.getByRole('dialog', { name: t.map });
    await expect(map).toBeVisible();
    await press(map.getByRole('button', { name: t.send }));
    await expect.poll(async () => (await seen(page)).sent).toBe(true);
  });

test('a tap on the ground by its button: the same ducats, said aloud; the keyboard sees the button', async ({
  page,
}) => {
  await gotoReady(page, '/?time=13:00&freeze&seed=1&state=mid&ui=1&lang=uk');
  const ground = page.getByRole('button', { name: T.uk.ground });
  expect((await ground.boundingBox())?.height).toBeLessThanOrEqual(1);
  const { taps } = (await gameState(page)).stats;
  await press(ground);
  await expect(page.getByRole('status').filter({ hasText: /^Дукати: \+\d/ })).toHaveCount(1);
  expect((await gameState(page)).stats.taps).toBe(taps + 1);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(ground).toBeFocused();
  expect((await ground.boundingBox())?.height).toBeGreaterThanOrEqual(44);
});

test('the closer view by a button: there and back, over a half and a folded sheet', async ({ page }, info) => {
  const shot = async (name: string): Promise<void> => {
    const file = `m908-${name}-${info.project.name.replace('@', '-')}.png`;
    await page.screenshot({ path: join(screensDir(), file) });
  };
  await gotoReady(page, '/?time=13:00&seed=1&state=mid&ui=1&still&lang=uk&wind=calm');
  const zoom = page.getByRole('button', { name: T.uk.closer });
  const level = async () => (await readStats(page)).zoom;
  await expect(zoom).toHaveAttribute('aria-pressed', 'false');
  await shot('normal');
  await zoom.click();
  await expect(zoom).toHaveAttribute('aria-pressed', 'true');
  expect(await level()).toBe(1);
  await shot('closer');
  await zoom.click();
  await expect.poll(level).toBe(0);
  await page.getByRole('button', { name: 'Згорнути' }).click();
  await expect(zoom).toBeVisible();
  await shot('folded');
  // The full sheet leaves no world to look at.
  await page.getByRole('button', { name: 'Шторка' }).click();
  await page.getByRole('button', { name: 'Шторка' }).click();
  await expect(page.locator('section[data-state="full"]')).toBeVisible();
  await expect(zoom).toHaveCount(0);
});
