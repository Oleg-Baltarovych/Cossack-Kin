// M4 end to end (plan M4-17, AC 2–4): the flows no single-feature spec covers, through the real UI.
//  - a story beat brings the otaman, «Підвищити» levels him, the army's power in the «Походи» chip changes and its
//    sources window names him;
//  - a node learned on «Культура» appears as a source of the HUD number it raises;
//  - culture ranks and hero levels survive a reload (a save built here with the core, then changed through the UI);
//  - a raid sent with the Характерник returns sooner than one sent without him (`returnAt − startedAt` from the page's
//    state; the shortening is read from the hero's content row, never a literal).
// Every test boots a save built with the core (a `?state=` preset is memory-only), on a fixed clock; the zone is UTC like CI.
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import type { Action } from '../../../src/core/actions.ts';
import { Big } from '../../../src/core/big.ts';
import { encodeSave } from '../../../src/core/save/serialize.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import type { RaidRoll } from '../../../src/core/systems/raids.ts';
import { raidTier } from '../../../src/core/systems/raids.ts';
import { HEROES } from '../../../src/content/heroes.ts';
import { STORY_BEATS } from '../../../src/content/story.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { waitReady } from '../helpers/world.ts';
import { withLevels } from '../../../src/core/levels.ts';

test.use({ timezoneId: 'UTC' });
test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

const SEED = 7;
const T0 = Date.UTC(2026, 5, 1, 10, 0, 0);
const SETTLE_MS = 1000;
const ARMY = 1000;
const FULL = 'Шторка';

/** Land 1's beats (save v6: another land's beat cannot be seen here — the gate refuses it). */
const LAND1_BEATS = STORY_BEATS.filter((b) => b.land === 'khortytsia').map((b) => b.id);
const allBeatsExcept = (skip: string) => LAND1_BEATS.filter((id) => id !== skip);

function fresh(): GameState {
  return createInitialState({ seed: SEED, now: T0 });
}

/** The page's own state, validated. */
async function gameState(page: Page): Promise<GameState> {
  const r = validateState(JSON.parse(await page.evaluate(() => window.__CK_GAME__?.state() ?? 'null')));
  if (!r.ok) throw new Error(`page state invalid: ${r.error.reason} at ${r.error.path}`);
  return r.state;
}

/** Boots `state` as the first save slot once (a reload loads what the page saved), on a clock fixed at `now`. */
async function openGame(page: Page, state: GameState, now: number): Promise<void> {
  await page.clock.setFixedTime(now);
  await page.addInitScript(
    (save) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('ck.save_a', save);
    },
    encodeSave(state, 1),
  );
  await page.goto(`/?seed=${String(SEED)}&time=13:00&ui=1&lang=uk&still`);
  await waitReady(page);
}

async function dispatch(page: Page, action: Action): Promise<readonly string[]> {
  return page.evaluate((a) => window.__CK_GAME__?.dispatch(a) ?? [], action);
}

const settled = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

async function openFull(page: Page): Promise<void> {
  await page.getByRole('button', { name: FULL }).click();
  await expect(page.locator('section[data-state="full"]')).toBeVisible();
  await settled(page);
}

/** The core's own result: the action must have happened (a refusal would make the fixture lie). */
function act(s: GameState, action: Action, event: string): GameState {
  const r = applyAny(s, action, T0);
  if (!r.events.some((e) => e.type === event)) throw new Error(`${action.type}: ${JSON.stringify(r.events)}`);
  return r.state;
}

/** The «Походи» block's power chip (the HUD has its own since UI-09). */
const powerChip = (page: Page) =>
  page.getByRole('tabpanel').getByRole('button', { name: /^Сила війська .* — джерела$/ });

// --- beat → hero → level → the number ----------------------------------------------------------------------------

test.describe('M4-17 hero by play', () => {
  test('the council brings the otaman; «Підвищити» raises the army’s power and its sources name him', async ({
    page,
  }) => {
    const s0 = fresh();
    // One maidan level short of «Рада на майдані» (no preset keeps it unseen); a big army so a level shows in the number.
    const state: GameState = {
      ...s0,
      village: {
        ...withLevels(s0.village, { field: 30 }),
        sichLevels: { ...s0.village.sichLevels, maidan: 9 },
      },
      army: { infantry: ARMY },
      currencies: { ...s0.currencies, ducats: Big.from(1e9), glory: Big.from(1e6) },
      stats: { ...s0.stats, hires: ARMY, purchases: 2, levelsBought: 39 },
      story: { seen: allBeatsExcept('khortytsia.council') },
    };
    await openGame(page, state, T0 + SETTLE_MS);
    await page.getByRole('tab', { name: 'Січ' }).click();
    const before = await powerChip(page).getAttribute('aria-label');
    expect(before).not.toBeNull();

    expect(await dispatch(page, { type: 'buySich', id: 'maidan', mode: 1 })).toContain('HeroJoined');
    const council = page.getByRole('dialog', { name: 'Рада на майдані' });
    await council.getByRole('button', { name: 'До героя' }).click();
    await expect(council).toBeHidden();
    const otaman = page.locator('[data-hero="otaman"]');
    await expect(otaman).toContainText('Рів. 1/');
    // He arrived at level 1 for free and already adds to the power.
    expect((await gameState(page)).heroes).toEqual({ otaman: 1 });
    await page.getByRole('tab', { name: 'Січ' }).click();
    const arrived = await powerChip(page).getAttribute('aria-label');
    await page.getByRole('tab', { name: 'Культура' }).click();

    await otaman.getByRole('button', { name: /^Підвищити «Кошовий отаман»/ }).click();
    await expect(otaman).toContainText('Рів. 2/');
    expect((await gameState(page)).heroes).toEqual({ otaman: 2 });

    await page.getByRole('tab', { name: 'Січ' }).click();
    const after = await powerChip(page).getAttribute('aria-label');
    expect(arrived).not.toBe(before);
    expect(after).not.toBe(arrived);
    await powerChip(page).click();
    const sources = page.getByRole('dialog', { name: 'Сила війська: джерела' });
    await expect(sources.locator('[data-row="source"]', { hasText: 'Кошовий отаман' })).toHaveCount(1);
  });
});

// --- node → sources ----------------------------------------------------------------------------------------------

test.describe('M4-17 a node is a source', () => {
  test('«Вивчити» a node on «Культура»: the HUD number’s sources list it', async ({ page }) => {
    const s0 = fresh();
    // Tavern open (the «Музика» branch), the root learned by the core so the node of row 2 is open to learn.
    const base: GameState = {
      ...s0,
      village: withLevels(s0.village, { tavern: 1 }),
      currencies: { ...s0.currencies, glory: Big.from(1e9) },
      story: { seen: [...LAND1_BEATS] },
    };
    const state = act(base, { type: 'buyCulture', id: 'music.dumy' }, 'CultureBought');
    await openGame(page, state, T0 + SETTLE_MS);

    const glory = page.getByRole('button', { name: /^Слава .* — джерела$/ });
    await glory.click();
    const sourcesWin = page.getByRole('dialog', { name: 'Слава: джерела' });
    await expect(sourcesWin.getByRole('button', { name: 'Закрити' })).toBeFocused();
    await expect(sourcesWin.locator('[data-row="source"]', { hasText: 'Пісні на майдані' })).toHaveCount(0);
    await sourcesWin.getByRole('button', { name: 'Закрити' }).click();
    await expect(sourcesWin).toBeHidden();

    await page.getByRole('tab', { name: 'Культура' }).click();
    await openFull(page);
    await page.locator('[data-node="music.maidan"]').click();
    await page
      .locator('[data-card="music.maidan"]')
      .getByRole('button', { name: /^Вивчити «Пісні на майдані»/ })
      .click();
    expect((await gameState(page)).culture['music.maidan']).toBe(1);

    // The sheet covers the HUD at full height: bring it down (Esc), then read the sources of the glory number.
    await page.keyboard.press('Escape');
    await glory.click();
    await expect(sourcesWin.locator('[data-row="source"]', { hasText: 'Пісні на майдані' })).toHaveCount(1);
  });
});

// --- reload ------------------------------------------------------------------------------------------------------

test.describe('M4-17 reload keeps culture and heroes', () => {
  test('ranks and levels from the core save and from the UI survive a reload', async ({ page }) => {
    const s0 = fresh();
    let state: GameState = {
      ...s0,
      village: withLevels(s0.village, { tavern: 1 }),
      currencies: { ...s0.currencies, glory: Big.from(1e9) },
      story: { seen: [...LAND1_BEATS] },
      heroes: { otaman: 3, kobzar: 2 },
      // The save gate: the counters are at least the ranks and levels held (otaman 2 + kobzar 1).
      stats: { ...s0.stats, heroLevels: 3 },
    };
    state = act(state, { type: 'buyCulture', id: 'music.dumy' }, 'CultureBought');
    state = act(state, { type: 'buyCulture', id: 'music.dumy' }, 'CultureBought');
    state = act(state, { type: 'levelHero', id: 'otaman', mode: 1 }, 'HeroLevelled');
    expect(state.culture).toEqual({ 'music.dumy': 2 });
    expect(state.heroes).toEqual({ otaman: 4, kobzar: 2 });

    await openGame(page, state, T0 + SETTLE_MS);
    await page.getByRole('tab', { name: 'Культура' }).click();
    await openFull(page);
    await expect(page.locator('[data-hero="otaman"]')).toContainText('Рів. 4/');
    await expect(page.locator('[data-node="music.dumy"]')).toHaveAccessibleName(/: ранг 2 з /);

    // Then the player learns a node and levels the Кобзар through the UI.
    await page.locator('[data-node="music.maidan"]').click();
    await page
      .locator('[data-card="music.maidan"]')
      .getByRole('button', { name: /^Вивчити «Пісні на майдані»/ })
      .click();
    await page
      .locator('[data-hero="kobzar"]')
      .getByRole('button', { name: /^Підвищити «Кобзар»/ })
      .click();
    const before = await gameState(page);
    expect(before.culture).toEqual({ 'music.dumy': 2, 'music.maidan': 1 });
    expect(before.heroes).toEqual({ otaman: 4, kobzar: 3 });

    // The player leaves (the page saves) and the page loads again.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.reload();
    await waitReady(page);
    const after = await gameState(page);
    expect(after.culture).toEqual(before.culture);
    expect(after.heroes).toEqual(before.heroes);

    await page.getByRole('tab', { name: 'Культура' }).click();
    await openFull(page);
    await expect(page.locator('[data-hero="otaman"]')).toContainText('Рів. 4/');
    await expect(page.locator('[data-hero="kobzar"]')).toContainText('Рів. 3/');
    await expect(page.locator('[data-node="music.maidan"]')).toHaveAccessibleName(/: ранг 1 з /);
  });
});

// --- raids -------------------------------------------------------------------------------------------------------

const TIER = 'h1';
const TIER_NAME = 'Застава';
const HERO_LEVEL = 10;

const kharakternyk = HEROES.find((h) => h.id === 'kharakternyk');
const perLevel = kharakternyk?.effects.find((e) => e.kind === 'raidTime')?.perRank ?? 0;

/** A raid sent through the map; the card's text is returned (it names the shortening). */
async function sendFromMap(page: Page): Promise<string> {
  await page.getByRole('tab', { name: 'Січ' }).click();
  await page.getByRole('button', { name: 'Загін 1: обрати похід' }).click();
  const map = page.getByRole('dialog', { name: /^Мапа походів/ });
  await expect(map).toBeVisible();
  await map
    .getByRole('group', { name: 'Походи дня' })
    .getByRole('button', { name: new RegExp(`^${TIER_NAME}, `) })
    .click();
  const card = map.getByRole('region', { name: new RegExp(`^${TIER_NAME} — `) });
  const text = await card.innerText();
  await map.getByRole('button', { name: new RegExp(`^Вирушити: ${TIER_NAME} — .*, загін 1$`) }).click();
  await expect(map).toBeHidden();
  return text;
}

function armyState(heroes: GameState['heroes']): GameState {
  const s0 = fresh();
  return {
    ...s0,
    army: { infantry: ARMY },
    stats: {
      ...s0.stats,
      hires: ARMY,
      heroLevels: Object.values(heroes).reduce((n, level) => n + level - 1, 0),
    },
    story: { seen: [...LAND1_BEATS] },
    heroes,
  };
}

async function runningRaid(page: Page): Promise<RaidRoll> {
  const slot = (await gameState(page)).raids.slots[0];
  if (slot?.kind !== 'running') throw new Error(`slot 1 is ${slot?.kind ?? 'missing'}, not running`);
  return slot.raid;
}

test.describe('M4-17 the Характерник shortens raids', () => {
  const full = raidTier(TIER).durationSec * 1000;

  test('without him a raid takes the tier’s full time', async ({ page }) => {
    await openGame(page, armyState({}), T0 + SETTLE_MS);
    const card = await sendFromMap(page);
    expect(card).not.toContain('Характерник');
    const raid = await runningRaid(page);
    expect(raid.returnAt - raid.startedAt).toBe(full);
  });

  test('with him (level 10) the same raid returns sooner, by his content share', async ({ page }) => {
    expect(perLevel).toBeGreaterThan(0);
    await openGame(page, armyState({ kharakternyk: HERO_LEVEL }), T0 + SETTLE_MS);
    const card = await sendFromMap(page);
    expect(card).toContain('Характерник');
    const raid = await runningRaid(page);
    const took = raid.returnAt - raid.startedAt;
    expect(took).toBeLessThan(full);
    // The time is fixed at the start: ceil(duration × (1 − share × level)), a millisecond of float slack.
    expect(Math.abs(took - full * (1 - perLevel * HERO_LEVEL))).toBeLessThanOrEqual(1);
  });
});
