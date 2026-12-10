// M5-20 time-driven flows on Playwright's fake clock (plan M5-20; SPEC §3.6 tribute, §3.7 nets, §3.8 offline):
// - the tribute of the lands of the kin piles up with the time away, is capped, and «Забрати» pays exactly the pool the
//   core counts for the moment of the claim;
// - a net set before the tab left is full at the same moment, with the same catch and ducats, whether the tab stayed open
//   (ticks of a few seconds, `advance`) or was hidden for the same span (`applyOffline`) — both equal the core's
//   own state at that moment, and the haul through the UI grants what the net holds;
// - both nets full: «Витягти все · 2» (M5-21 #16) grants the sum of what the two nets hold, and frees both.
// Presets are memory-only: the saves are made in Node with the preset's builder and the real actions, then seeded once.
// A paused clock holds a lazy chunk's Suspense commit (testing.md): the tab and the block are opened before the pause.
import type { Page } from '@playwright/test';
import { OFFLINE } from '../../../src/content/economy.ts';
import { PRESTIGE } from '../../../src/content/prestige.ts';
import { STORY_BEATS } from '../../../src/content/story.ts';
import { NETS } from '../../../src/content/villages/velykyi-luh.ts';
import { isNetsVillage, tone, type NetSlot } from '../../../src/core/systems/village-mechanics/nets.ts';
import { applyNets } from '../../../src/core/systems/village-mechanics/nets-actions.ts';
import { advance } from '../../../src/core/advance.ts';
import type { Big } from '../../../src/core/big.ts';
import { encodeSave } from '../../../src/core/save/serialize.ts';
import type { GameState } from '../../../src/core/state.ts';
import { tributePool } from '../../../src/core/systems/prestige.ts';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { gameState } from '../helpers/gameState.ts';
import { expect, test } from '../helpers/test.ts';
import { waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });
test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

const T0 = FROZEN_NOW;
const HOUR = 3_600_000;
const URL = '/?time=13:00&still&seed=1&ui=1&lang=uk';

async function seedOnce(page: Page, text: string): Promise<void> {
  await page.addInitScript((save) => {
    if (sessionStorage.getItem('m5.seeded') !== null) return;
    sessionStorage.setItem('m5.seeded', '1');
    localStorage.setItem('ck.save_a', save);
  }, text);
}

async function setVisibility(page: Page, state: 'visible' | 'hidden'): Promise<void> {
  await page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

/** Closes the return window a long step brings, if it came (it is how the tab says «ви були відсутні»). */
async function closeReturn(page: Page): Promise<void> {
  const window = page.getByRole('dialog', { name: 'З поверненням!' });
  await expect(window).toBeVisible();
  await window.getByRole('button', { name: 'Забрати' }).click();
  await expect(window).toBeHidden();
}

/** Stops the clock a few virtual seconds on (every timer to there runs), and returns the moment it stands at. */
async function pauseSoon(page: Page): Promise<number> {
  const at = (await page.evaluate(() => Date.now())) + 5000;
  await page.clock.pauseAt(at);
  return at;
}

const near = (a: Big, b: Big, rel = 1e-9): void => {
  const scale = Math.max(Math.abs(a.toNumber()), Math.abs(b.toNumber()), 1);
  expect(Math.abs(a.sub(b).toNumber()) / scale, `${a.toString()} vs ${b.toString()}`).toBeLessThanOrEqual(rel);
};

test.describe('M5-20 tribute on a fake clock', () => {
  test('piles up with the time away, is capped, and «Забрати» pays the pool of that moment', async ({ page }) => {
    await seedOnce(page, encodeSave(presetState('moved', 1, T0)));
    await page.clock.install({ time: T0 });
    await page.goto(URL);
    await waitReady(page);
    await page.getByRole('tab', { name: 'Край', exact: true }).click();
    const claim = page.locator('[data-kray] [data-claim]');
    await expect(claim).toBeVisible();
    await page.getByRole('button', { name: 'Шторка' }).click();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

    /** Away for `hours` (the tab open, one long step), back, the clock stopped; the pool the core counts now. */
    const away = async (hours: number): Promise<{ state: GameState; now: number }> => {
      await page.clock.fastForward(hours * HOUR);
      await closeReturn(page);
      const now = await pauseSoon(page);
      return { state: await gameState(page), now };
    };
    /** «Забрати»: the glory it paid. */
    const claimed = async (before: GameState, now: number): Promise<Big> => {
      await expect(claim).toBeEnabled();
      await claim.click();
      const after = await gameState(page);
      expect(after.tribute.claimedAt).toBe(now);
      await expect(claim).toBeDisabled();
      return after.currencies.glory.sub(before.currencies.glory);
    };

    // One hour: the pool is the core's, strictly more than nothing; the claim pays it and starts it again.
    const first = await away(1);
    const pool = tributePool(advance(first.state, first.now).state);
    expect(pool.tribute.gt(0)).toBe(true);
    expect(pool.tribute.lt(pool.atCap)).toBe(true);
    near(await claimed(first.state, first.now), pool.tribute);

    // Past the cap: the pool stops at `tributeCapSec` of waiting — a longer absence pays the same.
    await page.clock.resume();
    const capHours = PRESTIGE.tributeCapSec / 3600;
    const long = await away(capHours + 6);
    const poolLong = tributePool(advance(long.state, long.now).state);
    near(poolLong.tribute, poolLong.atCap);
    const paidLong = await claimed(long.state, long.now);
    near(paidLong, poolLong.atCap);
    await page.clock.resume();
    const longer = await away(capHours * 2);
    const poolLonger = tributePool(advance(longer.state, longer.now).state);
    near(await claimed(longer.state, longer.now), poolLonger.atCap);
    // The cap pays the same pool again (the glory rate stands; only the waiting was longer).
    near(poolLonger.atCap, poolLong.atCap);
  });
});

/** The save of land 2 with net 0 set to the shortest тоня at `T0` (the real actions), and what the core holds later. */
function netsSave() {
  const fresh = presetState('moved', 1, T0);
  const set = applyNets(fresh, { type: 'setNets', slot: 0, tone: 'h1' }, T0);
  if (set.events.some((e) => e.type === 'ActionRejected')) throw new Error('setNets refused');
  // «Перша сіть» (a beat paid in income minutes by the first haul) is seen: the haul's purse change is the net's alone.
  const state: GameState = { ...set.state, story: { seen: [...set.state.story.seen, 'velykyi-luh.fishermen'] } };
  const span = tone('h1').durationSec * 1000 + OFFLINE.returnMinSec * 1000;
  const later = advance(state, T0 + span).state;
  const v = later.village;
  if (!isNetsVillage(v)) throw new Error('not a land of nets');
  const slot = v.mechanic.slots[0];
  if (slot?.kind !== 'ready') throw new Error(`the oracle's net is not ready: ${slot?.kind ?? 'none'}`);
  return { save: encodeSave(state), span, net: slot.net, tone: tone('h1') };
}

const slotOf = (s: GameState): NetSlot | undefined => {
  const v = s.village;
  return isNetsVillage(v) ? v.mechanic.slots[0] : undefined;
};

test.describe('M5-20 nets: online = offline', () => {
  const sameNet = (slot: NetSlot | undefined, want: ReturnType<typeof netsSave>['net']): void => {
    if (slot?.kind !== 'ready') throw new Error(`the net is ${slot?.kind ?? 'missing'}, not ready`);
    expect(slot.net.tone).toBe(want.tone);
    expect(slot.net.setAt).toBe(want.setAt);
    expect(slot.net.until).toBe(want.until);
    expect(slot.net.catch).toBe(want.catch);
    near(slot.net.ducats, want.ducats);
  };

  /** The net back and hauled through the block: it grants what it holds, and the slot is free. */
  const haul = async (page: Page, want: ReturnType<typeof netsSave>['net']): Promise<void> => {
    const before = await gameState(page);
    await page.getByRole('button', { name: /^Витягти сіть 1/u }).click();
    const after = await gameState(page);
    near(after.currencies.ducats.sub(before.currencies.ducats), want.ducats);
    const nets = (s: GameState) => (isNetsVillage(s.village) ? s.village.mechanic.catchTotal : Number.NaN);
    expect(nets(after) - nets(before)).toBeCloseTo(want.catch, 9);
    expect(slotOf(after)?.kind).toBe('idle');
  };

  test('the tab stays open: ticks of a few seconds fill the net at its `until`, not before', async ({ page }) => {
    const o = netsSave();
    await seedOnce(page, o.save);
    await page.clock.install({ time: T0 });
    await page.goto(URL);
    await waitReady(page);
    await expect(page.getByRole('region', { name: 'Сіті' })).toBeVisible();
    expect(slotOf(await gameState(page))?.kind).toBe('set');

    // Steps under `onlineGapSec`: every tick is `advance`, none is an absence.
    const stepMs = (OFFLINE.onlineGapSec - 1) * 1000;
    const until = o.net.until;
    const early = until - 2 * 60_000;
    let now = await page.evaluate(() => Date.now());
    while (now < early) {
      await page.clock.fastForward(Math.min(stepMs, early - now));
      now = await page.evaluate(() => Date.now());
    }
    expect(slotOf(await gameState(page))?.kind, 'two minutes before it is due').toBe('set');
    while (now < T0 + o.span) {
      await page.clock.fastForward(Math.min(stepMs, T0 + o.span - now));
      now = await page.evaluate(() => Date.now());
    }
    await expect(page.getByRole('dialog', { name: 'З поверненням!' })).toHaveCount(0);
    sameNet(slotOf(await gameState(page)), o.net);
    await pauseSoon(page);
    await haul(page, o.net);
  });

  test('the tab hidden for the same span: the same net, the same haul', async ({ page }) => {
    const o = netsSave();
    await seedOnce(page, o.save);
    await page.clock.install({ time: T0 });
    await page.goto(URL);
    await waitReady(page);
    await expect(page.getByRole('region', { name: 'Сіті' })).toBeVisible();
    expect(slotOf(await gameState(page))?.kind).toBe('set');

    await setVisibility(page, 'hidden');
    const left = await gameState(page);
    expect(left.time.lastSeen).toBeLessThan(T0 + o.span);
    // The same moment the open tab reached, in one jump: nothing ticks while the tab is hidden.
    await page.clock.pauseAt(T0 + o.span);
    await setVisibility(page, 'visible');
    await closeReturn(page);
    sameNet(slotOf(await gameState(page)), o.net);
    await haul(page, o.net);
  });
});

/** Land 2 with both nets open and set to the shortest тоня at `T0` (the real actions); what they hold when both are in. */
function bothNetsSave() {
  const fresh = presetState('moved', 1, T0);
  const v = fresh.village;
  if (!isNetsVillage(v)) throw new Error('not a land of nets');
  const two = NETS.steps.find((x) => x.nets >= 2)?.fromCatch ?? Number.NaN;
  // The catch that opens the second net; every beat of land 2 seen: the purse change is the nets' alone.
  const opened: GameState = {
    ...fresh,
    village: { ...v, mechanic: { ...v.mechanic, catchTotal: two } },
    story: {
      seen: [
        ...fresh.story.seen,
        ...STORY_BEATS.filter((b) => b.land === 'velykyi-luh' && !fresh.story.seen.includes(b.id)).map((b) => b.id),
      ],
    },
  };
  let state = opened;
  for (const slot of [0, 1]) {
    const r = applyNets(state, { type: 'setNets', slot, tone: 'h1' }, T0);
    if (r.events.some((e) => e.type === 'ActionRejected')) throw new Error(`setNets ${String(slot)} refused`);
    state = r.state;
  }
  const span = tone('h1').durationSec * 1000 + OFFLINE.returnMinSec * 1000;
  const later = advance(state, T0 + span).state;
  const lv = later.village;
  if (!isNetsVillage(lv)) throw new Error('not a land of nets');
  const nets = lv.mechanic.slots.map((x) => (x.kind === 'ready' ? x.net : null));
  const [n0, n1] = nets;
  if (!n0 || !n1) throw new Error('the oracle nets are not both ready');
  return { save: encodeSave(state), span, catch: n0.catch + n1.catch, ducats: n0.ducats.add(n1.ducats) };
}

test.describe('M5-21 nets: «Витягти все»', () => {
  test('both nets full: «Витягти все · 2» grants the sum of both and frees them', async ({ page }) => {
    const o = bothNetsSave();
    await seedOnce(page, o.save);
    await page.clock.install({ time: T0 });
    await page.goto(URL);
    await waitReady(page);
    const block = page.getByRole('region', { name: 'Сіті' });
    await expect(block).toBeVisible();
    await expect(block.getByRole('button', { name: /^Витягти все/u })).toHaveCount(0);

    await setVisibility(page, 'hidden');
    await page.clock.pauseAt(T0 + o.span);
    await setVisibility(page, 'visible');
    await closeReturn(page);
    const before = await gameState(page);
    const all = block.getByRole('button', { name: /^Витягти все · 2/u });
    await expect(all).toHaveText('Витягти все · 2');
    await all.click();
    const after = await gameState(page);
    near(after.currencies.ducats.sub(before.currencies.ducats), o.ducats);
    const caught = (s: GameState) => (isNetsVillage(s.village) ? s.village.mechanic.catchTotal : Number.NaN);
    expect(caught(after) - caught(before)).toBeCloseTo(o.catch, 9);
    const kinds = isNetsVillage(after.village) ? after.village.mechanic.slots.map((x) => x.kind) : [];
    expect(kinds).toEqual(['idle', 'idle']);
    await expect(all).toHaveCount(0);
  });
});
