// The legacy tree and the tribute (plan M5-08; SPEC §3.6 «Модель M5»; ADR 018; Q5, Q7): `buyLegacy` pays
// `legacyPrice` regalia rank by rank (refusals `max`, `regalia`); `claimTribute` pays
// `min(lastSeen − claimedAt, tributeCapSec)` × lands × minutes of steady glory, starts the pool again at `lastSeen`,
// and a clock set back gives nothing.
import { describe, expect, it } from 'vitest';
import { LEGACY_NODE_IDS, LEGACY_NODES, legacyPrice } from '../../../src/content/legacy-tree.ts';
import { PRESTIGE } from '../../../src/content/prestige.ts';
import { applyAction } from '../../../src/core/actions.ts';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { steadyModifiers } from '../../../src/core/modifiers.ts';
import type { GameState } from '../../../src/core/state.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';
import { tributeGlory } from '../../../src/core/systems/prestige.ts';
import { bloomed, HOUR, moved, SEC } from './prestige-states.ts';

const rejected = (events: readonly GameEvent[]) =>
  events.flatMap((e) => (e.type === 'ActionRejected' ? [e.reason] : []));
const relDiff = (a: Big, b: Big): number => (b.isZero() ? (a.isZero() ? 0 : 1) : Math.abs(a.sub(b).div(b).toNumber()));
/** `s` with its tribute pool begun `sec` seconds before its clock. */
const waited = (s: GameState, sec: number): GameState => ({
  ...s,
  tribute: { claimedAt: s.time.lastSeen - sec * SEC },
});

describe('buyLegacy (Q5)', () => {
  it('each rank costs legacyPrice regalia, up to the max; LegacyBought; the counter grows', () => {
    for (const node of LEGACY_NODES) {
      let s: GameState = { ...moved(1, { chest: 0 }), legacyTree: {} };
      const total = Array.from({ length: node.maxRank }, (_, r) => legacyPrice(node, r)).reduce((a, b) => a + b, 0);
      s = { ...s, currencies: { ...s.currencies, regalia: total }, stats: { ...s.stats, regaliaEarned: total + 99 } };
      for (let r = 0; r < node.maxRank; r++) {
        const r0 = applyAction(s, { type: 'buyLegacy', id: node.id }, s.time.lastSeen);
        expect(r0.events).toContainEqual({ type: 'LegacyBought', id: node.id, from: r, to: r + 1 });
        expect(r0.state.currencies.regalia).toBe(s.currencies.regalia - legacyPrice(node, r));
        expect(r0.state.legacyTree[node.id]).toBe(r + 1);
        expect(r0.state.stats.legacyRanks).toBe(s.stats.legacyRanks + 1);
        s = r0.state;
      }
      expect(s.currencies.regalia).toBe(0);
      const max = applyAction(s, { type: 'buyLegacy', id: node.id }, s.time.lastSeen);
      expect(rejected(max.events)).toEqual(['max']);
    }
  });

  it('one regalia short: refused (regalia), nothing changes', () => {
    const s0 = moved(2, { chest: 0 });
    for (const id of LEGACY_NODE_IDS) {
      const node = LEGACY_NODES.find((n) => n.id === id);
      if (!node) throw new Error('content');
      const s: GameState = {
        ...s0,
        legacyTree: {},
        currencies: { ...s0.currencies, regalia: legacyPrice(node, 0) - 1 },
      };
      const r = applyAction(s, { type: 'buyLegacy', id }, s.time.lastSeen);
      expect(rejected(r.events)).toEqual(['regalia']);
      expect(r.state).toBe(s);
    }
  });
});

describe('claimTribute (Q7)', () => {
  const s0 = moved(5);
  /** What the claim pays after `h` hours with `lands` lands of the kin (a formula check: the gate allows one land here). */
  const paid = (h: number, lands = 1): Big => {
    const s = waited(s0, h * 3600);
    const more = {
      ...s,
      completedVillages: Array.from({ length: lands }, () => s.completedVillages[0]).flatMap((c) => (c ? [c] : [])),
    };
    const ev = applyAction(more, { type: 'claimTribute' }, more.time.lastSeen).events.find(
      (e) => e.type === 'TributeClaimed',
    );
    if (ev?.type !== 'TributeClaimed') throw new Error(`no TributeClaimed at ${String(h)} h`);
    return ev.glory;
  };

  it('no land of the kin: locked; nothing piled up: notReady', () => {
    const land1 = bloomed(5);
    expect(rejected(applyAction(land1, { type: 'claimTribute' }, land1.time.lastSeen).events)).toEqual(['locked']);
    const now = waited(s0, 0);
    expect(rejected(applyAction(now, { type: 'claimTribute' }, now.time.lastSeen).events)).toEqual(['notReady']);
  });

  it('grows with the time waited and the lands, up to tributeCapSec, then flat', () => {
    const capH = PRESTIGE.tributeCapSec / 3600;
    const full = paid(capH);
    expect(full.gt(0)).toBe(true);
    expect(relDiff(paid(capH / 2), full.div(2))).toBeLessThan(1e-12);
    expect(relDiff(paid(1).mul(capH), full)).toBeLessThan(1e-12);
    expect(relDiff(paid(capH, 2), full.mul(2))).toBeLessThan(1e-12);
    for (const h of [capH + 1, capH * 3]) expect(paid(h).eq(full), `${String(h)} h`).toBe(true);
  });

  it('one land, one hour: tributeGloryMinPerHour minutes of the steady glory rate, into the purse; claimedAt = lastSeen', () => {
    const s = waited(s0, 3600);
    const perSec = gloryRate(s, steadyModifiers(s));
    expect(perSec.gt(0)).toBe(true);
    // 5 minutes per hour → 5 × 60 s of glory income (content value read, the arithmetic by hand).
    const want = perSec.mul(PRESTIGE.tributeGloryMinPerHour * 60);
    expect(relDiff(paid(1), want)).toBeLessThan(1e-12);
    const r = applyAction(s, { type: 'claimTribute' }, s.time.lastSeen);
    expect(relDiff(r.state.currencies.glory, s.currencies.glory.add(want))).toBeLessThan(1e-12);
    expect(r.state.tribute.claimedAt).toBe(s.time.lastSeen);
    expect(r.state.tribute.claimedAt).toBeLessThanOrEqual(r.state.time.lastSeen);
  });

  it('a clock set back gives nothing: the pool is read at lastSeen, a second claim is refused', () => {
    const s = waited(s0, 3 * 3600);
    const back = applyAction(s, { type: 'claimTribute' }, s.time.lastSeen - 10 * HOUR);
    const fair = applyAction(s, { type: 'claimTribute' }, s.time.lastSeen);
    expect(back.state).toEqual(fair.state);
    const again = applyAction(back.state, { type: 'claimTribute' }, s.time.lastSeen - 5 * HOUR);
    expect(rejected(again.events)).toEqual(['notReady']);
    // A pool start after the clock (a crafted save) is no debt and no gift.
    expect(tributeGlory({ ...s, tribute: { claimedAt: s.time.lastSeen + HOUR } }).isZero()).toBe(true);
  });
});
