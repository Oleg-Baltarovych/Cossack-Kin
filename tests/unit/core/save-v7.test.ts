// Save v6 → v7 (plan M8-04, §0; SPEC §9.3, §9.5; ADR 022): the calendar, the daily/weekly quests, the ad caps, the fair,
// the shop, the purchases cache, `RaidRoll.hurries` and the new counters. Migration 006 starts the calendar, picks a
// fresh daily/weekly set for the migration day, leaves ads/shop/purchases empty and carries every raid's roll. The v7
// gate refuses each new invariant (one test each).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ADS,
  CALENDAR,
  COSMETIC_IDS,
  COSMETICS,
  SHOP_ITEM_IDS,
  SINK_IDS,
  PURCHASES_GRANTED_MAX,
  PYSANKY_LEDGER_MAX,
  PYSANKY_MAX,
  SINKS,
} from '../../../src/content/monetization.ts';
import { DAILY, WEEKLY } from '../../../src/content/quests.ts';
import { RAID_TIERS, RAIDS } from '../../../src/content/raids.ts';
import { fnv1a32 } from '../../../src/core/save/checksum.ts';
import { chooseSave } from '../../../src/core/save/load.ts';
import { migrate, MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { createInitialState, STATE_VERSION } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { tiersOf } from '../../../src/core/economy.ts';
import { RAID_HURRIES } from '../../../src/core/systems/raids.ts';
import { weekOfDay } from '../../../src/core/systems/daily.ts';
import { dayAt } from '../../../src/core/systems/quests.ts';

const T0 = 1_763_400_000_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DIR = 'tests/fixtures/saves';
type Json = Record<string, unknown>;
const raw = (name: string): string => readFileSync(`${DIR}/${name}.json`, 'utf8').trim();
const payloadOf = (text: string): Json => JSON.parse((JSON.parse(text) as { payload: string }).payload) as Json;
const json = (v: unknown): Json => JSON.parse(JSON.stringify(v)) as Json;
const envelope = (payload: unknown, version: number): string => {
  const p = JSON.stringify(payload);
  return JSON.stringify({ version, seq: 1, checksum: fnv1a32(p), payload: p });
};
const toV7 = (payload: unknown): Json => {
  const m = migrate(payload, 6, MIGRATIONS, 7);
  if (!m.ok) throw new Error('migration');
  return m.value as Json;
};
/** A v7 payload walked on to the current version (the gate reads only that — rules/save.md). */
const toCurrent = (payload: unknown): Json => {
  const m = migrate(payload, 7);
  if (!m.ok) throw new Error('migration');
  return m.value as Json;
};
const reason = (value: unknown): string => {
  const r = validateState(value);
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};
const at = (o: Json, key: string): Json => o[key] as Json;

/** A new land-1 game two hours in (JSON form), `over` on top, `stats` merged. */
function game(over: Json = {}, stats: Json = {}): Json {
  const g = json(createInitialState({ seed: 7, now: T0 }));
  return {
    ...g,
    time: { lastSeen: T0 + 2 * HOUR, maxSeen: T0 + 2 * HOUR, created: T0 },
    ...over,
    stats: { ...at(g, 'stats'), ...stats },
  };
}
const quests = (g: Json): Json => at(g, 'quests');
/** `game()` with `quests.<part>` patched. */
const withQuests = (part: 'daily' | 'weekly', patch: Json, stats: Json = {}): Json => {
  const g = game({}, stats);
  return { ...g, quests: { ...quests(g), [part]: { ...at(quests(g), part), ...patch } } };
};
const DAY = dayAt(T0 + 2 * HOUR, 0);
/** The last day the gate allows at `T0 + 2 h` (easternmost zone, +1). */
const LAST_DAY = dayAt(T0 + 2 * HOUR, 14 * 60) + 1;
const HEX = (n: number): string => n.toString(16).padStart(64, '0');

describe('migration v6 → v7 (M8-04)', () => {
  it('the v6 fixture: version 7, calendar at step 0, a fresh daily/weekly set, the rest empty, the counters derived', () => {
    const v6 = payloadOf(raw('v6'));
    const v7 = toV7(v6);
    expect(v7['version']).toBe(7);
    expect(v7['daily']).toEqual({ step: 0, claimedDay: -1, doubledDay: -1 });
    expect(v7['ads']).toEqual({ day: -1, total: 0, lastAt: 0, counts: {} });
    expect(v7['boosts']).toEqual({ fairUntil: 0 });
    expect(v7['shop']).toEqual({ owned: [], equipped: {}, sinks: { day: -1, counts: {} } });
    expect(v7['purchases']).toEqual({ granted: [], cache: { noAds: false, starter: false, checkedAt: 0 } });
    const v = at(v6, 'village');
    const stats = at(v7, 'stats');
    expect(stats).toEqual({
      ...at(v6, 'stats'),
      pysankyEarned: at(v6, 'currencies')['pysanky'],
      pysankySpent: 0,
      adsRewarded: 0,
      calendarClaims: 0,
      dailyClaims: 0,
      weeklyClaims: 0,
      tiersReached: tiersOf(Object.values(at(v, 'levels')) as number[], Object.values(at(v, 'sichLevels')) as number[]),
      storms: at(v, 'mechanic')['stormsSurvived'],
    });
    expect(stats['tiersReached']).toBeGreaterThan(0);
    const time = at(v6, 'time') as { maxSeen: number };
    const day = dayAt(time.maxSeen, at(v6, 'settings')['tzOffsetMin'] as number);
    const daily = at(quests(v7), 'daily');
    const weekly = at(quests(v7), 'weekly');
    expect(daily['day']).toBe(day);
    expect(weekly['week']).toBe(weekOfDay(day));
    for (const [set, pool] of [
      [daily, DAILY.pool],
      [weekly, WEEKLY.pool],
    ] as const) {
      const ids = set['ids'] as string[];
      expect(new Set(ids).size).toBe(3);
      ids.forEach((id, i) => {
        const def = pool.find((q) => q.id === id);
        // Nothing gated but the land's own mechanic (wind in land 1).
        expect(def?.requires === undefined || def.requires === 'wind', id).toBe(true);
        expect((set['base'] as number[])[i], id).toBe(stats[def?.goal.stat ?? 'taps']);
      });
      expect(set['claimed']).toEqual([false, false, false]);
    }
    expect([daily['bonus'], daily['rerolls'], weekly['chest'], weekly['doubled']]).toEqual([
      false,
      { ad: 0, pysanky: 0 },
      false,
      false,
    ]);
    expect(reason(toCurrent(v7))).toBe('ok');
  });

  it('grants nothing else: every v6 field but the version, stats, quests and raids is untouched; chain and chores too', () => {
    const before = payloadOf(raw('v6'));
    const after = toV7(payloadOf(raw('v6')));
    for (const key of Object.keys(before).filter((k) => !['version', 'stats', 'quests', 'raids'].includes(k)))
      expect(after[key], key).toEqual(before[key]);
    expect(at(quests(after), 'chain')).toEqual(at(quests(before), 'chain'));
    expect(at(quests(after), 'chores')).toEqual(at(quests(before), 'chores'));
  });

  it('a raid on the road keeps its success and loot (hurries 0), and comes back as rolled', () => {
    const before = payloadOf(raw('v6'));
    const r = decodeSave(raw('v6'), MIGRATIONS);
    if (!r.ok) throw new Error(r.reason);
    const old = at(before, 'raids')['slots'] as Json[];
    const away = r.state.raids.slots.filter((s) => s.kind !== 'idle');
    expect(away.length).toBeGreaterThan(0);
    r.state.raids.slots.forEach((s, i) => {
      const was = old[i] ?? {};
      if (s.kind === 'idle') expect(was['kind']).toBe('idle');
      else expect(json(s.raid)).toEqual({ ...at(was, 'raid'), hurries: 0 });
    });
    expect(r.state.raids.pity).toBe(at(before, 'raids')['pity']);
  });

  it('v6-land2: storms 0 (land 1 kept its count), tiers of both lands, nets kept; it loads', () => {
    const v6 = payloadOf(raw('v6-land2'));
    const v7 = toV7(v6);
    const v = at(v6, 'village');
    const left = (v6['completedVillages'] as { levels: number[]; sichLevels: number[] }[]).reduce(
      (a, c) => a + tiersOf(c.levels, c.sichLevels),
      0,
    );
    expect(left).toBeGreaterThan(0);
    expect(at(v7, 'stats')['storms']).toBe(0);
    expect(at(v7, 'stats')['tiersReached']).toBe(
      tiersOf(Object.values(at(v, 'levels')) as number[], Object.values(at(v, 'sichLevels')) as number[]) + left,
    );
    expect(v7['village']).toEqual(v6['village']);
    // A land of nets offers the nets quests too; never the wind's.
    for (const id of at(quests(v7), 'weekly')['ids'] as string[]) expect(id).not.toBe('weekly.storms5');
    const r = decodeSave(raw('v6-land2'), MIGRATIONS);
    if (!r.ok) throw new Error(r.reason);
    expect(r.state.village.id).toBe('velykyi-luh');
  });

  it('v1 … v6 → v7: every older fixture loads with the v7 fields fresh', () => {
    for (const name of ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v6-land2']) {
      const r = decodeSave(raw(name), MIGRATIONS);
      if (!r.ok) throw new Error(`${name}: ${r.reason}`);
      expect(r.state.version, name).toBe(STATE_VERSION);
      expect(r.state.daily, name).toEqual({ step: 0, claimedDay: -1, doubledDay: -1 });
      expect(r.state.stats.pysankyEarned, name).toBe(r.state.currencies.pysanky);
      expect(r.state.quests.daily.day, name).toBe(dayAt(r.state.time.maxSeen, r.state.settings.tzOffsetMin));
    }
  });

  it('a damaged v6 payload, or a v6 envelope around another version, is a migration failure', () => {
    const v6 = payloadOf(raw('v6'));
    for (const bad of [
      null,
      [],
      { version: 6 },
      { ...v6, version: 5 },
      { ...v6, stats: null },
      { ...v6, stats: { ...at(v6, 'stats'), taps: '1' } },
      { ...v6, village: { ...at(v6, 'village'), id: 'atlantis' } },
      { ...v6, raids: { ...at(v6, 'raids'), slots: 3 } },
      { ...v6, completedVillages: {} },
    ]) {
      expect(migrate(bad, 6)).toEqual({ ok: false });
      expect(decodeSave(envelope(bad, 6), MIGRATIONS)).toMatchObject({ ok: false, reason: 'migration' });
    }
  });
});

describe('v7 fields in saves: newer is never touched; a round trip loses nothing (M8-04)', () => {
  it('a save newer than this build (envelope or payload) is «newer»: refused and blocks both slots', () => {
    const g = game();
    const newer = STATE_VERSION + 1;
    expect(decodeSave(envelope(g, newer), MIGRATIONS)).toEqual({ ok: false, reason: 'newer' });
    expect(decodeSave(envelope({ ...g, version: newer }, STATE_VERSION), MIGRATIONS)).toEqual({
      ok: false,
      reason: 'newer',
    });
    expect(chooseSave(envelope(g, STATE_VERSION), envelope({ ...g, version: newer }, newer), MIGRATIONS)).toEqual({
      kind: 'newer',
      slot: 'b',
    });
  });

  it('decode → encode → decode: a migrated v6 game and a game with every v7 field in use come back the same', () => {
    const g = game(
      {
        currencies: { ...at(game(), 'currencies'), pysanky: 40 },
        daily: { step: 3, claimedDay: DAY, doubledDay: DAY },
        ads: { day: DAY, total: 4, at: { gift: T0 + HOUR - MIN, fair: T0 + HOUR }, counts: { fair: 2, gift: 1 } },
        boosts: { fairUntil: T0 + 3 * HOUR, visitor: null },
        shop: {
          owned: ['raidSlot', 'offlineHour.1', 'khortytsia.banner'],
          equipped: { banner: 'khortytsia.banner' },
          sinks: { day: DAY, counts: { tailwind: 2 } },
        },
        purchases: { granted: [HEX(1), HEX(2)], cache: { noAds: true, starter: false, checkedAt: T0 + HOUR } },
      },
      { pysankyEarned: 400, pysankySpent: 360, adsRewarded: 9, calendarClaims: 3 },
    );
    expect(reason(g)).toBe('ok');
    for (const p of [toCurrent(toV7(payloadOf(raw('v6')))), g]) {
      const first = decodeSave(envelope(p, STATE_VERSION), MIGRATIONS);
      if (!first.ok) throw new Error(first.reason);
      const again = decodeSave(encodeSave(first.state, first.seq), MIGRATIONS);
      if (!again.ok) throw new Error(again.reason);
      expect(again.state).toEqual(first.state);
      expect(json(again.state)).toEqual(p);
    }
  });
});

describe('validateState v7: the gate of ADR 022', () => {
  it('a new game: the v7 fields fresh and valid; the quests of its day and week', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    expect(s.version).toBe(STATE_VERSION);
    expect(s.quests.daily.day).toBe(dayAt(T0, 0));
    expect(s.quests.weekly.week).toBe(weekOfDay(dayAt(T0, 0)));
    expect(reason(json(s))).toBe('ok');
  });

  it('pysanky held = earned − spent; never above PYSANKY_MAX; never more spent than earned', () => {
    const cur = at(game(), 'currencies');
    expect(reason(game({ currencies: { ...cur, pysanky: 5 } }, { pysankyEarned: 7, pysankySpent: 2 }))).toBe('ok');
    expect(reason(game({ currencies: { ...cur, pysanky: 5 } }, { pysankyEarned: 7, pysankySpent: 1 }))).toBe(
      'range at currencies.pysanky',
    );
    expect(reason(game({ currencies: { ...cur, pysanky: PYSANKY_MAX + 1 } }, { pysankyEarned: PYSANKY_MAX + 1 }))).toBe(
      'range at currencies.pysanky',
    );
    expect(reason(game({}, { pysankyEarned: 1, pysankySpent: 2 }))).toBe('range at stats.pysankySpent');
    // The ledger is bounded (exact in a double): earned and spent at most PYSANKY_LEDGER_MAX.
    const ledger = { pysankyEarned: PYSANKY_LEDGER_MAX, pysankySpent: PYSANKY_LEDGER_MAX };
    expect(reason(game({}, ledger))).toBe('ok');
    expect(reason(game({}, { ...ledger, pysankyEarned: PYSANKY_LEDGER_MAX + 1 }))).toBe('range at stats.pysankyEarned');
  });

  it('purchase token hashes: SHA-256 hex, each once, at most PURCHASES_GRANTED_MAX', () => {
    const p = (granted: unknown[]): Json =>
      game({ purchases: { granted, cache: { noAds: false, starter: false, checkedAt: 0 } } });
    expect(reason(p([HEX(1)]))).toBe('ok');
    expect(reason(p([HEX(1).toUpperCase().replace(/^0/, 'A')]))).toBe('range at purchases.granted.0');
    expect(reason(p(['abc']))).toBe('range at purchases.granted.0');
    expect(reason(p([HEX(1), HEX(1)]))).toBe('range at purchases.granted.1');
    expect(reason(p([7]))).toBe('type at purchases.granted.0');
    expect(reason(p(Array.from({ length: PURCHASES_GRANTED_MAX + 1 }, (_, i) => HEX(i))))).toBe(
      'range at purchases.granted',
    );
  });

  it('the purchases cache is only a cache: its shape is checked, its checkedAt no later than maxSeen', () => {
    const c = (cache: Json): Json => game({ purchases: { granted: [], cache } });
    expect(reason(c({ noAds: true, starter: true, checkedAt: T0 + 2 * HOUR }))).toBe('ok');
    expect(reason(c({ noAds: 1, starter: true, checkedAt: 0 }))).toBe('type at purchases.cache.noAds');
    expect(reason(c({ noAds: true, starter: true, checkedAt: T0 + 3 * HOUR }))).toBe(
      'range at purchases.cache.checkedAt',
    );
    expect(reason(c({ noAds: true, starter: true, checkedAt: 0, passUntil: 9 }))).toBe(
      'unknownKey at purchases.cache.passUntil',
    );
  });

  describe('a raid hurried (`hurries` > 0) may come back any time after its start, within its duration', () => {
    const tier = RAID_TIERS[RAID_TIERS.length - 1];
    if (tier === undefined) throw new Error('content: a raid tier');
    const dur = tier.durationSec * 1000;
    const startedAt = T0 + HOUR;
    const region = 'porohy';
    const slot = (hurries: number, returnAt: number): Json =>
      game(
        {
          raids: {
            slots: [
              {
                kind: 'running',
                raid: {
                  region,
                  tier: tier.id,
                  startedAt,
                  returnAt,
                  success: false,
                  rumor: false,
                  loot: { ducats: '1', glory: '1', pysanky: 0, relic: null },
                  hurries,
                },
              },
              { kind: 'idle' },
              { kind: 'idle' },
            ],
            rumorDay: -1,
            pity: 0,
          },
        },
        { raidsSent: 1 },
      );
    const early = startedAt + Math.floor(dur * RAIDS.minTimeMult) - 1;
    it('not hurried: the v5 window holds', () => {
      expect(reason(slot(0, startedAt + dur))).toBe('ok');
      expect(reason(slot(0, early))).toBe('range at raids.slots.0.raid.returnAt');
    });
    it('hurried: earlier is fine, but never at its start or past its duration', () => {
      expect(reason(slot(1, early))).toBe('ok');
      expect(reason(slot(2, startedAt + 1))).toBe('ok');
      expect(reason(slot(1, startedAt))).toBe('range at raids.slots.0.raid.returnAt');
      expect(reason(slot(1, startedAt + dur + 1))).toBe('range at raids.slots.0.raid.returnAt');
    });
    it('at most the placement cap of hurries, a whole number', () => {
      expect(RAID_HURRIES.length - 1).toBe(ADS.placements.raidHurry.cap.n);
      expect(reason(slot(ADS.placements.raidHurry.cap.n + 1, startedAt + dur))).toBe(
        'range at raids.slots.0.raid.hurries',
      );
      expect(reason(slot(0.5, startedAt + dur))).toBe('range at raids.slots.0.raid.hurries');
    });
  });

  it('the fair runs at most fairMaxSec past maxSeen', () => {
    const max = T0 + 2 * HOUR + ADS.placements.fair.reward.fairMaxSec * 1000;
    expect(reason(game({ boosts: { fairUntil: max, visitor: null } }))).toBe('ok');
    expect(reason(game({ boosts: { fairUntil: max + 1, visitor: null } }))).toBe('range at boosts.fairUntil');
  });

  it('ads: the day total within ADS.dailyTotal, a daily placement within its cap, counts within the total, counted in stats', () => {
    const ads = (a: Json, stats: Json = { adsRewarded: 25 }): Json =>
      game({ ads: { day: DAY, total: 0, at: {}, counts: {}, ...a } }, stats);
    expect(reason(ads({ total: ADS.dailyTotal, counts: { fair: ADS.placements.fair.cap.n } }))).toBe('ok');
    expect(reason(ads({ total: ADS.dailyTotal + 1 }))).toBe('range at ads.total');
    expect(reason(ads({ total: 25, counts: { gift: ADS.placements.gift.cap.n + 1 } }))).toBe(
      'range at ads.counts.gift',
    );
    expect(reason(ads({ total: 2, counts: { fair: 2, gift: 1 } }))).toBe('range at ads.counts');
    expect(reason(ads({ total: 3 }, { adsRewarded: 2 }))).toBe('range at stats.adsRewarded');
    expect(reason(ads({ at: { gift: T0 + 3 * HOUR } }))).toBe('range at ads.at.gift');
    expect(reason(ads({ day: LAST_DAY + 1 }))).toBe('range at ads.day');
    // A placement this build does not know (an M6 one in a later build) is dropped, never refused.
    expect(reason(ads({ total: 1, counts: { stork: 1 } }))).toBe('ok');
  });

  it('the calendar: step 0…6, days no later than the last, a doubled day only a claimed one, a claim counted', () => {
    const cal = (d: Json, stats: Json = { calendarClaims: 1 }): Json =>
      game({ daily: { step: 0, claimedDay: -1, doubledDay: -1, ...d } }, stats);
    const last = CALENDAR.pysanky.length - 1;
    expect(reason(cal({ step: last, claimedDay: DAY, doubledDay: DAY }, { calendarClaims: last }))).toBe('ok');
    // Each claim moves the step once: a step past the claims counted is a crafted calendar (review M8-04).
    expect(reason(cal({ step: 2 }, { calendarClaims: 1 }))).toBe('range at daily.step');
    expect(reason(cal({ step: CALENDAR.pysanky.length }))).toBe('range at daily.step');
    expect(reason(cal({ claimedDay: LAST_DAY + 1 }))).toBe('range at daily.claimedDay');
    expect(reason(cal({ claimedDay: DAY - 1, doubledDay: DAY }))).toBe('range at daily.doubledDay');
    expect(reason(cal({ claimedDay: DAY }, { calendarClaims: 0 }))).toBe('range at stats.calendarClaims');
  });

  it('dailies: 3 distinct known ids, bases no higher than their counters, the bonus only after all three, counted', () => {
    const d = at(quests(game()), 'daily');
    const ids = d['ids'] as string[];
    expect(reason(withQuests('daily', { ids: [ids[0], ids[0], ids[2]] }))).toBe('range at quests.daily.ids');
    expect(reason(withQuests('daily', { ids: ['daily.gone', ids[1], ids[2]] }))).toBe('range at quests.daily.ids.0');
    expect(reason(withQuests('daily', { ids: ids.slice(0, 2) }))).toBe('range at quests.daily.ids');
    expect(reason(withQuests('daily', { base: [1e9, 0, 0] }))).toBe('range at quests.daily.base.0');
    expect(reason(withQuests('daily', { bonus: true, claimed: [true, true, false] }, { dailyClaims: 2 }))).toBe(
      'range at quests.daily.bonus',
    );
    expect(reason(withQuests('daily', { bonus: true, claimed: [true, true, true] }, { dailyClaims: 3 }))).toBe('ok');
    expect(reason(withQuests('daily', { claimed: [true, true, false] }, { dailyClaims: 1 }))).toBe(
      'range at stats.dailyClaims',
    );
    expect(reason(withQuests('daily', { rerolls: { ad: ADS.placements.dailyReroll.cap.n + 1, pysanky: 0 } }))).toBe(
      'range at quests.daily.rerolls.ad',
    );
    expect(reason(withQuests('daily', { rerolls: { ad: 0, pysanky: SINKS.reroll.limit.perDay + 1 } }))).toBe(
      'range at quests.daily.rerolls.pysanky',
    );
    expect(reason(withQuests('daily', { day: LAST_DAY + 1 }))).toBe('range at quests.daily.day');
  });

  it('weeklies: the chest only after all three, doubled only once open, the week no later than the last, counted', () => {
    const all = { claimed: [true, true, true] };
    expect(reason(withQuests('weekly', { ...all, chest: true, doubled: true }, { weeklyClaims: 3 }))).toBe('ok');
    expect(reason(withQuests('weekly', { chest: true, claimed: [true, false, true] }, { weeklyClaims: 3 }))).toBe(
      'range at quests.weekly.chest',
    );
    expect(reason(withQuests('weekly', { ...all, doubled: true }, { weeklyClaims: 3 }))).toBe(
      'range at quests.weekly.doubled',
    );
    expect(reason(withQuests('weekly', all, { weeklyClaims: 2 }))).toBe('range at stats.weeklyClaims');
    expect(reason(withQuests('weekly', { week: weekOfDay(LAST_DAY) + 1 }))).toBe('range at quests.weekly.week');
    const ids = at(quests(game()), 'weekly')['ids'] as string[];
    expect(reason(withQuests('weekly', { ids: [ids[1], ids[1], ids[2]] }))).toBe('range at quests.weekly.ids');
  });

  it('the shop: items each once, a sink rank after the one before, worn only if owned and in its slot, daily sinks within their cap', () => {
    const shop = (s: Json): Json => game({ shop: { owned: [], equipped: {}, sinks: { day: -1, counts: {} }, ...s } });
    expect(reason(shop({ owned: ['offlineHour.1', 'offlineHour.2'] }))).toBe('ok');
    expect(reason(shop({ owned: ['raidSlot', 'raidSlot'] }))).toBe('range at shop.owned.1');
    expect(reason(shop({ owned: ['offlineHour.2'] }))).toBe('range at shop.owned.0');
    // An item this build does not know is dropped (append-only ids).
    expect(reason(shop({ owned: ['future.item'] }))).toBe('ok');
    const banner = 'khortytsia.banner';
    expect(COSMETICS[banner].slot).toBe('banner');
    expect(reason(shop({ owned: [banner], equipped: { banner } }))).toBe('ok');
    expect(reason(shop({ equipped: { banner } }))).toBe('range at shop.equipped.banner');
    expect(reason(shop({ owned: [banner], equipped: { house: banner } }))).toBe('range at shop.equipped.house');
    expect(reason(shop({ sinks: { day: DAY, counts: { tailwind: SINKS.tailwind.limit.perDay } } }))).toBe('ok');
    expect(reason(shop({ sinks: { day: DAY, counts: { tailwind: SINKS.tailwind.limit.perDay + 1 } } }))).toBe(
      'range at shop.sinks.counts.tailwind',
    );
    expect(reason(shop({ sinks: { day: LAST_DAY + 1, counts: {} } }))).toBe('range at shop.sinks.day');
    expect(reason(shop({ equipped: JSON.parse('{"__proto__":"x"}') as Json }))).toBe(
      'forbiddenKey at shop.equipped.__proto__',
    );
  });

  it('tiersReached and storms: whole numbers ≥ 0 (no floor from the levels: a quest counts only their growth)', () => {
    expect(reason(game({}, { tiersReached: 0, storms: 0 }))).toBe('ok');
    expect(reason(game({}, { tiersReached: -1 }))).toBe('range at stats.tiersReached');
    expect(reason(game({}, { storms: 1.5 }))).toBe('range at stats.storms');
  });

  it('every new object is exact: an unknown key is refused', () => {
    for (const [key, value] of [
      ['daily', { step: 0, claimedDay: -1, doubledDay: -1, streak: 1 }],
      ['ads', { day: -1, total: 0, at: {}, counts: {}, extra: 1 }],
      ['boosts', { fairUntil: 0, more: 1 }],
      ['shop', { owned: [], equipped: {}, sinks: { day: -1, counts: {} }, gold: 1 }],
    ] as const)
      expect(reason(game({ [key]: value }))).toMatch(/^unknownKey at /);
    expect(reason({ ...game(), adCaps: {} })).toBe('unknownKey at adCaps');
  });
});

describe('the v7 fixture and the frozen shape (M8-04)', () => {
  it('v7.json (captured: seed 7, 8 days) is a played land-1 game: raids out, counters kept by play, held = earned − spent', () => {
    const boot = chooseSave(raw('v7'), null, MIGRATIONS);
    if (boot.kind !== 'loaded') throw new Error(boot.kind);
    const s = boot.state;
    expect(s.version).toBe(STATE_VERSION);
    expect(s.raids.slots.some((x) => x.kind === 'running' && x.raid.hurries === 0)).toBe(true);
    expect(s.stats.tiersReached).toBeGreaterThan(0);
    expect(s.stats.storms).toBe(s.village.mechanic.kind === 'wind' ? s.village.mechanic.stormsSurvived : 0);
    expect(s.currencies.pysanky).toBe(s.stats.pysankyEarned - s.stats.pysankySpent);
    expect(s.stats.pysankyEarned).toBeGreaterThan(0);
  });

  it('3 dailies and 3 weeklies, hurries 0…cap: the counts the save shape holds', () => {
    expect([DAILY.count, WEEKLY.count]).toEqual([3, 3]);
    expect(RAID_HURRIES).toEqual(Array.from({ length: ADS.placements.raidHurry.cap.n + 1 }, (_, i) => i));
  });

  it('shop items: every cosmetic, every `once` sink by id, every `ranked` sink rank by rank — nothing else', () => {
    const sinks = SINK_IDS.flatMap((id): string[] => {
      const limit: (typeof SINKS)[typeof id]['limit'] = SINKS[id].limit;
      if (limit.kind === 'once') return [id];
      if (limit.kind === 'ranked') return limit.prices.map((_, i) => `${id}.${String(i + 1)}`);
      return [];
    });
    expect([...SHOP_ITEM_IDS].sort()).toEqual([...COSMETIC_IDS, ...sinks].sort());
  });
});
