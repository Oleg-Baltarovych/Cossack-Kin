// The return window's «Що далі» block (plan M4.5 UI-13, SPEC §14 M4.5 DoD, UX audit H6): one way on — «До Січі» while a
// squad is back with its chest unopened (a wood button, not gold) — and the offline limit said as a plain fact.
import { describe, expect, it } from 'vitest';
import { OFFLINE } from '../../../src/content/economy.ts';
import { KHORTYTSIA_BUILDING_IDS } from '../../../src/content/villages/khortytsia.ts';
import { RAID_TIER_IDS } from '../../../src/content/raids.ts';
import { SICH_BUILDINGS } from '../../../src/content/sich.ts';
import { Big } from '../../../src/core/big.ts';
import { modifierBreakdown } from '../../../src/core/culture-selectors.ts';
import { returnNextView } from '../../../src/core/return-selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { raidTier, type RaidRoll, type RaidSlot } from '../../../src/core/systems/raids.ts';
import { land1, type Land1Village } from './land1.ts';

const T0 = 1_763_400_000_000;
const SEC = 1000;
const IDLE: RaidSlot = { kind: 'idle' };
const TIER = RAID_TIER_IDS[0];

function roll(startedAt: number): RaidRoll {
  return {
    region: 'porohy',
    tier: TIER,
    startedAt,
    returnAt: startedAt + raidTier(TIER).durationSec * SEC,
    success: true,
    rumor: false,
    hurries: 0,
    loot: { ducats: Big.from(100), glory: Big.from(10), pysanky: 0, relic: null },
  };
}

function st(slots: readonly RaidSlot[] = [IDLE, IDLE, IDLE], culture: GameState['culture'] = {}): GameState {
  const s = createInitialState({ seed: 3, now: T0 });
  // Every farm building at the church's unlock level and a church: «Звичаї» is open (its ranks count).
  const church = SICH_BUILDINGS.find((b) => b.id === 'church')?.unlock;
  const level = church?.kind === 'farmAll' ? church.level : 0;
  const levels = Object.fromEntries(KHORTYTSIA_BUILDING_IDS.map((id) => [id, level])) as Land1Village['levels'];
  return {
    ...s,
    village: { ...land1(s.village), levels, sichLevels: { ...s.village.sichLevels, church: 1 } },
    culture,
    raids: { ...s.raids, slots },
  };
}

describe('returnNextView — «Що далі» (UI-13)', () => {
  it('no way on while no squad waits: idle and on the road', () => {
    expect(returnNextView(st()).lead).toBeNull();
    expect(returnNextView(st([{ kind: 'running', raid: roll(T0) }, IDLE, IDLE])).lead).toBeNull();
  });

  it('«До Січі» while a squad is back with its chest', () => {
    expect(returnNextView(st([IDLE, { kind: 'returned', raid: roll(T0) }, IDLE])).lead).toBe('sich');
  });

  it('a raid whose returnAt has passed at the state clock counts as back (the window opens before the next tick)', () => {
    const r = roll(T0 - raidTier(TIER).durationSec * SEC - SEC);
    expect(returnNextView(st([{ kind: 'running', raid: r }, IDLE, IDLE])).lead).toBe('sich');
  });

  it('the limit is the one the game counts: the content cap, plus culture — the same number as its sources window', () => {
    expect(returnNextView(st()).limitSec).toBe(OFFLINE.capSec);
    const more = st(undefined, { 'customs.vechornytsi': 2 });
    expect(returnNextView(more).limitSec).toBeGreaterThan(OFFLINE.capSec);
    expect(returnNextView(more).limitSec).toBe(modifierBreakdown(more, 'offlineCapSec').value);
  });
});
