// The «Край» tab's lock and the reasons of its red dot (plan M5-15; SPEC §6.1 «Край у M5», Q10): in land 1 the tab
// opens with the church, from land 2 on always; `krayWhy` names each reason apart (the UI hides the dot for reasons the
// player already saw on the tab and lights it again only for a new one — M5-09 input (a)).
import { describe, expect, it } from 'vitest';
import { LEGACY_NODES, legacyPrice } from '../../../src/content/legacy-tree.ts';
import { KRAY_OPENS, PRESTIGE } from '../../../src/content/prestige.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { applyPrestige } from '../../../src/core/systems/prestige.ts';
import { KRAY_BLOOM_BIT, KRAY_TRIBUTE_BIT, KRAY_NODE_BIT, tabMarks } from '../../../src/core/tab-selectors.ts';
import { steadyModifiers } from '../../../src/core/modifiers.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';
import { krayView } from '../../../src/core/kray-selectors.ts';
import { landOf } from '../../../src/content/lands.ts';
import { SICH_BUILDINGS } from '../../../src/content/sich.ts';
import { bloomed, bloomedLand2, moved, SEC, T0 } from './prestige-states.ts';

const withChurch = (s: GameState, level: number): GameState => ({
  ...s,
  village: { ...s.village, sichLevels: { ...s.village.sichLevels, [KRAY_OPENS.id]: level } },
});
const withRegalia = (s: GameState, regalia: number): GameState => ({ ...s, currencies: { ...s.currencies, regalia } });
const waited = (s: GameState, sec: number): GameState => ({
  ...s,
  tribute: { claimedAt: s.time.lastSeen - sec * SEC },
});
const allBought = (s: GameState): GameState => ({
  ...s,
  legacyTree: Object.fromEntries(LEGACY_NODES.map((n) => [n.id, Math.max(1, s.legacyTree[n.id] ?? 0)])),
});

describe('tabMarks.krayLock (Q10): land 1 opens «Край» with the church, land 2 always', () => {
  it('a fresh land 1 is locked; the church at its level opens it', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    expect(tabMarks(s, true).krayLock).toBe(true);
    expect(tabMarks(withChurch(s, KRAY_OPENS.level - 1), false).krayLock).toBe(true);
    expect(tabMarks(withChurch(s, KRAY_OPENS.level), false).krayLock).toBe(false);
  });

  it('land 2 is open from the move on, its own church never built', () => {
    const s = withChurch(moved(3), 0);
    expect(tabMarks(s, true).krayLock).toBe(false);
  });
});

describe('tabMarks.krayWhy: each reason of the dot apart, whatever the sheet', () => {
  it('none: 0; the sheet’s state never changes it (the dot is the sheet’s, the reasons are the game’s)', () => {
    const s = allBought(moved(2));
    expect(tabMarks(s, true).krayWhy).toBe(0);
    const due = waited(s, PRESTIGE.tributeMarkSec);
    expect(tabMarks(due, true).krayWhy).not.toBe(0);
    expect(tabMarks(due, false).krayWhy).toBe(tabMarks(due, true).krayWhy);
  });

  it('the Bloom, the tribute and each legacy node are different reasons (bits that never overlap)', () => {
    const bloom = tabMarks(allBought(bloomed(3)), true).krayWhy;
    const base = { ...allBought(moved(4)), legacyTree: {} };
    const tribute = tabMarks(waited(allBought(moved(4)), PRESTIGE.tributeMarkSec), true).krayWhy;
    const nodes = LEGACY_NODES.map((n) => {
      const others = Object.fromEntries(LEGACY_NODES.filter((o) => o.id !== n.id).map((o) => [o.id, 1]));
      return tabMarks(withRegalia({ ...base, legacyTree: others }, legacyPrice(n, 0)), true).krayWhy;
    });
    const all = [bloom, tribute, ...nodes];
    for (const w of all) expect(w).not.toBe(0);
    for (let i = 0; i < all.length; i += 1)
      for (let j = i + 1; j < all.length; j += 1)
        expect((all[i] ?? 0) & (all[j] ?? 0), `${String(i)} vs ${String(j)}`).toBe(0);
  });

  it('a reason goes out with its action: «Забрати» clears the tribute bit and leaves the others', () => {
    const s = waited({ ...moved(4), legacyTree: {} }, PRESTIGE.tributeMarkSec);
    const cheapest = LEGACY_NODES.reduce((a, b) => (legacyPrice(b, 0) < legacyPrice(a, 0) ? b : a));
    const rich = withRegalia(s, legacyPrice(cheapest, 0));
    const before = tabMarks(rich, true).krayWhy;
    const r = applyPrestige(rich, { type: 'claimTribute' }, rich.time.lastSeen);
    const after = tabMarks(r.state, true).krayWhy;
    expect(before & KRAY_TRIBUTE_BIT).toBe(KRAY_TRIBUTE_BIT);
    expect(after).not.toBe(0);
    expect(after).toBe(before & ~KRAY_TRIBUTE_BIT);
  });

  it('land 2 at its Bloom with no next land in the build: no Bloom bit', () => {
    const s = allBought(bloomedLand2(1));
    expect(tabMarks(s, true).krayWhy & KRAY_BLOOM_BIT).toBe(0);
    expect(tabMarks(allBought(bloomed(1)), true).krayWhy & KRAY_BLOOM_BIT).toBe(KRAY_BLOOM_BIT);
  });

  it('the tribute piled up with no glory income (no army): no tribute bit — «Забрати» would pay nothing', () => {
    const s = waited({ ...allBought(moved(4)), army: { infantry: 0 } }, PRESTIGE.tributeMarkSec);
    if (!gloryRate(s, steadyModifiers(s)).isZero()) throw new Error('test setup: glory income expected 0');
    expect(tabMarks(s, true).krayWhy & KRAY_TRIBUTE_BIT).toBe(0);
    const paid = waited(allBought(moved(4)), PRESTIGE.tributeMarkSec);
    expect(tabMarks(paid, true).krayWhy & KRAY_TRIBUTE_BIT).toBe(KRAY_TRIBUTE_BIT);
  });

  it('every reason has a bit of its own within a 31-bit int: the two plus one per legacy node', () => {
    expect(LEGACY_NODES.length + 2).toBeLessThanOrEqual(31);
    const bits = [KRAY_BLOOM_BIT, KRAY_TRIBUTE_BIT, ...LEGACY_NODES.map((_, i) => KRAY_NODE_BIT << i)];
    expect(bits.reduce((a, b) => a | b, 0)).toBe(2 ** bits.length - 1);
  });
});

describe('krayView names its lowest buildings (the Bloom rows, M5-15)', () => {
  it('the farm row’s name is the land’s building; the Sich row’s the Sich building, its land’s own special', () => {
    for (const s of [createInitialState({ seed: 2, now: T0 }), moved(2)]) {
      const v = krayView(s);
      const land = landOf(s.village.id);
      expect(v.farmLowestNameKey).toBe(land.buildings.find((b) => b.id === v.farmLowest)?.nameKey);
      const sich = SICH_BUILDINGS.find((b) => b.id === v.sichLowest);
      expect(v.sichLowestNameKey).toBe(v.sichLowest === 'special' ? land.sichSpecial.nameKey : sich?.nameKey);
    }
    // The special itself (land 2's «Рибальські коші»): every other Sich building above it.
    const s = moved(2);
    const sichLevels = Object.fromEntries(
      Object.keys(s.village.sichLevels).map((id) => [id, id === 'special' ? 0 : 30]),
    );
    const v = krayView({ ...s, village: { ...s.village, sichLevels: { ...s.village.sichLevels, ...sichLevels } } });
    expect(v.sichLowest).toBe('special');
    expect(v.sichLowestNameKey).toBe(landOf('velykyi-luh').sichSpecial.nameKey);
  });
});
