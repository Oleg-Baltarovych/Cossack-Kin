// Culture in land 2 (plan M5-08 «Вхід з M5-05» (3), (5); SPEC §3.5 «M5», Q11): the deeper ranks — `buyCulture`, the
// learnable node and the views hold the current land's `maxRankByLand`; the «Культура» tab opens in land 2 while any
// branch is open or any rank is learned (learned ranks keep working, SPEC §3.6).
import { describe, expect, it } from 'vitest';
import { CULTURE_BRANCHES, CULTURE_NODES, maxRankByLand } from '../../../src/content/culture.ts';
import { landOf } from '../../../src/content/lands.ts';
import { applyAction } from '../../../src/core/actions.ts';
import { Big } from '../../../src/core/big.ts';
import { cultureView } from '../../../src/core/culture-selectors.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { withLevels } from '../../../src/core/levels.ts';
import { cultureBranchOpen } from '../../../src/core/modifiers.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { learnableNode } from '../../../src/core/systems/culture.ts';
import { tabMarks } from '../../../src/core/tab-selectors.ts';
import { bloomed, moved } from './prestige-states.ts';

const LAND2 = landOf('velykyi-luh');
const ROOT = CULTURE_NODES.find((n) => n.requires.kind === 'root' && n.branch === 'customs');
const rejected = (events: readonly GameEvent[]) =>
  events.flatMap((e) => (e.type === 'ActionRejected' ? [e.reason] : []));

/** Land 2 with the customs branch open (farms 25, the church), `rank` of its root learned and glory to spare. */
function land2(rank: number): GameState {
  if (!ROOT) throw new Error('content');
  const s = moved(8);
  const farms = Object.fromEntries(LAND2.buildingIds.map((id) => [id, 25]));
  return {
    ...s,
    village: { ...withLevels(s.village, farms), sichLevels: { ...s.village.sichLevels, church: 25 } },
    culture: { [ROOT.id]: rank },
    stats: { ...s.stats, cultureRanks: rank },
    currencies: { ...s.currencies, glory: Big.from(1e30) },
  };
}

describe('deeper ranks by land (Q11)', () => {
  it('land 2 buys past the land-1 max up to maxRankByLand, then max', () => {
    if (!ROOT) throw new Error('content');
    const top = maxRankByLand(ROOT, LAND2.id);
    expect(top).toBeGreaterThan(ROOT.maxRank);
    let s = land2(ROOT.maxRank);
    for (let r = ROOT.maxRank; r < top; r++) {
      const got = applyAction(s, { type: 'buyCulture', id: ROOT.id }, s.time.lastSeen);
      expect(got.events).toContainEqual({ type: 'CultureBought', id: ROOT.id, from: r, to: r + 1 });
      s = got.state;
    }
    expect(rejected(applyAction(s, { type: 'buyCulture', id: ROOT.id }, s.time.lastSeen).events)).toEqual(['max']);
  });

  it('land 1 stops at its own max', () => {
    if (!ROOT) throw new Error('content');
    const s0 = bloomed(8);
    const s = { ...s0, culture: { [ROOT.id]: ROOT.maxRank }, stats: { ...s0.stats, cultureRanks: ROOT.maxRank } };
    expect(rejected(applyAction(s, { type: 'buyCulture', id: ROOT.id }, s.time.lastSeen).events)).toEqual(['max']);
  });

  it('the learnable node and the view read the current land max', () => {
    if (!ROOT) throw new Error('content');
    const s = land2(ROOT.maxRank);
    const view = cultureView(s)
      .branches.flatMap((b) => b.nodes)
      .find((n) => n.id === ROOT.id);
    expect(view?.maxRank).toBe(maxRankByLand(ROOT, LAND2.id));
    expect(view?.price).not.toBeNull();
    expect(
      learnableNode({ ...s, culture: Object.fromEntries(CULTURE_NODES.map((n) => [n.id, n.maxRank])) }),
    ).not.toBeNull();
    const landOne = cultureView(bloomed(8))
      .branches.flatMap((b) => b.nodes)
      .find((n) => n.id === ROOT.id);
    expect(landOne?.maxRank).toBe(ROOT.maxRank);
  });
});

describe('the «Культура» tab lock in land 2 (lead decision on M5-05 review (5))', () => {
  it('no branch open but ranks learned: no lock; nothing learned and none open: the lock', () => {
    const s = moved(9);
    expect(CULTURE_BRANCHES.some((b) => cultureBranchOpen(b, s))).toBe(false);
    expect(Object.keys(s.culture).length).toBeGreaterThan(0);
    expect(tabMarks(s, true).cultureLock).toBeNull();
    expect(tabMarks({ ...s, culture: {} }, true).cultureLock).not.toBeNull();
    expect(tabMarks(createInitialState({ seed: 1, now: 0 }), true).cultureLock).toBe(CULTURE_BRANCHES[0]?.id);
  });
});
