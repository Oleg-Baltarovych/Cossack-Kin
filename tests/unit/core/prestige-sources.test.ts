// The sources of resettling (plan M5-08; SPEC §3.6 «Модель M5», §9.6; ADR 018): the legacy tree (`legacy`), the lands
// of the kin (`lands`) and land 2's passive «тиха вода» (`land`) are `ModSource`s at the end of `modifierSources`, so
// the breakdown shows them and its value is the field; glory prices × the land's `gloryScale` at the action level; and
// land 2 with every source keeps the offline equivalence.
import { describe, expect, it } from 'vitest';
import { CULTURE_NODES } from '../../../src/content/culture.ts';
import { OFFLINE, SICH } from '../../../src/content/economy.ts';
import { HEROES } from '../../../src/content/heroes.ts';
import { landOf } from '../../../src/content/lands.ts';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { PRESTIGE } from '../../../src/content/prestige.ts';
import { SICH_BUILDINGS } from '../../../src/content/sich.ts';
import { applyAction } from '../../../src/core/actions.ts';
import { advance } from '../../../src/core/advance.ts';
import { withLevels } from '../../../src/core/levels.ts';
import { Big } from '../../../src/core/big.ts';
import { modifierBreakdown } from '../../../src/core/culture-selectors.ts';
import { cost } from '../../../src/core/economy.ts';
import { collectModifiers, modifierSources, steadyModifiers, type ScalarField } from '../../../src/core/modifiers.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import type { GameState } from '../../../src/core/state.ts';
import { culturePrice, heroPrice } from '../../../src/core/systems/culture.ts';
import { bloomed, HOUR, moved, SEC } from './prestige-states.ts';

const LAND2 = landOf('velykyi-luh');
const relDiff = (a: Big, b: Big): number => (b.isZero() ? (a.isZero() ? 0 : 1) : Math.abs(a.sub(b).div(b).toNumber()));
const close = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;
const rankOf = (kind: string): number => {
  const n = LEGACY_NODES.find((x) => x.effect.kind === kind);
  return n?.maxRank ?? 0;
};

/** Land 2 after a move, with every legacy node that is a modifier learned. */
function land2(seed = 6): GameState {
  const s = moved(seed);
  const tree = Object.fromEntries(LEGACY_NODES.map((n) => [n.id, Math.min(2, n.maxRank)]));
  const ranks = Object.values(tree).reduce((a, b) => a + b, 0);
  return { ...s, legacyTree: tree, stats: { ...s.stats, legacyRanks: s.stats.legacyRanks + ranks } };
}

describe('the sources of the move (ADR 018)', () => {
  it('land 2: the passive, the legacy nodes and the lands — the last sources of the list, in that order', () => {
    const s = land2();
    const list = modifierSources(s);
    const kinds = list.map((x) => x.source.kind);
    const firstNew = kinds.findIndex(
      (k) => k === 'legacy' || k === 'lands' || (k === 'land' && s.village.id !== 'khortytsia'),
    );
    expect(firstNew).toBeGreaterThan(0);
    // Nothing of the older kinds after them (appended last: existing snapshots hold).
    for (const k of kinds.slice(firstNew)) expect(['land', 'legacy', 'lands']).toContain(k);
    const passive = LAND2.passive;
    expect(list).toContainEqual({
      field: 'offlineMult',
      source: { kind: 'land', id: LAND2.id },
      share: passive.offlineMult - 1,
    });
    expect(list).toContainEqual({
      field: 'offlineCapSec',
      source: { kind: 'land', id: LAND2.id },
      share: passive.offlineCapSec,
    });
    for (const n of LEGACY_NODES) {
      const e = n.effect;
      if (e.kind !== 'income' && e.kind !== 'offlineCapSec') continue;
      const field: ScalarField = e.kind === 'income' ? 'incomeMult' : 'offlineCapSec';
      expect(list).toContainEqual({
        field,
        source: { kind: 'legacy', id: n.id },
        share: e.perRank * (s.legacyTree[n.id] ?? 0),
      });
    }
    expect(list).toContainEqual({
      field: 'incomeMult',
      source: { kind: 'lands' },
      share: PRESTIGE.tributeIncomeShare * s.completedVillages.length,
    });
  });

  it('land 1 has none of them (no lands, no legacy can be held there)', () => {
    const kinds = modifierSources(bloomed(6)).map((x) => x.source.kind);
    expect(kinds).not.toContain('lands');
    expect(kinds.filter((k) => k === 'land')).toHaveLength(1);
  });

  it('modifierBreakdown = the field, with the tree and the lands in it', () => {
    const s = land2();
    const mods = collectModifiers(s, s.time.lastSeen);
    for (const field of ['incomeMult', 'offlineMult', 'offlineCapSec', 'gloryMult'] as const) {
      const b = modifierBreakdown(s, field);
      expect(b.value).toBe(mods[field]);
      const sum = modifierSources(s)
        .filter((x) => x.field === field)
        .reduce((a, x) => a + x.share, 0);
      expect(close(b.base + sum, b.value), field).toBe(true);
    }
    const income = modifierBreakdown(s, 'incomeMult').sources.map((x) => x.source.kind);
    expect(income).toContain('legacy');
    expect(income).toContain('lands');
    expect(modifierBreakdown(s, 'offlineCapSec').value).toBe(
      OFFLINE.capSec +
        LAND2.passive.offlineCapSec +
        modifierSources(s)
          .filter((x) => x.field === 'offlineCapSec' && x.source.kind !== 'land')
          .reduce((a, x) => a + x.share, 0),
    );
    expect(rankOf('offlineCapSec')).toBeGreaterThan(0);
  });
});

describe('glory prices × gloryScale at the action level (Q12)', () => {
  it('a Sich level, a culture rank and a hero level in land 2 cost × gloryScale of land 1', () => {
    const s0 = land2();
    const rich: GameState = { ...s0, currencies: { ...s0.currencies, glory: Big.from(1e15) } };
    expect(LAND2.gloryScale).toBeGreaterThan(1);
    const kurins = SICH_BUILDINGS.find((b) => b.unlock.kind === 'start');
    if (!kurins) throw new Error('content');
    const sich = applyAction(rich, { type: 'buySich', id: kurins.id, mode: 1 }, rich.time.lastSeen);
    const level = rich.village.sichLevels[kurins.id];
    expect(level).toBeLessThan(SICH.levelMax);
    expect(rich.currencies.glory.sub(sich.state.currencies.glory).eq(cost(kurins, level, LAND2.gloryScale))).toBe(true);
    expect(cost(kurins, level, LAND2.gloryScale).eq(cost(kurins, level, 1).mul(LAND2.gloryScale))).toBe(true);
    // A culture rank: a node whose branch is open by its land-2 unlock.
    const farms = Object.fromEntries(LAND2.buildingIds.map((id) => [id, 25]));
    const open: GameState = {
      ...rich,
      village: { ...withLevels(rich.village, farms), sichLevels: { ...rich.village.sichLevels, church: 25 } },
    };
    const node = CULTURE_NODES.find((n) => n.requires.kind === 'root' && n.branch === 'customs');
    if (!node) throw new Error('content');
    const learnt = applyAction(open, { type: 'buyCulture', id: node.id }, open.time.lastSeen);
    expect(learnt.events.some((e) => e.type === 'CultureBought')).toBe(true);
    const rank = open.culture[node.id] ?? 0;
    const price = culturePrice(node, rank, LAND2.gloryScale, steadyModifiers(open).cultureCostMult);
    expect(relDiff(open.currencies.glory.sub(learnt.state.currencies.glory), price)).toBeLessThan(1e-12);
    // A hero who came.
    const hero = HEROES.find((h) => (rich.heroes[h.id] ?? 0) > 0);
    if (!hero) throw new Error('test setup: a hero came in land 1');
    const lv = rich.heroes[hero.id] ?? 0;
    const up = applyAction(rich, { type: 'levelHero', id: hero.id, mode: 1 }, rich.time.lastSeen);
    expect(
      relDiff(rich.currencies.glory.sub(up.state.currencies.glory), heroPrice(hero, lv, 1, LAND2.gloryScale)),
    ).toBeLessThan(1e-12);
    expect(heroPrice(hero, lv, 1, LAND2.gloryScale).eq(heroPrice(hero, lv, 1, 1).mul(LAND2.gloryScale))).toBe(true);
  });
});

describe('offline equivalence in land 2 with every source (ADR 002)', () => {
  it('2 h in one advance ≈ 0.1 s ticks (< 0.1 %); applyOffline = the integral × offlineMult, capped by offlineCapSec', () => {
    const s = land2();
    const t0 = s.time.lastSeen;
    const end = t0 + 2 * HOUR;
    const once = advance(s, end).state;
    let ticked = s;
    for (let t = t0 + 100; t <= end; t += 100) ticked = advance(ticked, t).state;
    expect(relDiff(ticked.currencies.ducats, once.currencies.ducats)).toBeLessThan(1e-3);
    expect(relDiff(ticked.currencies.glory, once.currencies.glory)).toBeLessThan(1e-3);
    const mods = steadyModifiers(s);
    expect(mods.offlineMult).toBeGreaterThan(OFFLINE.mult);
    const off = applyOffline(s, end).state.returnReport;
    if (!off) throw new Error('no report');
    const gain = once.currencies.ducats.sub(s.currencies.ducats);
    expect(relDiff(off.ducats, gain.mul(mods.offlineMult))).toBeLessThan(1e-9);
    // Past the cap: exactly offlineCapSec counted, the land's passive and the harbor in it.
    const far = applyOffline(s, t0 + 2 * mods.offlineCapSec * SEC).state.returnReport;
    expect(far?.countedSec).toBe(mods.offlineCapSec);
    expect(mods.offlineCapSec).toBeGreaterThan(OFFLINE.capSec + LAND2.passive.offlineCapSec);
  });
});
