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
    sheet: 'Шторка',
    farm: 'Хутір',
    sich: 'Січ',
    culture: 'Культура',
    more: 'Ще',
    tasks: 'Завдання',
    max: 'Макс',
    claim: /^Забрати/,
  },
  en: {
    sheet: 'Sheet',
    farm: 'Farm',
    sich: 'Sich',
    culture: 'Culture',
    more: 'More',
    tasks: 'Tasks',
    max: 'Max',
    claim: /^Claim/,
  },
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
    if (!header) return { height: 0, out: ['no HUD'], stacked: [], bottom: 0 };
    const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px'));
    const hud = header.getBoundingClientRect();
    const rect = (e: Element) => e.getBoundingClientRect();
    const meet = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    // Row 1: the amounts and the rate chips whole and inside their row's band (it clips); «/с» on screen (UI-15).
    const row1 = header.querySelector('[data-counter]')?.closest('p')?.parentElement;
    for (const e of header.querySelectorAll<HTMLElement>('[data-counter], [data-chip$="Mult"]')) {
      if (e.scrollWidth > e.clientWidth + 0.5) out.push(`cut: ${e.textContent}`);
      const r = rect(e);
      const band = row1 ? rect(row1) : hud;
      if (r.top < band.top - 0.5 || r.bottom > band.bottom + 0.5) out.push(`${e.textContent} out of row 1`);
    }
    for (const e of header.querySelectorAll<HTMLElement>('[data-chip$="Mult"]'))
      if (!/\/(с|s)$/u.test(e.textContent)) out.push(`no unit: ${e.textContent}`);
    // A wrapped chip (`data-wrap`: row 1 as a whole is short) draws the number and «/с» as two atomic boxes from its
    // twin, and the grid then gives each chip what it can: a chip whose column holds both stays on one line (one
    // fragment, number + «/с»), the other drops «/с» whole (two fragments: the number, then «/с»). A «/» left on the
    // number's line would widen the first fragment by a glyph and leave «с» alone.
    for (const e of header.querySelectorAll<HTMLElement>('[data-chip$="Mult"][data-wrap]')) {
      const twin = e.querySelector(':scope > [data-num]');
      if (!twin) {
        out.push('a wrapped chip without its twin');
        continue;
      }
      const num = parseFloat(getComputedStyle(twin, '::before').width);
      const unit = parseFloat(getComputedStyle(twin, '::after').width);
      const c = getComputedStyle(e);
      const room = e.getBoundingClientRect().width - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight);
      const lines = [...twin.getClientRects()].map((r) => r.width);
      const want = num + unit <= room + 0.5 ? [num + unit] : [num, unit];
      if (lines.length !== want.length || lines.some((w, k) => Math.abs(w - (want[k] ?? 0)) > 0.5))
        out.push(
          `«/с» lines ${lines.map((w) => w.toFixed(2)).join(' | ')} ≠ ${want.map((w) => w.toFixed(2)).join(' | ')} in ${room.toFixed(2)}`,
        );
    }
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
      // A stacked half's boxes split the band: the accepted floor is 24 css px (SPEC §6.8, UI-15 decision A).
      if (p.b.closest('ul[data-stack]') && p.box.height < 24 - 0.5)
        out.push(`${p.name}: stacked box ${p.box.height.toFixed(1)} px tall`);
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
    // Nothing clipped up or down: each rate chip holds its lines (row 2's raised faces overhang their buttons by 1 px on
    // purpose), and each row (it clips its band) holds every box in its flow (tap boxes are absolute and overhang).
    for (const e of header.querySelectorAll<HTMLElement>('[data-chip$="Mult"]'))
      if (e.scrollHeight > e.clientHeight + 0.5) out.push(`clipped: ${e.dataset['chip'] ?? ''}`);
    for (const row of header.querySelectorAll<HTMLElement>(':scope > div')) {
      const band = rect(row);
      const outOfFlow = (e: Element): boolean => {
        for (let a: Element | null = e; a && a !== row; a = a.parentElement)
          if (getComputedStyle(a).position === 'absolute') return true;
        return false;
      };
      for (const e of row.querySelectorAll<HTMLElement>('*')) {
        if (outOfFlow(e)) continue;
        const r = rect(e);
        if (r.height > 0 && (r.top < band.top - 0.5 || r.bottom > band.bottom + 0.5))
          out.push(`clipped by its row: «${e.textContent}»`);
      }
    }
    // `--hud-h` is the HUD's own height: the full sheet and the tier banner stand under it.
    const token = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud-h'));
    if (Math.abs(token - hud.height) > 1) out.push(`--hud-h ${String(token)} ≠ the HUD ${hud.height.toFixed(1)}`);
    const stacked = [...header.querySelectorAll('ul')].map((u) => u.hasAttribute('data-stack'));
    return { height: hud.height / px, out, stacked, bottom: hud.bottom };
  });

/**
 * Worst-case compact numbers (`formatPrice` ≤ 8 glyphs; the game is frozen: nothing rewrites them) in row 1 (the rate
 * chips: their «/с» wraps), row 2 (both halves stack at 360 larger text) or both at once (the HUD grows at larger
 * text). The uk suffixes on purpose, in both languages: «тис.» is the widest form (en «K» is one glyph), so it is the
 * width worst case for either.
 */
const worstHud = (page: Page, rows: 1 | 2 | 'both') =>
  page.evaluate((r) => {
    const header = document.querySelector('header');
    if (!header) return;
    const nbsp = String.fromCharCode(0xa0);
    for (const e of header.querySelectorAll('[data-counter]')) e.textContent = '99,9тис.';
    if (r !== 2)
      // The number of each rate chip, in its plain line and its wrapping twin; its unit «/с» stays the page's own.
      for (const e of header.querySelectorAll<HTMLElement>('[data-chip$="Mult"]')) {
        const line = e.querySelector(':scope > span:first-child');
        const twin = e.querySelector<HTMLElement>(':scope > [data-num]');
        const unit = twin?.dataset['unit'];
        if (!line || !twin || unit === undefined) throw new Error('a rate chip without its line and twin');
        line.textContent = `+99,9тис.${unit}`;
        twin.dataset['num'] = '+99,9тис.';
      }
    if (r === 1) return;
    const faces = (chip: string) => [
      ...header.querySelectorAll<HTMLElement>(`[data-chip="${chip}"] > span:not(:last-child) > span:last-child`),
    ];
    const [kharch, cossacks] = faces('kharch');
    if (!kharch || !cossacks) throw new Error('no kharch faces');
    kharch.textContent = '99,9тис.';
    cossacks.textContent = '999/999';
    for (const e of faces('defence')) e.textContent = `+100${nbsp}%`;
    for (const e of faces('power')) e.textContent = '99,9тис.';
  }, rows);

/**
 * Buttons in the open list whose words or icons reach past the button or past a box inside it that clips (a price):
 * the rendered extents (text ranges, icon boxes) against the box, not `scrollWidth`/`clientWidth` — those are whole
 * px, so a 103.28-px price holding 103.28 px of glyphs read 104 > 103 on Linux (UI-15 CI). Tolerance: half a device
 * px — layout is in 1/64 css px and an icon's snap moves it by at most half a device px; less than that loses no
 * device pixel (Press Start 2P glyphs also end in a blank column). Text in an absolute box (a visually hidden twin)
 * and the pixel-art layers are not the button's words.
 */
const listCuts = (page: Page) =>
  page.locator('[role="tabpanel"]').evaluate((panel) => {
    const tol = 0.5 / devicePixelRatio;
    const out: string[] = [];
    const absoluteIn = (n: Node, root: Element): boolean => {
      for (let a = n.parentElement; a && a !== root; a = a.parentElement)
        if (getComputedStyle(a).position === 'absolute') return true;
      return false;
    };
    const extents = (root: Element): DOMRect[] => {
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.textContent?.trim() === '' || absoluteIn(n, root)) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        rects.push(...[...range.getClientRects()].filter((r) => r.width > 0));
      }
      for (const icon of root.querySelectorAll('[data-icon]'))
        if (!absoluteIn(icon, root)) rects.push(icon.getBoundingClientRect());
      return rects;
    };
    for (const button of panel.querySelectorAll<HTMLElement>('button')) {
      const boxes = [button, ...button.querySelectorAll<HTMLElement>('*')].filter(
        (e) => e === button || getComputedStyle(e).overflow !== 'visible',
      );
      for (const box of boxes) {
        const b = box.getBoundingClientRect();
        for (const r of extents(box))
          if (r.left < b.left - tol || r.right > b.right + tol) {
            out.push(`${button.getAttribute('aria-label') ?? ''} → «${box.textContent}»`);
            break;
          }
      }
    }
    return out;
  });

/** The quest line's text and its «Забрати»: they must not meet, and no token may be cut in its box. */
const questProblems = (scope: Locator) =>
  scope.evaluate((root) => {
    const out: string[] = [];
    for (const line of root.querySelectorAll<HTMLElement>('[data-quest]')) {
      // The text part (the title's lead or plain words) and «Забрати» / «Зарахувати».
      const text = line.querySelector(':scope > button, :scope > div')?.getBoundingClientRect();
      const claim = line.querySelector('[data-claim]')?.getBoundingClientRect();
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
      }, testInfo) => {
        await open(page, 'showcase', lang, text);
        // The halves re-measure after the next layout (ResizeObserver) once the text size changed: poll until it holds.
        await expect.poll(async () => (await hudProblems(page)).out).toEqual([]);
        const real = await hudProblems(page);
        expect(Math.abs(real.height - 96), `HUD ${real.height.toFixed(2)} logical px`).toBeLessThan(0.05);
        // Normal text holds the real numbers on one line per half on every phone.
        if (text === 'normal') expect(real.stacked, 'real numbers stack at normal text').toEqual([false, false]);
        for (const row of [1, 2] as const) {
          // One worst row alone keeps the HUD at 96: row 1's rates on a host whose row 2 holds one line (`mid`).
          await open(page, row === 1 ? 'mid' : 'showcase', lang, text);
          await worstHud(page, row);
          await expect.poll(async () => (await hudProblems(page)).out, `worst row ${String(row)}`).toEqual([]);
          const worst = await hudProblems(page);
          expect(Math.abs(worst.height - 96), `HUD ${worst.height.toFixed(2)} logical px`).toBeLessThan(0.05);
          // The narrowest phone at larger text: neither half holds the worst numbers on one line.
          if (row === 2 && text === 'large' && testInfo.project.name.startsWith('360'))
            expect(worst.stacked, 'worst row 2 at 360 large').toEqual([true, true]);
        }
        // Both at once: a wrapped «/с» and a stacked half. Normal text stays 96; larger text grows the HUD as far as its
        // content needs (plan §5, UI-15) — nothing clipped, the full sheet under it.
        await open(page, 'showcase', lang, text);
        await worstHud(page, 'both');
        await expect.poll(async () => (await hudProblems(page)).out, 'both worst').toEqual([]);
        const both = await hudProblems(page);
        if (text === 'normal')
          expect(Math.abs(both.height - 96), `HUD ${both.height.toFixed(2)} logical px`).toBeLessThan(0.05);
        else expect(both.height, 'HUD at least 96').toBeGreaterThan(96 - 0.05);
        if (text === 'large' && testInfo.project.name.startsWith('360'))
          expect(both.height, 'both worst at 360 larger text: the HUD grows').toBeGreaterThan(96 + 0.05);
        await page.getByRole('button', { name: T[lang].sheet }).click();
        await expect(page.locator('section[data-state="full"]')).toBeVisible();
        await still(page);
        const top = await page.locator('section[data-state="full"]').evaluate((e) => e.getBoundingClientRect().top);
        expect(Math.abs(top - both.bottom), 'the full sheet stands under the HUD').toBeLessThan(1);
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
        // No line of the card is clamped away either (UI-17: the fact lost its end at larger text).
        const clamped = await page.locator('[data-card="music.bandura"]').evaluate((card) =>
          [...card.querySelectorAll<HTMLElement>('p, span')]
            .filter((e) => e.querySelector('[data-icon]') === null && !e.hasAttribute('data-icon'))
            .filter((e) => getComputedStyle(e).overflow !== 'visible' && e.scrollHeight > e.clientHeight + 1)
            .map((e) => e.textContent),
        );
        expect(clamped, 'node card: no text cut').toEqual([]);
      });

      test(`the quest line wraps clear of «Забрати»: strip and «Завдання» (${tag})`, async ({ page }) => {
        await open(page, 'mid', lang, text);
        // The mid farm stands on «hire a Cossack»: one more makes it done (as in story-quest-ui.spec).
        for (let i = 0; i < 5 && !(await dispatch(page, { type: 'hire', n: 1 })).includes('CossackHired'); i++)
          await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 10 });
        const strip = page.getByRole('region', { name: T[lang].tasks });
        await expect(strip.getByRole('button', { name: T[lang].claim })).toBeVisible();
        expect(await questProblems(strip)).toEqual([]);
        // «Забрати» and the chip: one height, bottoms in line, the chip's right edge on the price buttons' (UI-15).
        const edges = await page.evaluate(() => {
          const claim = document.querySelector('[data-claim]')?.getBoundingClientRect();
          const chip = document.querySelector('[data-quest] [data-mode]')?.getBoundingClientRect();
          const buy = document.querySelector('[role="tabpanel"] li[data-building] button')?.getBoundingClientRect();
          return claim && chip && buy
            ? { dh: claim.height - chip.height, db: claim.bottom - chip.bottom, dr: chip.right - buy.right }
            : null;
        });
        expect(edges).not.toBeNull();
        for (const [k, v] of Object.entries(edges ?? {})) expect(Math.abs(v), k).toBeLessThan(0.5);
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
            if (r.left < -0.5 || r.right > innerWidth + 0.5) problems.push(`${label.textContent}: off screen`);
            // At least 1 px between a label and the selected frame (3 px: crimson 2 + lit line 1).
            const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px'));
            const l = label.getBoundingClientRect();
            if (Math.min(l.left - r.left, r.right - l.right) < 4 * px - 0.5)
              problems.push(`${label.textContent}: ${(l.left - r.left).toFixed(1)} px to the tab's edge`);
          }
          if (document.documentElement.scrollWidth > innerWidth) problems.push('page scrolls sideways');
          // Five labels too wide for the bar widen it past the screen (the sheet then scrolls by a px, 360 en).
          if (bar && (bar.left < -0.5 || bar.right > innerWidth + 0.5))
            problems.push('the bar is wider than the screen');
          return problems;
        });
        expect(out).toEqual([]);
      });
    }

  // M8-08: the calendar's cells hold their words («Сьогодні», «Забрано», «Today») whole, both text sizes, every phone.
  for (const lang of LANGS)
    for (const text of TEXTS)
      test(`«Календар»: every cell's words inside its rim (${lang}, ${text} text)`, async ({ page }) => {
        await open(page, 'daily', lang, text);
        const cal = await openMorePage(page, lang === 'uk' ? 'Ще' : 'More', lang === 'uk' ? 'Календар' : 'Calendar');
        const out = await cal.evaluate((root) => {
          const tol = 0.5;
          const cut: string[] = [];
          for (const cell of root.querySelectorAll<HTMLElement>('[data-cell]')) {
            // The content box: inside the rim and the cell's own padding (a word on the rim reads as cut).
            const r0 = cell.getBoundingClientRect();
            const st = getComputedStyle(cell);
            const b = {
              left: r0.left + cell.clientLeft + parseFloat(st.paddingLeft) - 1,
              right: r0.right - cell.clientLeft - parseFloat(st.paddingRight) + 1,
            };
            const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              // The screen-reader label (M8-19) is clipped to nothing on purpose: only the shown words count.
              const host = n.parentElement;
              if (host && getComputedStyle(host).clipPath === 'inset(50%)') continue;
              const range = document.createRange();
              range.selectNodeContents(n);
              for (const r of range.getClientRects())
                if (r.width > 0 && (r.left < b.left + 1 - tol || r.right > b.right - 1 + tol))
                  cut.push(n.textContent ?? '');
            }
          }
          return cut;
        });
        expect(out).toEqual([]);
      });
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
