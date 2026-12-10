// The «Край» selectors (plan M5-09; SPEC §3.6 «Модель M5», §6.1 «Край у M5»; §0.1 П1, П3): the land card and its
// Bloom progress with the lowest building, the resettle card (preview = grant), the legacy tree «now → after», the
// lands of the kin with their tribute, the nets — and the «Край» red dot of `tabMarks` going out after each action.
import { describe, expect, it } from 'vitest';
import { BLOOM } from '../../../src/content/economy.ts';
import { landOf, nextLand } from '../../../src/content/lands.ts';
import { LEGACY_NODE_IDS, LEGACY_NODES, legacyPrice } from '../../../src/content/legacy-tree.ts';
import { PRESTIGE, RESETTLE } from '../../../src/content/prestige.ts';
import { NETS, TONE_IDS } from '../../../src/content/villages/velykyi-luh.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { timeToAfford } from '../../../src/core/hint-selectors.ts';
import {
  krayTarget,
  krayView,
  landRowView,
  landsView,
  legacyRowView,
  legacyView,
  netSlotView,
  netsView,
  RESETTLE_LINES,
  resettleNext,
  resettleView,
  tonePreview,
  toneRowView,
  tributeView,
} from '../../../src/core/kray-selectors.ts';
import { steadyModifiers } from '../../../src/core/modifiers.ts';
import { effectPercent } from '../../../src/core/percent.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { bloomStatus } from '../../../src/core/systems/bloom.ts';
import {
  applyPrestige,
  regaliaLifetime,
  regaliaNextAt,
  regaliaNow,
  tributeGlory,
} from '../../../src/core/systems/prestige.ts';
import { applyNets } from '../../../src/core/systems/village-mechanics/nets-actions.ts';
import { isNetsVillage, waterAt, waterChanges } from '../../../src/core/systems/village-mechanics/nets.ts';
import { tabMarks } from '../../../src/core/tab-selectors.ts';
import { sameView } from '../../../src/ui/hooks/useGame.ts';
import { bloomed, bloomedLand2, HOUR, moved, SEC, T0 } from './prestige-states.ts';
import { withOwnLevels } from './land1.ts';

const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
const LAND1 = landOf('khortytsia');
const LAND2 = landOf('velykyi-luh');
const rejected = (events: readonly GameEvent[]) =>
  events.flatMap((e) => (e.type === 'ActionRejected' ? [e.reason] : []));
const withRegalia = (s: GameState, regalia: number): GameState => ({
  ...s,
  currencies: { ...s.currencies, regalia },
  stats: { ...s.stats, regaliaEarned: Math.max(s.stats.regaliaEarned, regalia) },
});
/** Every legacy node at rank 1 at least: no node is new, so the tree never lights the dot. */
const treeBought = (s: GameState): GameState => ({
  ...s,
  legacyTree: Object.fromEntries(LEGACY_NODE_IDS.map((id) => [id, Math.max(1, s.legacyTree[id] ?? 0)])),
});
/** `s` with its tribute pool begun `sec` seconds before its clock. */
const waited = (s: GameState, sec: number): GameState => ({
  ...s,
  tribute: { claimedAt: s.time.lastSeen - sec * SEC },
});
describe('resettleView (П1): «+N зараз · наступний за X · ≈ час», preview = grant', () => {
  it('resettling at the shown moment gives exactly the regalia, the land and the start purse the card shows', () => {
    for (const seed of SEEDS)
      for (const s of [bloomed(seed), bloomed(seed, { report: true })]) {
        const v = resettleView(s);
        expect(v.blocked).toBeNull();
        const r = applyPrestige(s, { type: 'resettle' }, s.time.lastSeen);
        expect(rejected(r.events)).toEqual([]);
        expect(r.events).toContainEqual({ type: 'Resettled', from: 'khortytsia', to: v.to, regalia: v.regalia });
        expect(r.state.currencies.regalia - s.currencies.regalia).toBe(v.regalia);
        expect(r.state.village.id).toBe(v.to);
        expect(v.startDucats?.eq(r.state.currencies.ducats)).toBe(true);
      }
  });

  it('the next regalia: at `nextAt` lifetime the card says one more, and ≈ time is the shortfall on the steady income', () => {
    for (const seed of SEEDS) {
      const s = bloomed(seed);
      const v = resettleNext(s);
      const nextAt = regaliaNextAt(s);
      expect(resettleView(s).regalia).toBe(regaliaNow(s));
      if (nextAt === null || v.nextAt === null || v.nextShort === null)
        throw new Error('test setup: at the regalia cap');
      expect(v.nextAt.eq(nextAt)).toBe(true);
      expect(v.nextShort.eq(nextAt.sub(regaliaLifetime(s)))).toBe(true);
      const asPurse: GameState = { ...s, currencies: { ...s.currencies, ducats: regaliaLifetime(s) } };
      expect(v.nextInSec).toBe(timeToAfford(asPurse, nextAt, 'ducats'));
      const there: GameState = { ...s, village: { ...s.village, lifetimeDucats: nextAt } };
      expect(resettleView(there).regalia).toBe(regaliaNow(s) + 1);
    }
  });

  it('refusals are the action’s: not bloomed in land 1, no next land after land 2’s Bloom — the regalia still shown', () => {
    const early = createInitialState({ seed: 3, now: T0 });
    const v = resettleView(early);
    expect(v).toMatchObject({ blocked: 'notBloomed', to: 'velykyi-luh', regalia: 0, startDucats: null });
    expect(rejected(applyPrestige(early, { type: 'resettle' }, early.time.lastSeen).events)).toEqual(['notBloomed']);
    const end = bloomedLand2(2);
    expect(bloomStatus(end).reached).toBe(true);
    expect(resettleView(end)).toMatchObject({ blocked: 'noNextLand', to: null, regalia: regaliaNow(end) });
    expect(rejected(applyPrestige(end, { type: 'resettle' }, end.time.lastSeen).events)).toEqual(['noNextLand']);
  });

  it('the summary lines (П2) are `RESETTLE` in its order: carry/grow stay, reset begins anew, credit is paid first', () => {
    expect(RESETTLE_LINES.map((l) => l.field)).toEqual(Object.keys(RESETTLE));
    const side = { carry: 'stays', grow: 'stays', reset: 'resets', credit: 'credited' } as const;
    for (const l of RESETTLE_LINES) expect(l.side, l.field).toBe(side[RESETTLE[l.field].rule]);
    expect(resettleView(bloomed(1)).lines).toBe(RESETTLE_LINES);
  });
});

describe('krayView (П3): the Bloom’s three conditions, the lowest building and where a tap leads', () => {
  it('the conditions are bloomStatus’s; the lowest farm building is the first at the least level', () => {
    for (const seed of SEEDS) {
      const s = bloomed(seed);
      const st = bloomStatus(s);
      const v = krayView(s);
      expect([v.farmMet, v.sichMet, v.goalMet, v.reached]).toEqual([st.farm, st.sich, st.goal, st.reached]);
      const least = Math.min(...LAND1.buildingIds.map((id) => levelOf(s.village, id)));
      expect(v.farmLowestLevel).toBe(least);
      expect(LAND1.buildingIds.find((id) => levelOf(s.village, id) === least)).toBe(v.farmLowest);
      expect(v).toMatchObject({ land: 'khortytsia', next: 'velykyi-luh', farmNeed: BLOOM.farmLevel });
    }
  });

  it('a tap leads to the lowest farm row while the farm lacks, then to the lowest Sich row, then nowhere', () => {
    const s = bloomed(4);
    const low = withOwnLevels(s.village, { garden: BLOOM.farmLevel - 3 });
    expect(krayTarget({ ...s, village: low })).toEqual({ kind: 'farm', id: 'garden' });
    const sichShort = { ...s.village, sichLevels: { ...s.village.sichLevels, kurins: BLOOM.sichLevel - 1 } };
    const v = krayView({ ...s, village: sichShort });
    expect(v).toMatchObject({
      farmMet: true,
      sichMet: false,
      sichLowest: 'kurins',
      sichLowestLevel: BLOOM.sichLevel - 1,
    });
    expect(krayTarget({ ...s, village: sichShort })).toEqual({ kind: 'sich', id: 'kurins', locked: null });
    expect(krayTarget(s)).toBeNull();
  });

  it('a fresh game: the goal counts from zero; land 2 reads its catch', () => {
    const v = krayView(createInitialState({ seed: 1, now: T0 }));
    expect(v).toMatchObject({ farmMet: false, goalHave: 0, goalMet: false, reached: false, mechanic: 'wind' });
    expect(v.goal).toBe(LAND1.bloomGoal);
    const l2 = krayView(bloomedLand2(1));
    expect(l2).toMatchObject({ land: 'velykyi-luh', mechanic: 'nets', goalHave: LAND2.bloomGoal.n, next: null });
  });
});

describe('legacyView: each node’s rank, price and «now → after», the same numbers the purchase leaves', () => {
  it('blocked is buyLegacy’s refusal; the price is what it takes; «after» is the next state’s «now»', () => {
    for (const node of LEGACY_NODES) {
      let s = withRegalia({ ...moved(1, { chest: 0 }), legacyTree: {} }, 1e4);
      for (let r = 0; r < node.maxRank; r++) {
        const row = legacyRowView(s, node.id);
        expect(row).toMatchObject({ id: node.id, rank: r, price: legacyPrice(node, r), blocked: null });
        const res = applyPrestige(s, { type: 'buyLegacy', id: node.id }, s.time.lastSeen);
        expect(s.currencies.regalia - res.state.currencies.regalia).toBe(row.price);
        const next = legacyRowView(res.state, node.id);
        if (row.unit === 'ducatsPerSec' || row.unit === 'startDucats') {
          if (next.unit !== row.unit) throw new Error('unit changed');
          if (row.after === null) expect(next.now).toBeNull();
          else expect(next.now?.eq(row.after)).toBe(true);
        } else {
          expect(next.now).toBe(row.after);
        }
        s = res.state;
      }
      expect(legacyRowView(s, node.id)).toMatchObject({ rank: node.maxRank, price: null, blocked: 'max', after: null });
      const poor = withRegalia({ ...s, legacyTree: {} }, legacyPrice(node, 0) - 1);
      expect(legacyRowView(poor, node.id).blocked).toBe('regalia');
      expect(rejected(applyPrestige(poor, { type: 'buyLegacy', id: node.id }, poor.time.lastSeen).events)).toEqual([
        'regalia',
      ]);
    }
  });

  it('«Слава роду» with no income (a land just entered): no absolute numbers, only the share', () => {
    // The move leaves every building of the new land at 0: no income yet.
    const s = { ...moved(1, { chest: 0 }), legacyTree: {} };
    expect(Object.values(s.village.levels).every((l) => l === 0)).toBe(true);
    const glory = legacyRowView(s, 'glory');
    expect(glory).toMatchObject({ unit: 'ducatsPerSec', now: null, after: null, percentNow: 0 });
    if (glory.unit !== 'ducatsPerSec') throw new Error('glory');
    expect(glory.percentAfter).toBeGreaterThan(0);
  });

  it('«Слава роду» moves the income; «Скриня» counts for the next land’s scale; the view lists every node in order', () => {
    const s = withRegalia({ ...bloomed(2), legacyTree: {} }, 1e4);
    const glory = legacyRowView(s, 'glory');
    if (glory.unit !== 'ducatsPerSec' || glory.after === null || glory.now === null)
      throw new Error('glory: income expected');
    expect(glory.after.gt(glory.now)).toBe(true);
    const share = LEGACY_NODES.find((n) => n.id === 'glory')?.effect;
    if (share?.kind !== 'income') throw new Error('content: glory');
    expect([glory.percentNow, glory.percentAfter]).toEqual([0, effectPercent(share.perRank)]);
    // «Скриня»: now = the purse the move gives today, after = the purse a move gives once the rank is bought.
    const chest = legacyRowView(s, 'chest');
    if (chest.unit !== 'startDucats' || chest.after === null) throw new Error('chest: start ducats expected');
    expect([chest.land, chest.toNext]).toEqual([nextLand(landOf(s.village.id))?.id, true]);
    expect(resettleView(s).startDucats?.eq(chest.now)).toBe(true);
    const bought = applyPrestige(s, { type: 'buyLegacy', id: 'chest' }, s.time.lastSeen).state;
    const there = applyPrestige(bought, { type: 'resettle' }, bought.time.lastSeen).state;
    expect(there.currencies.ducats.eq(chest.after)).toBe(true);
    expect(chest.after.gt(chest.now)).toBe(true);
    const v = legacyView(s);
    expect(v.rows.map((r) => r.id)).toEqual(LEGACY_NODE_IDS);
    expect(v).toMatchObject({ regalia: 1e4, autoBuy: s.settings.autoBuy });
  });

  // M5-21 #24: in the last land (no land 3 yet, Q9) the chest counts this land's purse — the view says it is not the
  // next land's, so the card never promises a start that already happened.
  it('«Скриня» in the last land: the purse is counted on this land and marked as no next land', () => {
    const s = withRegalia({ ...moved(2), legacyTree: {} }, 1e4);
    expect(nextLand(landOf(s.village.id))).toBeNull();
    const chest = legacyRowView(s, 'chest');
    if (chest.unit !== 'startDucats') throw new Error('chest: start ducats expected');
    expect([chest.land, chest.toNext]).toEqual([s.village.id, false]);
  });
});

describe('landsView / tributeView: the lands of the kin, their tribute and the time to its cap', () => {
  it('no land yet: locked, nothing piles up', () => {
    expect(landsView(bloomed(1))).toEqual({ count: 0, incomePercent: 0, blocked: 'locked' });
    const t = tributeView(bloomed(1));
    expect(t.toCapSec).toBeNull();
    expect(t.tribute.isZero() && t.atCap.isZero()).toBe(true);
    expect(landRowView(bloomed(1), 0)).toBeNull();
  });

  it('the shown tribute is what «Забрати» pays; ≈ to the cap counts down to 0', () => {
    for (const seed of [1, 5, 9]) {
      const s = waited(moved(seed), (2 * HOUR) / SEC);
      const v = landsView(s);
      expect(v).toMatchObject({ count: 1, blocked: null, incomePercent: effectPercent(PRESTIGE.tributeIncomeShare) });
      const t = tributeView(s);
      expect(t.tribute.eq(tributeGlory(s))).toBe(true);
      expect(t.toCapSec).toBe(PRESTIGE.tributeCapSec - (2 * HOUR) / SEC);
      const r = applyPrestige(s, { type: 'claimTribute' }, s.time.lastSeen);
      expect(r.events).toContainEqual({ type: 'TributeClaimed', glory: t.tribute });
      expect(landsView(r.state).blocked).toBe('notReady');
      // At the cap the pool is «до X» and stops: an hour past it changes nothing.
      const full = waited(s, PRESTIGE.tributeCapSec + HOUR / SEC);
      expect(tributeView(full).toCapSec).toBe(0);
      expect(tributeView(full).tribute.eq(t.atCap)).toBe(true);
      expect(t.atCap.gt(t.tribute)).toBe(true);
      expect(landRowView(s, 0)).toEqual({
        id: 'khortytsia',
        nameKey: LAND1.nameKey,
        number: 1,
        bloomedAt: s.completedVillages[0]?.bloomedAt,
      });
    }
  });
});

describe('netsView: the тоні, the catch they bring, the water now and next', () => {
  it('none outside a land of the nets', () => {
    expect(netsView(bloomed(1))).toBeNull();
  });

  it('the water now and its next change are the schedule’s; the тоні open by step; preview = what the set stores', () => {
    for (const seed of SEEDS) {
      const s = moved(seed);
      const v = netsView(s);
      if (v === null || !isNetsVillage(s.village)) throw new Error('land 2 expected');
      const at = s.time.lastSeen;
      expect(v.water).toBe(waterAt(s.seed, at, v.step));
      const longest = Math.max(...NETS.tones.map((t) => t.durationSec)) * SEC;
      const change = waterChanges(s.seed, at, at + longest, v.step)[0] ?? null;
      expect([v.waterNext, v.waterNextAt]).toEqual([change?.to ?? null, change?.at ?? null]);
      const first = NETS.steps[0];
      expect(v).toMatchObject({ step: first.step, nets: first.nets, free: first.nets, goal: LAND2.bloomGoal.n });
      expect(TONE_IDS.map((id) => toneRowView(s, id).open)).toEqual(NETS.tones.map((t) => t.fromStep <= first.step));
      const pre = tonePreview(s, 'h1');
      const r = applyNets(s, { type: 'setNets', slot: 0, tone: 'h1' }, at);
      expect(r.events).toContainEqual({
        type: 'NetsSet',
        slot: 0,
        tone: 'h1',
        until: at + pre.durationMs,
        catch: pre.catch,
        ducats: pre.ducats,
      });
      expect(netSlotView(r.state, 0)).toMatchObject({ kind: 'set', tone: 'h1', until: at + pre.durationMs });
      const closed = Array.from({ length: NETS.maxNets }, (_, i) => i).filter((i) => i >= first.nets);
      for (const i of closed) expect(netSlotView(r.state, i).kind).toBe('closed');
      expect(netsView(r.state)?.free).toBe(first.nets - 1);
    }
  });
});

describe('tabMarks.kray (SPEC §6.1 «Край у M5»): Bloom, tribute ≥ 1 h, a legacy node newly affordable', () => {
  it('the Bloom lights it while the sheet is down; resettling puts it out', () => {
    const s = treeBought(bloomed(3));
    expect(tabMarks(s, true).kray).toBe(true);
    expect(tabMarks(s, false).kray).toBe(false);
    const r = applyPrestige(s, { type: 'resettle' }, s.time.lastSeen);
    expect(tabMarks(r.state, true).kray).toBe(false);
  });

  it('after a move the regalia light it for the tree until a new node is bought', () => {
    const s = withRegalia({ ...moved(2), legacyTree: {} }, 0);
    expect(tabMarks(s, true).kray).toBe(false);
    const cheapest = LEGACY_NODES.reduce((a, b) => (legacyPrice(b, 0) < legacyPrice(a, 0) ? b : a));
    const rich = withRegalia(s, legacyPrice(cheapest, 0));
    expect(tabMarks(rich, true).kray).toBe(true);
    const r = applyPrestige(rich, { type: 'buyLegacy', id: cheapest.id }, rich.time.lastSeen);
    expect(rejected(r.events)).toEqual([]);
    expect(tabMarks(r.state, true).kray).toBe(false);
    // A further rank of a node already bought never lights it.
    expect(tabMarks(withRegalia(treeBought(s), 1e4), true).kray).toBe(false);
  });

  it('the tribute lights it from an hour on; «Забрати» puts it out', () => {
    const s = treeBought(moved(4));
    expect(tabMarks(waited(s, PRESTIGE.tributeMarkSec - 1), true).kray).toBe(false);
    const due = waited(s, PRESTIGE.tributeMarkSec);
    expect(tabMarks(due, true).kray).toBe(true);
    const r = applyPrestige(due, { type: 'claimTribute' }, due.time.lastSeen);
    expect(tabMarks(r.state, true).kray).toBe(false);
  });

  it('no glory income (no army): the tribute never lights it — «Забрати» would pay nothing', () => {
    const s = { ...treeBought(moved(4)), army: { infantry: 0 } };
    if (!gloryRate(s, steadyModifiers(s)).isZero()) throw new Error('test setup: glory income expected 0');
    expect(tabMarks(waited(s, PRESTIGE.tributeMarkSec + HOUR / SEC), true).kray).toBe(false);
  });

  it('land 2 at its Bloom with no next land in the build: no dot (nothing to press)', () => {
    expect(tabMarks(treeBought(bloomedLand2(1)), true).kray).toBe(false);
  });
});

describe('row views are tick-stable (rule: a row out of reach does not re-render on ticks)', () => {
  it('kray, resettle, lands, legacy, land, тоня and net slot views are the same view after 50 ticks', () => {
    const at = (s: GameState) => {
      const views: object[] = [
        krayView(s),
        resettleView(s),
        landsView(s),
        ...LEGACY_NODE_IDS.map((id) => legacyRowView(s, id)),
      ];
      for (let i = 0; i < s.completedVillages.length; i++) views.push(landRowView(s, i) ?? {});
      if (isNetsVillage(s.village)) {
        views.push(...TONE_IDS.map((id) => toneRowView(s, id)));
        views.push(...s.village.mechanic.slots.map((_, i) => netSlotView(s, i)));
        views.push(netsView(s) ?? {});
      }
      return views;
    };
    for (const start of [bloomed(1), waited(moved(1), HOUR)]) {
      // Start in the middle of a water slot so no slot boundary falls inside the 5 s of ticks.
      const t = start.time.lastSeen;
      const store = createStore(start);
      const before = at(store.getState());
      for (let i = 1; i <= 50; i++) store.tick(t + i * 100);
      expect(store.getState().time.lastSeen).toBe(t + 5000);
      const after = at(store.getState());
      expect(after.length).toBe(before.length);
      after.forEach((v, i) => {
        expect(sameView(before[i] ?? {}, v), JSON.stringify(v)).toBe(true);
      });
    }
  });
});
