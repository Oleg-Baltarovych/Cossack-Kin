// «Більший текст» without clipping (plan M4.5 UI-15, AC 5; SPEC §6.8; audit H2, #21), on the three phones × uk/en ×
// normal/larger text (the real pref, `prefs.set({ text })`): the HUD stays 96 logical px and holds worst-case compact
// numbers — row 2's halves stack where one line does not hold them, no chip is cut, nothing crosses the wind's middle,
// no two tap boxes meet and each box covers its numbers; every price and chip in the farm, Sich and «Культура» lists
// fits its button; the quest line wraps clear of «Забрати» (strip and «Завдання» page); tab labels follow `--font-s`
// (Q2: all five fit 360 at larger text) and stay whole. `@screens`: Linux baselines of the larger text (uk, day) — the
// farm at half height with a claim waiting (HUD, tabs, the wrapped quest line), Sich and «Культура» at full height.
import type { Locator, Page } from '@playwright/test';
import type { Action } from '../../../src/core/actions.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { MODE_CHIP, pickMode } from '../helpers/mode.ts';
import { openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z'));
});

const LANGS = ['uk', 'en'] as const;
const TEXTS = ['normal', 'large'] as const;
type Lang = (typeof LANGS)[number];
const T = {
  uk: {
    farm: 'Хутір',
    sich: 'Січ',
    culture: 'Культура',
    more: 'Ще',
    tasks: 'Завдання',
    max: 'Макс',
    claim: /^Забрати/,
  },
  en: { farm: 'Farm', sich: 'Sich', culture: 'Culture', more: 'More', tasks: 'Tasks', max: 'Max', claim: /^Claim/ },
} as const;

const still = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

async function open(page: Page, state: string, lang: Lang, text: (typeof TEXTS)[number]): Promise<void> {
  await gotoReady(page, `/?time=13:00&freeze&still&seed=1&state=${state}&ui=1&lang=${lang}`);
  await page.evaluate((t) => window.__CK_GAME__?.prefs.set({ text: t }), text);
  await expect(page.locator('html')).toHaveAttribute('data-text', text);
  await page.evaluate(() => document.fonts.ready);
}

async function dispatch(page: Page, action: Action): Promise<readonly string[]> {
  return page.evaluate((a) => window.__CK_GAME__?.dispatch(a) ?? [], action);
}

/** The HUD's height in logical px and what in it is cut, crosses its half or meets another tap box. */
const hudProblems = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const header = document.querySelector('header');
    if (!header) return { height: 0, out: ['no HUD'] };
    const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px'));
    const hud = header.getBoundingClientRect();
    const rect = (e: Element) => e.getBoundingClientRect();
    const meet = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    // Row 1: the amounts and the rate chips whole (row 2's numbers are checked against their half below).
    for (const e of header.querySelectorAll<HTMLElement>('[data-counter], [data-chip$="Mult"]'))
      if (e.scrollWidth > e.clientWidth + 0.5) out.push(`cut: ${e.textContent}`);
    // Row 2: each icon + number inside its half (never over the wind's middle) and inside the HUD; none meet.
    const wind = header.querySelector('ul + p');
    const parts: { name: string; r: DOMRect }[] = [];
    for (const side of header.querySelectorAll('ul')) {
      const s = rect(side);
      for (const p of side.querySelectorAll(':scope > li > button > span:not(:last-child)')) {
        const r = rect(p);
        const name = p.textContent;
        if (r.left < s.left - 0.5 || r.right > s.right + 0.5) out.push(`${name} out of its half`);
        if (r.top < hud.top - 0.5 || r.bottom > hud.bottom + 0.5) out.push(`${name} out of the HUD`);
        if (wind && meet(r, rect(wind))) out.push(`${name} over the wind`);
        parts.push({ name, r });
      }
    }
    for (const [i, a] of parts.entries())
      for (const b of parts.slice(i + 1)) if (meet(a.r, b.r)) out.push(`${a.name} meets ${b.name}`);
    // Tap boxes (as hud-chips.spec): a control's ::after in its containing block, cut by the row that clips it.
    const boxes = [...header.querySelectorAll<HTMLElement>('button')].map((b) => {
      const cb = getComputedStyle(b).position === 'static' ? (b.offsetParent as HTMLElement | null) : b;
      const after = getComputedStyle(b, '::after');
      const r = (cb ?? b).getBoundingClientRect();
      let a: HTMLElement | null = b.parentElement;
      while (a && a !== header && !getComputedStyle(a).overflow.includes('clip')) a = a.parentElement;
      const clip = (a ?? header).getBoundingClientRect();
      const box = new DOMRect();
      box.x = Math.max(r.left + parseFloat(after.left), clip.left);
      box.y = Math.max(r.top + parseFloat(after.top), clip.top);
      box.width = Math.min(r.right - parseFloat(after.right), clip.right) - box.x;
      box.height = Math.min(r.bottom - parseFloat(after.bottom), clip.bottom) - box.y;
      return { b, name: b.dataset['chip'] ?? b.getAttribute('aria-label') ?? '', box };
    });
    for (const [i, p] of boxes.entries()) {
      for (const q of boxes.slice(i + 1)) if (meet(p.box, q.box)) out.push(`${p.name} meets ${q.name}`);
      // A row-2 box covers the icons and numbers of its control.
      for (const e of p.b.closest('ul') ? p.b.querySelectorAll(':scope > span:not(:last-child)') : []) {
        const r = rect(e);
        if (
          r.left < p.box.left - 0.5 ||
          r.right > p.box.right + 0.5 ||
          r.top < p.box.top - 0.5 ||
          r.bottom > p.box.bottom + 0.5
        )
          out.push(`${p.name}: its box misses «${e.textContent}»`);
      }
    }
    return { height: hud.height / px, out };
  });

/** Worst-case compact numbers in every HUD field (`formatPrice` ≤ 8 glyphs; the game is frozen: nothing rewrites them). */
const worstHud = (page: Page) =>
  page.evaluate(() => {
    const header = document.querySelector('header');
    if (!header) return;
    const nbsp = String.fromCharCode(0xa0);
    for (const e of header.querySelectorAll('[data-counter]')) e.textContent = '99,9тис.';
    for (const e of header.querySelectorAll<HTMLElement>('[data-chip$="Mult"] > span'))
      e.textContent = e.nextElementSibling ? '+99,9тис./с' : '+99,9тис.';
    const faces = (chip: string) => [
      ...header.querySelectorAll<HTMLElement>(`[data-chip="${chip}"] > span:not(:last-child) > span:last-child`),
    ];
    const [kharch, cossacks] = faces('kharch');
    if (!kharch || !cossacks) throw new Error('no kharch faces');
    kharch.textContent = '99,9тис.';
    cossacks.textContent = '999/999';
    for (const e of faces('defence')) e.textContent = `+100${nbsp}%`;
    for (const e of faces('power')) e.textContent = '99,9тис.';
  });

/** Buttons (and their prices) in the open list wider than their box. */
const listCuts = (page: Page) =>
  page.locator('[role="tabpanel"]').evaluate((panel) =>
    [...panel.querySelectorAll<HTMLElement>('button, button span')]
      // Inline boxes have no client width; icons are scaled sprites; the visually hidden twins are clipped on purpose.
      .filter((e) => {
        const css = getComputedStyle(e);
        return (
          css.display !== 'inline' &&
          css.position !== 'absolute' &&
          e.closest('[data-icon]') === null &&
          // A nine-slice layer snaps by a fraction of a px (a transform: scroll overflow, not text): its host's words
          // are checked on their own boxes.
          e.querySelector(':scope > [data-frame]') === null &&
          e.scrollWidth > e.clientWidth + 0.5
        );
      })
      .map((e) => `${e.closest('button')?.getAttribute('aria-label') ?? ''} → «${e.textContent}»`),
  );

/** The quest line's text and its «Забрати»: they must not meet, and no token may be cut in its box. */
const questProblems = (scope: Locator) =>
  scope.evaluate((root) => {
    const out: string[] = [];
    for (const line of root.querySelectorAll<HTMLElement>('[data-quest]')) {
      const buttons = [...line.querySelectorAll<HTMLElement>(':scope > button, :scope > div')];
      const text = buttons[0]?.getBoundingClientRect();
      const claim = buttons[1]?.getBoundingClientRect();
      if (text && claim) {
        const w = Math.min(text.right, claim.right) - Math.max(text.left, claim.left);
        const h = Math.min(text.bottom, claim.bottom) - Math.max(text.top, claim.top);
        if (w > 0.5 && h > 0.5) out.push(`${line.dataset['quest'] ?? ''}: text meets the claim (${w.toFixed(1)} px)`);
      }
      // The text part itself too: a token too wide for it overflows the part, not its own span.
      for (const e of line.querySelectorAll<HTMLElement>(':scope > button, :scope > div, span'))
        if (e.scrollWidth > e.clientWidth + 0.5 && !e.closest('[data-icon]')) out.push(`cut: «${e.textContent}»`);
      if (line.getBoundingClientRect().right > innerWidth + 0.5) out.push('past the screen');
    }
    return out;
  });

test.describe('UI-15 larger text: nothing cut', () => {
  for (const lang of LANGS)
    for (const text of TEXTS) {
      const tag = `${lang}, ${text} text`;

      test(`HUD: 96 logical px; worst-case numbers whole, inside their halves, tap boxes apart (${tag})`, async ({
        page,
      }) => {
        await open(page, 'showcase', lang, text);
        // The halves re-measure after the next layout (ResizeObserver) once the text size changed: poll until it holds.
        await expect.poll(async () => (await hudProblems(page)).out).toEqual([]);
        const real = await hudProblems(page);
        expect(Math.abs(real.height - 96), `HUD ${real.height.toFixed(2)} logical px`).toBeLessThan(0.05);
        await worstHud(page);
        await expect.poll(async () => (await hudProblems(page)).out).toEqual([]);
        const worst = await hudProblems(page);
        expect(Math.abs(worst.height - 96), `HUD ${worst.height.toFixed(2)} logical px`).toBeLessThan(0.05);
      });

      test(`every price and chip fits: farm and Sich (×1, Max), «Культура» (${tag})`, async ({ page }) => {
        await open(page, 'culture', lang, text);
        for (const name of [T[lang].farm, T[lang].sich]) {
          await page.getByRole('tab', { name }).click();
          for (const mode of ['×1', T[lang].max]) {
            await pickMode(page, mode);
            expect(await listCuts(page), `${name} ${mode}`).toEqual([]);
          }
        }
        const chip = page.getByRole('button', { name: MODE_CHIP });
        expect(await chip.evaluate((e) => e.scrollWidth <= e.clientWidth + 0.5)).toBe(true);
        await page.getByRole('tab', { name: T[lang].culture }).click();
        await expect(page.locator('[data-culture]')).toBeVisible();
        await still(page);
        expect(await listCuts(page), 'heroes and the tree').toEqual([]);
        await page.locator('[data-node="music.bandura"]').click();
        await expect(page.locator('[data-card="music.bandura"]')).toBeVisible();
        expect(await listCuts(page), 'node card').toEqual([]);
      });

      test(`the quest line wraps clear of «Забрати»: strip and «Завдання» (${tag})`, async ({ page }) => {
        await open(page, 'mid', lang, text);
        // The mid farm stands on «hire a Cossack»: one more makes it done (as in story-quest-ui.spec).
        for (let i = 0; i < 5 && !(await dispatch(page, { type: 'hire', n: 1 })).includes('CossackHired'); i++)
          await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 10 });
        const strip = page.getByRole('region', { name: T[lang].tasks });
        await expect(strip.getByRole('button', { name: T[lang].claim })).toBeVisible();
        expect(await questProblems(strip)).toEqual([]);
        const board = await openMorePage(page, T[lang].more, T[lang].tasks);
        await expect(board.locator('li[data-quest]')).toHaveCount(2);
        expect(await questProblems(board)).toEqual([]);
      });

      test(`tab labels at --font-s (Q2), whole and inside the bar (${tag})`, async ({ page }) => {
        await open(page, 'showcase', lang, text);
        const out = await page.evaluate(() => {
          const problems: string[] = [];
          const fontS = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-s'));
          const bar = document.querySelector('[role="tablist"]')?.getBoundingClientRect();
          for (const t of document.querySelectorAll<HTMLElement>('[role="tab"]')) {
            const label = [...t.querySelectorAll<HTMLElement>(':scope > span')].find(
              (e) => !e.dataset['dot'] && !e.querySelector('[data-icon]') && e.textContent !== '',
            );
            if (!label) {
              problems.push(`${t.textContent}: no label`);
              continue;
            }
            const size = parseFloat(getComputedStyle(label).fontSize);
            if (Math.abs(size - fontS) > 0.01)
              problems.push(`${label.textContent}: ${String(size)} ≠ --font-s ${String(fontS)}`);
            if (label.scrollWidth > label.clientWidth + 0.5) problems.push(`${label.textContent}: cut`);
            const r = t.getBoundingClientRect();
            if (bar && (r.left < bar.left - 0.5 || r.right > bar.right + 0.5))
              problems.push(`${label.textContent}: out`);
          }
          return problems;
        });
        expect(out).toEqual([]);
      });
    }
});

test.describe('UI-15 larger text @screens', () => {
  test('baselines: farm half with a claim, Sich and «Культура» full (uk, 13:00)', async ({ page }) => {
    await open(page, 'mid', 'uk', 'large');
    for (let i = 0; i < 5 && !(await dispatch(page, { type: 'hire', n: 1 })).includes('CossackHired'); i++)
      await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 10 });
    await expect(
      page.getByRole('region', { name: T.uk.tasks }).getByRole('button', { name: T.uk.claim }),
    ).toBeVisible();
    await page.getByRole('tab', { name: T.uk.farm }).click();
    await still(page);
    await expectBaseline(page, 'ui15-large-farm-half');
    await page.getByRole('button', { name: 'Шторка' }).click();
    await expect(page.locator('section[data-state="full"]')).toBeVisible();
    await page.getByRole('tab', { name: T.uk.sich }).click();
    await still(page);
    await expectBaseline(page, 'ui15-large-sich-full');
    await page.getByRole('tab', { name: T.uk.culture }).click();
    await expect(page.locator('[data-culture]')).toBeVisible();
    await still(page);
    await expectBaseline(page, 'ui15-large-culture-full');
  });
});
