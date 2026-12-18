// Save v1 → v2 (plan M2-22, SPEC §2.5 «Міграція v1 → v2», rules/save.md): `story.seen` = the beats whose triggers
// already hold, silently (no event, no reward); the new counters from what v1 knows.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import { KHORTYTSIA_BUILDING_IDS } from '../../../src/content/villages/khortytsia.ts';
import { advance } from '../../../src/core/advance.ts';
import { fnv1a32 } from '../../../src/core/save/checksum.ts';
import { migrate, MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { createInitialState, STATE_VERSION } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';

const T0 = 1_763_400_000_000;
/** The v4 raid counters a current state carries next to the v2 ones (M3-04). */
/** The counters of later versions (v4 raids, v5 culture/heroes, v6 lands/nets), all 0. */
const RAID_COUNTERS = {
  raidsSent: 0,
  raidsDone: 0,
  raidsWon: 0,
  cultureRanks: 0,
  heroLevels: 0,
  resettles: 0,
  regaliaEarned: 0,
  legacyRanks: 0,
  netsSet: 0,
  netsHauled: 0,
  // v7 (M8-04).
  pysankyEarned: 0,
  pysankySpent: 0,
  adsRewarded: 0,
  calendarClaims: 0,
  dailyClaims: 0,
  weeklyClaims: 0,
  tiersReached: 0,
  storms: 0,
  // v9 (M6-06).
  storks: 0,
  newsAnswered: 0,
  visitorBuffs: 0,
  achievementsClaimed: 0,
};
const v1Raw = readFileSync('tests/fixtures/saves/v1.json', 'utf8').trim();
const v1Payload = (): Record<string, unknown> =>
  JSON.parse((JSON.parse(v1Raw) as { payload: string }).payload) as Record<string, unknown>;

/** A v1 envelope around `payload` (for crafted v1 saves). */
const v1Save = (payload: unknown): string => {
  const p = JSON.stringify(payload);
  return JSON.stringify({ version: 1, seq: 1, checksum: fnv1a32(p), payload: p });
};

describe('migration v1 → v2 (M2-22)', () => {
  it('the v1 fixture: version 2, the met beats seen silently, the counters from v1', () => {
    const v1 = v1Payload() as {
      village: { levels: Record<string, number>; sichLevels: Record<string, number> };
      army: { infantry: number };
      stats: { taps: number; purchases: number };
    };
    // Only the v1 → v2 step (the chain goes on to the current version, M2-23).
    const m = migrate(v1Payload(), 1, MIGRATIONS, 2);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const v2 = m.value as Record<string, unknown>;
    expect(v2['version']).toBe(2);
    // The fixture: 89 Cossacks (≥ 3), maidan 17 (≥ 10), no church.
    expect(v2['story']).toEqual({ seen: ['khortytsia.shore', 'khortytsia.messenger', 'khortytsia.council'] });
    const levels =
      KHORTYTSIA_BUILDING_IDS.reduce((n, id) => n + (v1.village.levels[id] ?? 0), 0) +
      SICH_BUILDING_IDS.reduce((n, id) => n + (v1.village.sichLevels[id] ?? 0), 0);
    expect(v2['stats']).toEqual({
      taps: v1.stats.taps,
      purchases: v1.stats.purchases,
      levelsBought: levels,
      hires: v1.army.infantry,
      tapIncomeSec: 0,
    });
    const latest = migrate(v2, 2);
    expect(latest.ok && validateState(latest.value).ok).toBe(true);
  });

  it('after loading, the beats marked seen never fire: no event, no reward', () => {
    const r = decodeSave(v1Raw, MIGRATIONS);
    if (!r.ok) throw new Error(r.reason);
    const a = advance(r.state, r.state.time.lastSeen + 60_000);
    // Only a beat v2 did not have fires: «Кобзар біля шинку» (tavern 21), with its hero (M4-08, SPEC §2.5).
    expect(a.events.filter((e) => e.type === 'StoryBeatReached').map((e) => e.id)).toEqual(['khortytsia.kobzar']);
    expect(a.state.story.seen).toEqual([...r.state.story.seen, 'khortytsia.kobzar']);
  });

  it('a new v1 game (nothing bought): only the start beat is seen; the church once it stands', () => {
    const fresh = JSON.parse(JSON.stringify(createInitialState({ seed: 3, now: T0 }))) as Record<string, unknown>;
    const asV1 = { ...fresh, version: 1, stats: { taps: 0, purchases: 0 } };
    Reflect.deleteProperty(asV1, 'story');
    const r = decodeSave(v1Save(asV1), MIGRATIONS);
    expect(r.ok && r.state.story.seen).toEqual(['khortytsia.shore']);

    const p = v1Payload() as { village: { sichLevels: Record<string, number> } };
    p.village.sichLevels['church'] = 1;
    const c = decodeSave(v1Save(p), MIGRATIONS);
    expect(c.ok && c.state.story.seen).toEqual([
      'khortytsia.shore',
      'khortytsia.messenger',
      'khortytsia.council',
      'khortytsia.pokrova',
    ]);
  });

  it('a damaged v1 payload is refused as a migration failure, never thrown', () => {
    for (const bad of [null, 5, [], { village: 3 }, { village: { levels: null } }]) {
      expect(migrate(bad, 1)).toEqual({ ok: false });
      expect(decodeSave(v1Save(bad), MIGRATIONS)).toMatchObject({ ok: false, reason: 'migration' });
    }
  });

  it('bad v1 levels or a missing army are refused by the migration; a level over the max by validateState', () => {
    const withField = (field: unknown): unknown => {
      const p = v1Payload() as { village: { levels: Record<string, unknown> } };
      p.village.levels['field'] = field;
      return p;
    };
    for (const bad of [-1, 2.5, '10', null])
      expect(decodeSave(v1Save(withField(bad)), MIGRATIONS)).toMatchObject({ ok: false, reason: 'migration' });
    const noArmy = v1Payload();
    Reflect.deleteProperty(noArmy, 'army');
    expect(decodeSave(v1Save(noArmy), MIGRATIONS)).toMatchObject({ ok: false, reason: 'migration' });
    // A whole number the migration can count, but past the level cap: the gate after the chain refuses it.
    expect(decodeSave(v1Save(withField(101)), MIGRATIONS)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('a v1 envelope around a payload that is not v1 (here a v2 one) is refused, not migrated twice', () => {
    const v2Payload = JSON.parse(JSON.stringify(createInitialState({ seed: 4, now: T0 }))) as unknown;
    expect(migrate(v2Payload, 1)).toEqual({ ok: false });
    expect(decodeSave(v1Save(v2Payload), MIGRATIONS)).toMatchObject({ ok: false, reason: 'migration' });
  });

  it('a migrated v1 survives decode → encode → decode unchanged', () => {
    const first = decodeSave(v1Raw, MIGRATIONS);
    if (!first.ok) throw new Error(first.reason);
    const again = encodeSave(first.state, first.seq);
    const second = decodeSave(again, MIGRATIONS);
    if (!second.ok) throw new Error(second.reason);
    expect(encodeSave(second.state, second.seq)).toBe(again);
    expect(JSON.parse(JSON.stringify(second.state))).toEqual(JSON.parse(JSON.stringify(first.state)));
  });
});

describe('decoding v2 saves (M2-22 review)', () => {
  const v2Save = (payload: unknown, version = 2): string => {
    const p = JSON.stringify(payload);
    return JSON.stringify({ version, seq: 1, checksum: fnv1a32(p), payload: p });
  };
  /** A v2 game: the current state without what v3 added (M2-23). */
  const game = (): Record<string, unknown> => {
    const g = JSON.parse(JSON.stringify(createInitialState({ seed: 8, now: T0 }))) as Record<string, unknown>;
    Reflect.deleteProperty(g, 'quests');
    return { ...g, version: 2, settings: { lang: 'uk', numberFormat: 'words' } };
  };

  it('a duplicate seen id is an invalid save', () => {
    const raw = v2Save({ ...game(), story: { seen: ['khortytsia.shore', 'khortytsia.shore'] } });
    expect(decodeSave(raw, MIGRATIONS)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('a v2 game loads; a newer envelope (or payload) is a newer game: never loaded, never overwritten', () => {
    expect(decodeSave(v2Save(game()), MIGRATIONS).ok).toBe(true);
    const newer = STATE_VERSION + 1;
    expect(decodeSave(v2Save({ ...game(), version: newer }, newer), MIGRATIONS)).toEqual({
      ok: false,
      reason: 'newer',
    });
    expect(decodeSave(v2Save({ ...game(), version: newer }, 2), MIGRATIONS)).toEqual({ ok: false, reason: 'newer' });
  });
});

describe('validateState: story and stats (M2-22)', () => {
  const plain = (): Record<string, unknown> =>
    JSON.parse(JSON.stringify(createInitialState({ seed: 7, now: T0 }))) as Record<string, unknown>;
  const reason = (raw: unknown): string => {
    const r = validateState(raw);
    return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
  };

  it('seen holds known beat ids, each once; an unknown id (a renamed beat) is dropped, not a broken save', () => {
    expect(reason({ ...plain(), story: { seen: ['khortytsia.shore', 'khortytsia.council'] } })).toBe('ok');
    const renamed = validateState({ ...plain(), story: { seen: ['khortytsia.old', 'khortytsia.shore', 'x'] } });
    expect(renamed.ok && renamed.state.story.seen).toEqual(['khortytsia.shore']);
    expect(reason({ ...plain(), story: { seen: [7] } })).toBe('type at story.seen.0');
    expect(reason({ ...plain(), story: { seen: ['khortytsia.shore', 'khortytsia.shore'] } })).toBe(
      'range at story.seen.1',
    );
    expect(reason({ ...plain(), story: { seen: 'khortytsia.shore' } })).toBe('type at story.seen');
    expect(reason({ ...plain(), story: { seen: [], extra: 1 } })).toBe('unknownKey at story.extra');
    const noStory = plain();
    Reflect.deleteProperty(noStory, 'story');
    expect(reason(noStory)).toBe('missing at story');
  });

  it('the counters are non-negative; tapIncomeSec may be fractional', () => {
    const stats = (over: Record<string, unknown>): unknown => ({
      ...plain(),
      stats: { ...RAID_COUNTERS, taps: 0, purchases: 0, levelsBought: 0, hires: 0, tapIncomeSec: 0, ...over },
    });
    expect(reason(stats({ tapIncomeSec: 0.9 }))).toBe('ok');
    expect(reason(stats({ tapIncomeSec: -1 }))).toBe('range at stats.tapIncomeSec');
    expect(reason(stats({ tapIncomeSec: 'x' }))).toBe('type at stats.tapIncomeSec');
    expect(reason(stats({ hires: 1.5 }))).toBe('range at stats.hires');
    expect(reason(stats({ levelsBought: -2 }))).toBe('range at stats.levelsBought');
  });

  it('hires are never fewer than the infantry (every Cossack in the army was hired)', () => {
    const army = (infantry: number, hires: number): unknown => ({
      ...plain(),
      army: { infantry },
      stats: { ...RAID_COUNTERS, taps: 0, purchases: 0, levelsBought: 0, hires, tapIncomeSec: 0 },
    });
    expect(reason(army(5, 5))).toBe('ok');
    expect(reason(army(5, 9))).toBe('ok');
    expect(reason(army(5, 4))).toBe('range at stats.hires');
  });
});
