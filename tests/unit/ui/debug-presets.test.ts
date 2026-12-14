// M2-30: every debug preset is a state a real game can reach — the HUD of a preset must never show what play cannot
// («Козаки 40/37»). Each invariant below is one the core keeps in play (actions, advance, offline, claims).
import { landOf } from '../../../src/content/lands.ts';
import { levelOf as levelOfBuilding } from '../../../src/core/levels.ts';
import { describe, expect, it } from 'vitest';
import { TIER_LEVELS } from '../../../src/content/economy.ts';
import type { QuestGoal } from '../../../src/content/quests.ts';
import { COSMETIC_SETS } from '../../../src/content/products.ts';
import { RAID_TIERS } from '../../../src/content/raids.ts';
import { fairRunning, wornCosmetics } from '../../../src/core/scene-selectors.ts';
import { SICH_BUILDINGS } from '../../../src/content/sich.ts';
import { STORY_BEATS } from '../../../src/content/story.ts';
import { maxCossacks, sichUnlocked } from '../../../src/core/modifiers.ts';
import { type GameState } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { chainSteps, questDay } from '../../../src/core/systems/quests.ts';
import { dueBeats, triggerMet } from '../../../src/core/systems/story.ts';
import { FROZEN_NOW, PRESETS, presetState, type Preset } from '../../../src/ui/debug/gameDebug.ts';

const sum = (r: Readonly<Record<string, number>>): number => Object.values(r).reduce((a, b) => a + b, 0);

const levelOf = (s: GameState, g: Exclude<QuestGoal, { kind: 'count' }>): number =>
  g.kind === 'building' ? levelOfBuilding(s.village, g.id) : s.village.sichLevels[g.id];

/** Every preset, `tiers` at each of its tiers. */
type Case = readonly [name: string, state: GameState];
const CASES: readonly Case[] = PRESETS.flatMap((p: Preset): Case[] =>
  p === 'tiers'
    ? Array.from({ length: TIER_LEVELS.farm.length + 1 }, (_, n) => [
        `tiers@${String(n)}`,
        presetState(p, 1, FROZEN_NOW, n),
      ])
    : p === 'festive' || p === 'starter'
      ? [
          [p, presetState(p, 1, FROZEN_NOW)],
          [`${p}@luh`, presetState(p, 1, FROZEN_NOW, TIER_LEVELS.farm.length, 'velykyi-luh')],
        ]
      : [[p, presetState(p, 1, FROZEN_NOW)]],
);

describe.each(CASES)('debug preset %s is a state play can reach (M2-30)', (name, s) => {
  it('passes the save validator unchanged', () => {
    const r = validateState(JSON.parse(JSON.stringify(s)));
    expect(r.ok ? null : r.error).toBeNull();
    if (r.ok) expect(JSON.stringify(r.state)).toBe(JSON.stringify(s));
  });

  it('keeps the army within the food: infantry ≤ maxCossacks, every Cossack hired', () => {
    // A move carries the army (`RESETTLE.army` carry): past one it may outnumber the new land's food (M5-10) — but
    // never by more than the army the move carried (`state=moved`: the Bloom preset's own army).
    const carried = name === 'moved' ? presetState('bloom', 1, FROZEN_NOW).army.infantry : 0;
    expect(s.army.infantry).toBeLessThanOrEqual(Math.max(maxCossacks(s), carried));
    expect(s.stats.hires).toBeGreaterThanOrEqual(s.army.infantry);
  });

  it('has bought every level it has: no locked Sich building with a level, purchases cover the levels', () => {
    for (const b of SICH_BUILDINGS) {
      if (s.village.sichLevels[b.id] > 0) expect(sichUnlocked(b, s), `${name}: ${b.id} locked`).toBe(true);
    }
    const levels = sum(s.village.levels) + sum(s.village.sichLevels);
    const built = [...Object.values(s.village.levels), ...Object.values(s.village.sichLevels)].filter((l) => l > 0);
    expect(s.stats.levelsBought).toBeGreaterThanOrEqual(levels);
    // One purchase buys levels of one building: at least one per building standing, never more than the levels.
    expect(s.stats.purchases).toBeGreaterThanOrEqual(built.length);
    expect(s.stats.purchases).toBeLessThanOrEqual(s.stats.levelsBought);
  });

  it('earned its ducats: the purse never holds more than the start money plus all it ever earned', () => {
    expect(s.currencies.ducats.lte(s.village.lifetimeDucats.add(landOf(s.village.id).start.ducats))).toBe(true);
  });

  it('has fired every beat it reached and none it did not', () => {
    // A new game is the one state whose opening beat is still to fire (its first check fires it).
    if (name !== 'fresh') expect(dueBeats(s, s.story.seen).map((b) => b.id)).toEqual([]);
    // A beat fires only in its own land (`dueBeats`): one seen in a land before the move is history, its trigger
    // measured there (M5-16: `state=moved`).
    const here = new Set(STORY_BEATS.filter((b) => b.land === s.village.id).map((b) => b.id));
    for (const id of s.story.seen.filter((b) => here.has(b))) {
      const beat = STORY_BEATS.find((b) => b.id === id);
      expect(beat && triggerMet(s, beat.trigger), `${name}: ${id}`).toBe(true);
    }
  });

  it('keeps every hero its beats brought, and only those (M4-11): a seen hero beat stores the hero', () => {
    const brought = STORY_BEATS.flatMap((b) =>
      b.reward?.kind === 'unlock' && s.story.seen.includes(b.id) ? [b.reward.hero] : [],
    );
    expect(Object.keys(s.heroes).sort()).toEqual([...brought].sort());
    for (const id of brought) expect(s.heroes[id], `${name}: ${id}`).toBeGreaterThanOrEqual(1);
  });

  it('stands on a quest step play can reach: the passed level steps are met, the chores of today', () => {
    const c = s.quests.chain;
    // The chain of the preset's land (M5-14: `state=luh` stands in land 2).
    const chain = chainSteps(s);
    const passed = c.kind === 'listed' ? c.index : chain.length;
    for (const step of chain.slice(0, passed)) {
      if (step.goal.kind !== 'count')
        expect(levelOf(s, step.goal), `${name}: ${step.id}`).toBeGreaterThanOrEqual(step.goal.level);
    }
    if (c.kind === 'generated' && c.goal.kind === 'sich') {
      const b = SICH_BUILDINGS.find((x) => x.id === c.goal.id);
      expect(b && sichUnlocked(b, s)).toBe(true);
    }
    expect(s.quests.chores.day).toBeLessThanOrEqual(questDay(s));
  });
});

describe('debug presets keep their pictures (M2-30)', () => {
  it('mid has 6 Cossacks; showcase a host above the 16 the scene shows', () => {
    expect(presetState('mid', 1, FROZEN_NOW).army.infantry).toBe(6);
    expect(presetState('showcase', 1, FROZEN_NOW).army.infantry).toBeGreaterThanOrEqual(16);
  });
});

describe('state=raids (M3-09, M3-16 AC): one squad away, one back, one relic — on every seed', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])(
    'seed %i: squad 1 back from scouting, squad 2 on patrol, a relic',
    (seed) => {
      const s = presetState('raids', seed, FROZEN_NOW);
      const [a, b] = s.raids.slots;
      expect([a?.kind, b?.kind]).toEqual(['returned', 'running']);
      expect(a?.kind === 'returned' ? a.raid.tier : null).toBe('m5');
      expect(b?.kind === 'running' ? [b.raid.tier, b.raid.returnAt > FROZEN_NOW] : null).toEqual(['m30', true]);
      expect(s.relics).toHaveLength(1);
      expect(s.time.lastSeen).toBe(FROZEN_NOW);
    },
  );
});

describe('state=chests (M3-12): two squads back, one with a relic — the chest window’s screens', () => {
  it.each([1, 2, 3, 4, 5, 6])('seed %i: both back, squad 1 brings a relic no one found yet', (seed) => {
    const s = presetState('chests', seed, FROZEN_NOW);
    const [a, b] = s.raids.slots;
    expect([a?.kind, b?.kind]).toEqual(['returned', 'returned']);
    const relic = a?.kind === 'returned' ? a.raid.loot.relic : null;
    expect(relic).not.toBeNull();
    expect(s.relics).not.toContain(relic);
    expect(s.time.lastSeen).toBe(FROZEN_NOW);
  });
});

describe('state=culture (M4-12): every hero come, a few nodes learned — on every seed', () => {
  it.each([1, 2, 3, 4, 5, 6])('seed %i: three heroes, the otaman levelled, both branch roots learned', (seed) => {
    const s = presetState('culture', seed, FROZEN_NOW);
    expect(Object.keys(s.heroes).sort()).toEqual(['kharakternyk', 'kobzar', 'otaman']);
    expect(s.heroes.otaman).toBe(4);
    expect([s.heroes.kobzar, s.heroes.kharakternyk]).toEqual([1, 1]);
    expect(s.culture['music.dumy']).toBe(2);
    expect(s.culture['customs.vechornytsi']).toBe(1);
    expect(s.time.lastSeen).toBe(FROZEN_NOW);
  });
});

describe('state=festive / state=starter (M8-14): the shop scene, bought and worn by play', () => {
  it.each(['khortytsia', 'velykyi-luh'] as const)(
    '%s festive: every land cosmetic worn, fair on, squad 3 hurried',
    (land) => {
      const s = presetState('festive', 1, FROZEN_NOW, TIER_LEVELS.farm.length, land);
      expect(s.village.id).toBe(land);
      expect(wornCosmetics(s)).toEqual([...COSMETIC_SETS[land].items, 'starter.rushnyk'].sort());
      expect(fairRunning(s)).toBe(true);
      const [a, b, c] = s.raids.slots;
      expect([a?.kind, b?.kind, c?.kind]).toEqual(['returned', 'returned', 'running']);
      // Hurried: back sooner than the tier's own time from its start, and still on the road at `now`.
      const run = c?.kind === 'running' ? c.raid : null;
      const m5 = RAID_TIERS.find((t) => t.id === 'm5');
      expect(run?.returnAt).toBeGreaterThan(FROZEN_NOW);
      expect((run?.returnAt ?? 0) - (run?.startedAt ?? 0)).toBeLessThan((m5?.durationSec ?? 0) * 1000);
      expect(s.time.lastSeen).toBe(FROZEN_NOW);
    },
  );
  it.each(['khortytsia', 'velykyi-luh'] as const)('%s starter: only the starter pack worn, no fair', (land) => {
    const s = presetState('starter', 1, FROZEN_NOW, TIER_LEVELS.farm.length, land);
    expect(wornCosmetics(s)).toEqual(['starter.banner', 'starter.rushnyk']);
    expect(fairRunning(s)).toBe(false);
  });
});
