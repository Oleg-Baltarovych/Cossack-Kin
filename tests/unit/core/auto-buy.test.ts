// «Господар» (plan M5-08, Q5; SPEC §3.6; ADR 018): a pure `autoBuyStep(state, now)` buys one level of the cheapest
// building of the land when its legacy rank is learned and `settings.autoBuy` is on; the store calls it at the rank's
// cadence while the game runs — never `advance`, so an absence buys nothing.
import { describe, expect, it } from 'vitest';
import { FARM } from '../../../src/content/economy.ts';
import { landOf } from '../../../src/content/lands.ts';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { applyAction } from '../../../src/core/actions.ts';
import { autoBuyEveryMs, autoBuyStep } from '../../../src/core/auto-buy.ts';
import { Big } from '../../../src/core/big.ts';
import { cost } from '../../../src/core/economy.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { collectModifiers } from '../../../src/core/modifiers.ts';
import type { GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { HOUR, moved, SEC } from './prestige-states.ts';

const STEWARD = LEGACY_NODES.find((n) => n.effect.kind === 'autoBuy');
const EVERY = STEWARD?.effect.kind === 'autoBuy' ? STEWARD.effect.everySec : [];

function steward(rank: number, opts: { ducats?: number; on?: boolean } = {}): GameState {
  const s = moved(7);
  if (!STEWARD) throw new Error('content');
  return {
    ...s,
    legacyTree: rank > 0 ? { [STEWARD.id]: rank } : {},
    stats: { ...s.stats, legacyRanks: rank },
    currencies: { ...s.currencies, ducats: Big.from(opts.ducats ?? 1e12) },
    settings: { ...s.settings, autoBuy: opts.on ?? true },
  };
}

/** The land's building whose next level is cheapest now (content order on a tie). */
function cheapest(s: GameState) {
  const land = landOf(s.village.id);
  const mult = collectModifiers(s, s.time.lastSeen).costMult;
  let best = null;
  let price = Big.ZERO;
  for (const b of land.buildings) {
    const lv = levelOf(s.village, b.id);
    if (lv >= FARM.levelMax) continue;
    const p = cost(b, lv, land.scale, mult);
    if (best === null || p.lt(price)) [best, price] = [b, p];
  }
  return { best, price };
}

describe('autoBuyStep (Q5)', () => {
  it('no rank, or the switch off: nothing, no cadence', () => {
    for (const s of [steward(0), steward(2, { on: false })]) {
      expect(autoBuyEveryMs(s)).toBeNull();
      expect(autoBuyStep(s, s.time.lastSeen)).toBeNull();
    }
  });

  it('rank r: its interval; one level of the cheapest building, as the buy action would', () => {
    for (let r = 1; r <= EVERY.length; r++) {
      const s = steward(r);
      expect(autoBuyEveryMs(s)).toBe((EVERY[r - 1] ?? 0) * SEC);
      const { best } = cheapest(s);
      if (!best) throw new Error('test setup');
      const got = autoBuyStep(s, s.time.lastSeen);
      const want = applyAction(s, { type: 'buyBuilding', id: best.id, mode: 1 }, s.time.lastSeen);
      expect(got).toEqual(want);
      expect(got?.events).toContainEqual(expect.objectContaining({ type: 'BuildingUpgraded', id: best.id }));
    }
  });

  it('a clock behind: prices and buys at lastSeen, as the buy action does', () => {
    const s = steward(1);
    const behind = s.time.lastSeen - 10 * SEC;
    const { best } = cheapest(s);
    if (!best) throw new Error('test setup');
    const got = autoBuyStep(s, behind);
    expect(got).toEqual(applyAction(s, { type: 'buyBuilding', id: best.id, mode: 1 }, behind));
    expect(got?.events.some((e) => e.type === 'ActionRejected')).toBe(false);
  });

  it('the cheapest unaffordable: nothing (it never buys a dearer one instead)', () => {
    const s0 = steward(1);
    const { price } = cheapest(s0);
    const s = { ...s0, currencies: { ...s0.currencies, ducats: price.mul(0.5) } };
    expect(autoBuyStep(s, s.time.lastSeen)).toBeNull();
  });
});

describe('the store runs «Господар» while the game is open', () => {
  it('a buy per interval of ticks; an absence (resume) buys nothing for the gap', () => {
    const s = steward(1);
    const every = autoBuyEveryMs(s) ?? 0;
    const store = createStore(s);
    const t0 = s.time.lastSeen;
    const bought = () => store.getState().stats.purchases - s.stats.purchases;
    // The first tick starts the cadence.
    for (let t = t0 + 100; t <= t0 + 100 + every * 3; t += 100) store.tick(t);
    expect(bought()).toBe(3);
    // Away for an hour: the return counts income only; the cadence starts again from the return.
    const back = t0 + 100 + every * 3 + HOUR;
    store.resume(back);
    expect(bought()).toBe(3);
    store.tick(back + every - 100);
    expect(bought()).toBe(3);
    store.tick(back + every);
    expect(bought()).toBe(4);
  });

  it('the switch is a setting (setSettings autoBuy), the rest of the settings kept', () => {
    const s = steward(1);
    const off = applyAction(s, { type: 'setSettings', autoBuy: false }, s.time.lastSeen).state;
    expect(off.settings).toEqual({ ...s.settings, autoBuy: false });
    expect(autoBuyEveryMs(off)).toBeNull();
    const kept = applyAction(off, { type: 'setSettings', lang: 'en' }, s.time.lastSeen).state;
    expect(kept.settings.autoBuy).toBe(false);
  });

  it('a load (replace) starts the cadence again: no buy at the old due time', () => {
    const s = steward(1);
    const every = autoBuyEveryMs(s) ?? 0;
    const store = createStore(s);
    const t0 = s.time.lastSeen;
    store.tick(t0 + 100);
    store.tick(t0 + every - 100);
    store.replace(s);
    store.tick(t0 + every + 100);
    expect(store.getState().stats.purchases).toBe(s.stats.purchases);
    store.tick(t0 + 2 * every + 100);
    expect(store.getState().stats.purchases).toBe(s.stats.purchases + 1);
  });

  it('the switch off: ticks never buy', () => {
    const s = steward(3, { on: false });
    const store = createStore(s);
    for (let t = s.time.lastSeen + 1000; t <= s.time.lastSeen + 120 * SEC; t += 1000) store.tick(t);
    expect(store.getState().stats.purchases).toBe(s.stats.purchases);
  });
});
