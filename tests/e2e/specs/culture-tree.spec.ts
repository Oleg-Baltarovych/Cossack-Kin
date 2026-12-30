// The culture tree and the node card (plan M4-13, SPEC §10.3): a tap on a node opens its sticky card, «Вивчити» learns
// one rank, a node whose prerequisites are missing refuses with the reason in the button's description (and the reason
// moves on to glory once they are met); the arrows move focus along the tree and Enter/Space open and close the card.
// Every node and the card stay whole (tap targets, no clipped words) on every phone, uk + en, and with larger text at
// 360. @screens: the full sheet scrolled to the tree with a card open, by day and evening, uk + en →
// reports/screens/<date>/m4-13-<name>-<project>.png. `state=culture`: both roots learned, row 2 open, row 3 waiting.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { screensDir } from '../helpers/reports.ts';
import { gotoReady } from '../helpers/world.ts';
import { ROUND_SLACK_PX } from '../../../src/ui/scrollNearest.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z'));
});

const LANGS = ['uk', 'en'] as const;
type Lang = (typeof LANGS)[number];
const url = (lang: Lang, time = '13:00', still = false) =>
  `/?time=${time}&freeze&seed=1&state=culture&ui=1&lang=${lang}${still ? '&still' : ''}`;
const T = {
  uk: { culture: 'Культура', full: 'Шторка', branches: 'Гілки культури', learn: /^Вивчити/ },
  en: { culture: 'Culture', full: 'Sheet', branches: 'Culture branches', learn: /^Learn/ },
} as const;

/** The «Культура» tab with the sheet full screen (a half sheet's lower rows hang at «stable» on a click). */
async function openTree(page: Page, lang: Lang, time?: string, still = false): Promise<void> {
  await gotoReady(page, url(lang, time, still));
  await page.getByRole('tab', { name: T[lang].culture }).click();
  await page.getByRole('button', { name: T[lang].full }).click();
  await expect(page.locator('section[data-state="full"]')).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

const node = (page: Page, id: string) => page.locator(`[data-node="${id}"]`);
const card = (page: Page) => page.locator('[data-card]');

/** Layout problems of the tree and the open card: a button under a tap target, words cut or past the screen edge. */
const treeProblems = (page: Page) =>
  page.evaluate(() => {
    const tap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
    const out: string[] = [];
    const boxes = [...document.querySelectorAll<HTMLElement>('[data-node], [data-card] button')];
    for (const b of boxes) {
      const r = b.getBoundingClientRect();
      if (r.height < tap - 1) out.push(`small: ${b.textContent} ${String(r.height)}`);
      if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(`wide: ${b.textContent}`);
      for (const e of b.querySelectorAll<HTMLElement>('span:not([data-icon])'))
        if (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > r.right + 0.5)
          out.push(`clipped: ${e.textContent}`);
    }
    const c = document.querySelector<HTMLElement>('[data-card]');
    if (c) {
      for (const p of c.querySelectorAll<HTMLElement>('p, li'))
        if (p.scrollWidth > p.clientWidth + 1) out.push(`cut: ${p.textContent}`);
      if (c.getBoundingClientRect().bottom > innerHeight + 0.5) out.push('card below the screen');
    }
    return out;
  });

test.describe('M4-13 culture tree', () => {
  test('a tap opens the card; «Вивчити» learns one rank', async ({ page }) => {
    await openTree(page, 'uk');
    const maidan = node(page, 'music.maidan');
    await expect(maidan).toHaveAccessibleName(/^Пісні на майдані: ранг 0 з \d+, можна вивчити$/);
    await maidan.click();
    await expect(maidan).toHaveAttribute('aria-expanded', 'true');
    await expect(card(page)).toContainText('Ранг 0/');
    // The glory per second now → after, on the effect's line.
    await expect(card(page)).toContainText(/ · [\d,]+\/с → [\d,]+\/с/);
    await card(page)
      .getByRole('button', { name: /^Вивчити «Пісні на майдані», ранг 1, за / })
      .click();
    await expect(card(page)).toContainText('Ранг 1/');
    await expect(maidan).toHaveAccessibleName(/: ранг 1 з /);
    expect(await treeProblems(page)).toEqual([]);
  });

  test('a missing prerequisite refuses with the reason; once met, the reason is glory', async ({ page }) => {
    await openTree(page, 'uk');
    await node(page, 'music.bandura').click();
    const learn = card(page).getByRole('button', { name: T.uk.learn });
    await expect(learn).toBeDisabled();
    await expect(learn).toHaveAccessibleDescription('Спершу вивчіть «Пісні на майдані» або «Думи про походи»');
    await node(page, 'music.maidan').click();
    await card(page).getByRole('button', { name: T.uk.learn }).click();
    await node(page, 'music.bandura').click();
    await expect(card(page).getByRole('button', { name: T.uk.learn })).not.toHaveAccessibleDescription(/Спершу/);
    await expect(node(page, 'music.bandura')).not.toHaveAccessibleName(/спершу попередній вузол/);
  });

  test('keyboard: arrows along the tree, Enter opens the card, Space closes it', async ({ page }) => {
    await openTree(page, 'uk');
    await node(page, 'music.dumy').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    const campaign = node(page, 'music.campaign');
    await expect(campaign).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card(page)).toContainText('Думи про походи');
    await page.keyboard.press('Space');
    await expect(card(page)).toHaveCount(0);
    await expect(campaign).toHaveAttribute('aria-expanded', 'false');
  });

  for (const lang of LANGS) {
    test(`every node and the card stay whole (${lang})`, async ({ page }) => {
      await openTree(page, lang);
      await node(page, 'music.bandura').click();
      expect(await treeProblems(page)).toEqual([]);
    });
  }
});

/** A node's frame (its outline — the selection frame or a focus ring — included) against the card. */
const frameAndCard = (page: Page, id: string) =>
  page.evaluate((id) => {
    const el = document.querySelector<HTMLElement>(`[data-node="${id}"]`);
    const c = document.querySelector('[data-card]')?.getBoundingClientRect();
    if (!el || !c) return null;
    const n = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    const ring = (parseFloat(css.outlineWidth) || 0) + (parseFloat(css.outlineOffset) || 0);
    return {
      overlap: Math.max(0, Math.min(n.bottom + ring, c.bottom) - Math.max(n.top - ring, c.top)),
      // From the frame's foot to the card's top (negative: the card is above the node).
      gap: c.top - (n.bottom + ring),
    };
  }, id);

/** How many css px of the node's frame lie under the card (0 = clear). */
const overlap = async (page: Page, id: string) => (await frameAndCard(page, id))?.overlap ?? null;

/** The node whole inside the sheet's visible list (half a css px of rounding allowed). */
const inList = (page: Page, id: string) =>
  page.evaluate((id) => {
    const n = document.querySelector(`[data-node="${id}"]`)?.getBoundingClientRect();
    const l = document.querySelector('[data-scroll]')?.getBoundingClientRect();
    return !!n && !!l && n.top >= l.top - 0.5 && n.bottom <= l.bottom + 0.5;
  }, id);

// UI-14 (UX audit M7, M4 #8): the card is an overlay that never covers its node — over the world above a half sheet,
// over the bottom of the tree at full height (the node scrolled in above it); «Вивчити» spans the card.
test.describe('UI-14 node card overlay', () => {
  for (const lang of LANGS) {
    test(`a tap in the half sheet: the node clear of the card (${lang})`, async ({ page }) => {
      await gotoReady(page, url(lang, '13:00', true));
      await page.getByRole('tab', { name: T[lang].culture }).click();
      await expect(page.locator('section[data-state="half"]')).toBeVisible();
      // The lowest row of the visible list: the node a card standing over the list would hide first.
      for (const id of ['music.bandura', 'customs.toloka']) {
        await node(page, id).evaluate((el) => {
          el.scrollIntoView({ block: 'end' });
        });
        await node(page, id).click();
        await expect(card(page)).toBeVisible();
        await expect(node(page, id)).toHaveAttribute('aria-expanded', 'true');
        expect(await overlap(page, id)).toBe(0);
        expect(await inList(page, id)).toBe(true);
        await expect(card(page)).toBeInViewport({ ratio: 1 });
        // Over the world, under the HUD's bottom edge.
        const hud = await page.evaluate(() =>
          parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud-h')),
        );
        expect((await card(page).boundingBox())?.y).toBeGreaterThanOrEqual(hud - 0.5);
      }
      expect(await treeProblems(page)).toEqual([]);
    });

    test(`full sheet: the tapped node scrolls in above the card; «Вивчити» spans it (${lang})`, async ({ page }) => {
      await openTree(page, lang, '13:00', true);
      for (const id of ['customs.toloka', 'music.great', 'customs.didukh']) {
        const target = node(page, id);
        await target.evaluate((el) => {
          el.scrollIntoView({ block: 'end' });
        });
        await target.click();
        await expect(card(page)).toBeVisible();
        expect(await overlap(page, id)).toBe(0);
        expect(await inList(page, id)).toBe(true);
      }
      // «Вивчити» spans the card's content box: its width less the card's own side padding, nothing else.
      const learn = await card(page)
        .getByRole('button', { name: T[lang].learn })
        .evaluate((b) => b.getBoundingClientRect().width);
      const inner = await card(page).evaluate((c) => {
        const css = getComputedStyle(c);
        return c.getBoundingClientRect().width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      });
      const span = { learn, inner };
      expect(Math.abs(span.learn - span.inner)).toBeLessThan(1);
    });

    test(`keyboard and sheet: the node stays clear of its card (${lang})`, async ({ page }) => {
      await openTree(page, lang, '13:00', true);
      // A card open on a node at the list's bottom; ArrowDown moves focus a row lower — under the card unless revealed.
      const from = node(page, 'customs.toloka');
      await from.evaluate((el) => {
        el.scrollIntoView({ block: 'end' });
      });
      await from.click();
      await expect(card(page)).toBeVisible();
      await page.keyboard.press('ArrowDown');
      const down = node(page, 'customs.obzhynky');
      await expect(down).toBeFocused();
      const f = await frameAndCard(page, 'customs.obzhynky');
      expect(f?.overlap).toBe(0);
      // Revealed by the least move: right above the card, its clearance at most the ring and the rounding slack.
      expect(f?.gap).toBeLessThanOrEqual(ROUND_SLACK_PX + 1);
      expect(await inList(page, 'customs.obzhynky')).toBe(true);
      // Esc closes the card first (focus back on its node, the sheet stays), the next one collapses the sheet.
      await page.keyboard.press('Escape');
      await expect(card(page)).toHaveCount(0);
      await expect(from).toBeFocused();
      await expect(page.locator('section[data-state="full"]')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('section[data-state="collapsed"]')).toBeVisible();
    });

    test(`half → full with a card open: the node revealed clear of the sticky card (${lang})`, async ({ page }) => {
      await gotoReady(page, url(lang, '13:00', true));
      await page.getByRole('tab', { name: T[lang].culture }).click();
      await expect(page.locator('section[data-state="half"]')).toBeVisible();
      const id = 'customs.toloka';
      await node(page, id).evaluate((el) => {
        el.scrollIntoView({ block: 'end' });
      });
      await node(page, id).click();
      await expect(card(page)).toHaveAttribute('data-over', 'world');
      await page.getByRole('button', { name: T[lang].full }).click();
      await expect(page.locator('section[data-state="full"]')).toBeVisible();
      await expect(card(page)).toHaveAttribute('data-over', 'tree');
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      await expect.poll(() => overlap(page, id)).toBe(0);
      expect(await inList(page, id)).toBe(true);
    });
  }
});

const shot = async (page: Page, name: string): Promise<void> => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(screensDir(), `m4-13-${name}-${test.info().project.name}.png`) });
};

/** Scrolls the sheet so the «Музика» tree starts at the top (the card stays stuck at the bottom). */
const toTree = (page: Page) =>
  page.locator('[data-branch="music"]').evaluate((el) => {
    el.scrollIntoView({ block: 'start' });
  });

test.describe('M4-13 culture tree @screens', () => {
  for (const lang of LANGS) {
    for (const [time, key] of [
      ['13:00', 'day'],
      ['19:30', 'evening'],
    ] as const) {
      test(`tree with a card (${key}, ${lang})`, async ({ page }) => {
        await openTree(page, lang, time);
        await node(page, 'music.bandura').click();
        await toTree(page);
        expect(await treeProblems(page)).toEqual([]);
        await shot(page, `tree-${key}-${lang}`);
        await node(page, 'music.maidan').click();
        await page.locator('[data-branch="customs"]').evaluate((el) => {
          el.scrollIntoView({ block: 'start' });
        });
        await shot(page, `customs-${key}-${lang}`);
      });
    }
  }
});

// Linux baseline (M4-17): the full sheet scrolled to the «Музика» tree with a node's card open (uk, day; `?still` so the
// sheet and card do not tween; the clock and the world are frozen).
test.describe('M4-17 culture tree card baseline @screens', () => {
  test('the tree with a node card', async ({ page }) => {
    await openTree(page, 'uk', '13:00', true);
    await node(page, 'music.bandura').click();
    await expect(card(page)).toBeVisible();
    await toTree(page);
    expect(await treeProblems(page)).toEqual([]);
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    await expectBaseline(page, 'm4-culture-card');
  });
});

test.describe('M4-13 culture tree with larger text at 360 @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 360, 'runs on the 360-px project only');

  for (const lang of LANGS) {
    test(`nodes and the card stay whole (${lang})`, async ({ page }) => {
      await gotoReady(page, url(lang));
      // «Більший текст» (SPEC §6.8): the setting comes later; its token is set here (culture-tab.spec).
      await page.evaluate(() => {
        const root = document.documentElement;
        for (const v of ['--font-s', '--font-m'])
          root.style.setProperty(v, `${String(parseFloat(getComputedStyle(root).getPropertyValue(v)) * 1.25)}px`);
      });
      await page.getByRole('tab', { name: T[lang].culture }).click();
      await page.getByRole('button', { name: T[lang].full }).click();
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      await node(page, 'music.great').click();
      await toTree(page);
      expect(await treeProblems(page)).toEqual([]);
      await shot(page, `tree-large-${lang}`);
    });
  }
});
