// Save v5 → v6 (plan M5-06, §0, Q5, Q7, Q11, Q15; SPEC §9.3, §9.5; ADR 018, 019): the village a union by land id
// with its own mechanic state, the legacy tree, the lands of the kin, the tribute, `settings.autoBuy` and the new
// counters. Migration 005 keeps a v5 game in Khortytsia and carries the raids (pity included) as they are. The v6
// gate refuses each new invariant (one test each) and opens land 2 only to what land 2 may hold.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CULTURE_NODES, maxRankByLand } from '../../../src/content/culture.ts';
import { START } from '../../../src/content/economy.ts';
import { LANDS, landOf } from '../../../src/content/lands.ts';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { RAID_TIERS, REGIONS } from '../../../src/content/raids.ts';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import { STORY_BEATS } from '../../../src/content/story.ts';
import { NETS, WATER } from '../../../src/content/villages/velykyi-luh.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { applyPrestige } from '../../../src/core/systems/prestige.ts';
import { applyNets } from '../../../src/core/systems/village-mechanics/nets-actions.ts';
import { fnv1a32 } from '../../../src/core/save/checksum.ts';
import { chooseSave } from '../../../src/core/save/load.ts';
import { migrate, MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { createInitialState, freshVillage, STATE_VERSION, V6_NET_SLOTS } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';

const T0 = 1_763_400_000_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DIR = 'tests/fixtures/saves';
type Json = Record<string, unknown>;
const raw = (v: number): string => readFileSync(`${DIR}/v${String(v)}.json`, 'utf8').trim();
const payloadOf = (text: string): Json => JSON.parse((JSON.parse(text) as { payload: string }).payload) as Json;
const json = (v: unknown): Json => JSON.parse(JSON.stringify(v)) as Json;
const envelope = (payload: unknown, version: number): string => {
  const p = JSON.stringify(payload);
  return JSON.stringify({ version, seq: 1, checksum: fnv1a32(p), payload: p });
};
const migrated = (payload: unknown): Json => {
  const m = migrate(payload, 5, MIGRATIONS, 6);
  if (!m.ok) throw new Error('migration');
  return m.value as Json;
};
/** A v6 payload taken on through the rest of the chain (the gate checks the current version only). */
const latest = (v6: unknown): unknown => {
  const m = migrate(v6, 6);
  if (!m.ok) throw new Error('migration v6 → latest');
  return m.value;
};
/** `raids` as the rest of the chain leaves them: v7 adds `hurries: 0` to every roll. */
const withHurries = (raids: unknown): Json => {
  const r = raids as { slots: Json[] };
  return {
    ...r,
    slots: r.slots.map((x) => (x['kind'] === 'idle' ? x : { ...x, raid: { ...(x['raid'] as Json), hurries: 0 } })),
  };
};
const reason = (value: unknown): string => {
  const r = validateState(value);
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};
function found<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`content: no ${what}`);
  return value;
}

const LUH = landOf('velykyi-luh');
const LAND1_BEATS = STORY_BEATS.filter((b) => b.land === 'khortytsia').map((b) => b.id);
const LAND2_BEAT = found(
  STORY_BEATS.find((b) => b.land === 'velykyi-luh'),
  'a land-2 beat',
).id;
const tone = (id: string) =>
  found(
    NETS.tones.find((t) => t.id === id),
    `tone ${id}`,
  );
const stepTwo = found(
  NETS.steps.find((s) => s.step === 2),
  'nets step 2',
);

/** A land-1 game two hours in (JSON form), `over` on top, `stats` merged. */
function land1(over: Json = {}, stats: Json = {}): Json {
  const g = json(createInitialState({ seed: 7, now: T0 }));
  return {
    ...g,
    time: { lastSeen: T0 + 2 * HOUR, maxSeen: T0 + 2 * HOUR, created: T0 },
    ...over,
    stats: { ...(g['stats'] as Json), ...stats },
  };
}

/** Khortytsia as a land left behind at `bloomedAt` (JSON form). */
const khortytsiaLeft = (bloomedAt = T0 + HOUR): Json => ({
  id: 'khortytsia',
  levels: landOf('khortytsia').buildingIds.map(() => 50),
  sichLevels: SICH_BUILDING_IDS.map(() => 25),
  bloomedAt,
});

/** A land-2 game (JSON form): Khortytsia left an hour in, its chain from the start; `village`/`over`/`stats` on top. */
function land2(over: Json = {}, stats: Json = {}, mechanic: Json = {}): Json {
  const g = land1({}, { resettles: 1, regaliaEarned: 50, ...stats });
  const village = json(freshVillage('velykyi-luh'));
  return {
    ...g,
    village: { ...village, mechanic: { ...(village['mechanic'] as Json), ...mechanic } },
    completedVillages: [khortytsiaLeft()],
    quests: { ...(g['quests'] as Json), chain: { kind: 'listed', index: 0, base: 0 } },
    ...over,
  };
}

/** A set/ready net of `toneId` set at `setAt` (JSON form). */
const net = (toneId: string, setAt: number, extra: Json = {}): Json => ({
  tone: toneId,
  setAt,
  until: setAt + tone(toneId).durationSec * 1000,
  catch: 2,
  ducats: '100',
  ...extra,
});
const slots = (...first: Json[]): Json[] => [
  ...first,
  ...Array.from({ length: V6_NET_SLOTS - first.length }, () => ({ kind: 'idle' })),
];

describe('migration v5 → v6 (M5-06)', () => {
  it('the v5 fixture: version 6, still Khortytsia, empty tree and lands, tribute from lastSeen, autoBuy on, counters 0', () => {
    const v5 = payloadOf(raw(5));
    const v6 = migrated(v5);
    expect(v6['version']).toBe(6);
    expect(v6['village']).toEqual(v5['village']);
    expect(v6['legacyTree']).toEqual({});
    expect(v6['completedVillages']).toEqual([]);
    expect(v6['tribute']).toEqual({ claimedAt: (v5['time'] as { lastSeen: number }).lastSeen });
    expect((v6['settings'] as Json)['autoBuy']).toBe(START.autoBuy);
    expect(v6['stats']).toEqual({
      ...(v5['stats'] as Json),
      resettles: 0,
      regaliaEarned: 0,
      legacyRanks: 0,
      netsSet: 0,
      netsHauled: 0,
    });
    expect(reason(latest(v6))).toBe('ok');
  });

  it('grants nothing else: every v5 field but the version, stats and settings is untouched', () => {
    const before = payloadOf(raw(5));
    const after = migrated(payloadOf(raw(5)));
    for (const key of Object.keys(before).filter((k) => !['version', 'stats', 'settings'].includes(k)))
      expect(after[key], key).toEqual(before[key]);
    expect(after['settings']).toEqual({ ...(before['settings'] as Json), autoBuy: START.autoBuy });
  });

  it('raids on the road keep their roll (success and loot) and the pity carries over unchanged (Q15)', () => {
    const before = payloadOf(raw(5));
    const r = decodeSave(raw(5), MIGRATIONS);
    if (!r.ok) throw new Error(r.reason);
    expect(json(r.state.raids)).toEqual(withHurries(before['raids']));
    const away = r.state.raids.slots.filter((s) => s.kind !== 'idle');
    expect(away.length).toBeGreaterThan(0);
    expect(r.state.raids.pity).toBe((before['raids'] as { pity: number }).pity);
  });

  it('accepted (Q15): a v5 raid on the road counted the pity at its start, and its claim in v6 counts it again', () => {
    // v5.json: slot 0 a success without a relic, slot 1 a success with «Пернач»; the pity was 0 after both starts.
    const r = decodeSave(raw(5), MIGRATIONS);
    if (!r.ok) throw new Error(r.reason);
    const [plain, found] = r.state.raids.slots;
    if (plain?.kind !== 'running' || found?.kind !== 'running') throw new Error('fixture: two raids away');
    expect([plain.raid.success, plain.raid.loot.relic, found.raid.loot.relic]).toEqual([true, null, 'pernach']);
    expect(r.state.raids.pity).toBe(0);
    const back = Math.max(plain.raid.returnAt, found.raid.returnAt);
    // The success without a relic moves the pity on its claim (once more: player-favourable, bounded by the gate).
    const one = applyAny(r.state, { type: 'claimRaid', slot: 0 }, back);
    expect(one.state.raids.pity).toBe(1);
    expect(reason(json(one.state))).toBe('ok');
    // The find resets it.
    const two = applyAny(one.state, { type: 'claimRaid', slot: 1 }, back);
    expect(two.state.raids.pity).toBe(0);
  });

  it('regalia held in an old save (none in play) become regalia earned, so «held ≤ earned» never refuses it', () => {
    const v5 = payloadOf(raw(5));
    const v6 = migrated({ ...v5, currencies: { ...(v5['currencies'] as Json), regalia: 3 } });
    expect((v6['stats'] as Json)['regaliaEarned']).toBe(3);
    expect(reason(latest(v6))).toBe('ok');
  });

  it('v1 … v5 → v6: every older fixture loads in Khortytsia with the v6 fields fresh', () => {
    for (const v of [1, 2, 3, 4, 5]) {
      const r = decodeSave(raw(v), MIGRATIONS);
      if (!r.ok) throw new Error(`v${String(v)}: ${r.reason}`);
      expect(r.state.version).toBe(STATE_VERSION);
      expect(r.state.village.id).toBe('khortytsia');
      expect(r.state.completedVillages).toEqual([]);
      expect(r.state.legacyTree).toEqual({});
      expect(r.state.tribute.claimedAt).toBe(r.state.time.lastSeen);
      expect(r.state.settings.autoBuy).toBe(START.autoBuy);
    }
  });

  it('a damaged v5 payload, or a v5 envelope around another version, is a migration failure', () => {
    const v5 = payloadOf(raw(5));
    for (const bad of [
      null,
      [],
      { version: 5 },
      { ...v5, version: 4 },
      { ...v5, stats: null },
      { ...v5, settings: 1 },
      { ...v5, time: { lastSeen: '1' } },
    ]) {
      expect(migrate(bad, 5)).toEqual({ ok: false });
      expect(decodeSave(envelope(bad, 5), MIGRATIONS)).toMatchObject({ ok: false, reason: 'migration' });
    }
  });
});

describe('v6 saves: newer is never touched; a round trip loses nothing (M5-06)', () => {
  it('v6.json (captured: seed 7, 8 days) is a played land-1 game: raids out, heroes, culture; it re-encodes byte for byte', () => {
    const boot = chooseSave(raw(6), null, MIGRATIONS);
    if (boot.kind !== 'loaded') throw new Error(boot.kind);
    const s = boot.state;
    expect(s.version).toBe(STATE_VERSION);
    expect(s.village.id).toBe('khortytsia');
    expect(s.raids.slots.some((x) => x.kind === 'running')).toBe(true);
    expect(Object.keys(s.heroes).length).toBeGreaterThan(0);
    expect(Object.keys(s.culture).length).toBeGreaterThan(0);
    // Byte for byte only in its own version: re-encoded as v7 it decodes to the same game.
    const again = decodeSave(encodeSave(s, boot.seq), MIGRATIONS);
    expect(again.ok && again.state).toEqual(s);
  });

  it('a save newer than this build (envelope or payload) is «newer»: refused and blocks both slots', () => {
    const now = json(createInitialState({ seed: 3, now: T0 }));
    const newer = STATE_VERSION + 1;
    expect(decodeSave(envelope(now, newer), MIGRATIONS)).toEqual({ ok: false, reason: 'newer' });
    expect(decodeSave(envelope({ ...now, version: newer }, STATE_VERSION), MIGRATIONS)).toEqual({
      ok: false,
      reason: 'newer',
    });
    expect(chooseSave(envelope(now, STATE_VERSION), envelope({ ...now, version: newer }, newer), MIGRATIONS)).toEqual({
      kind: 'newer',
      slot: 'b',
    });
  });

  it('decode → encode → decode: a migrated v5 game and a land-2 game with nets out come back the same', () => {
    const net2 = net('h2', T0 + HOUR);
    const games: [Json, number][] = [
      [migrated(payloadOf(raw(5))), 6],
      [
        land2(
          { legacyTree: { glory: 2, harbor: 1 }, tribute: { claimedAt: T0 + HOUR } },
          { netsSet: 3, netsHauled: 1, legacyRanks: 3 },
          {
            slots: slots({ kind: 'set', net: net2 }, { kind: 'ready', net: net('h1', T0) }),
            catchTotal: stepTwo.fromCatch,
          },
        ),
        STATE_VERSION,
      ],
    ];
    for (const [g, version] of games) {
      const first = decodeSave(envelope(g, version), MIGRATIONS);
      if (!first.ok) throw new Error(first.reason);
      const again = decodeSave(encodeSave(first.state, first.seq), MIGRATIONS);
      if (!again.ok) throw new Error(again.reason);
      expect(again.state).toEqual(first.state);
      expect(json(again.state)).toEqual(version === 6 ? latest(g) : g);
    }
  });
});

describe('validateState v6: the village by land (ADR 019)', () => {
  it('a new game: Khortytsia, the v6 fields empty, tribute from the start, autoBuy on', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    expect(s.village.id).toBe('khortytsia');
    expect([s.legacyTree, s.completedVillages, s.tribute]).toEqual([{}, [], { claimedAt: T0 }]);
    expect(s.settings.autoBuy).toBe(START.autoBuy);
    const { resettles, regaliaEarned, legacyRanks, netsSet, netsHauled } = s.stats;
    expect([resettles, regaliaEarned, legacyRanks, netsSet, netsHauled]).toEqual([0, 0, 0, 0, 0]);
  });

  it('land 2 opens: its own buildings, the nets, Khortytsia left behind', () => {
    expect(reason(land2())).toBe('ok');
  });

  it('building ids are the land’s own: a land-1 id in land 2 is refused, and one missing too', () => {
    const v = json(freshVillage('velykyi-luh'));
    const levels = v['levels'] as Json;
    expect(reason(land2({ village: { ...v, levels: { ...levels, field: 1 } } }))).toBe(
      'unknownKey at village.levels.field',
    );
    const lacking = { ...levels };
    Reflect.deleteProperty(lacking, 'hayfield');
    expect(reason(land2({ village: { ...v, levels: lacking } }))).toBe('missing at village.levels.hayfield');
  });

  it('the mechanic is the land’s: wind in land 2 and nets in land 1 are refused', () => {
    const v = json(freshVillage('velykyi-luh'));
    expect(reason(land2({ village: { ...v, mechanic: { kind: 'wind', stormsSurvived: 0 } } }))).toMatch(
      /^(unknownKey|missing) at village\.mechanic\./,
    );
    const g = land1();
    const nets = json(freshVillage('velykyi-luh'))['mechanic'] as Json;
    expect(reason({ ...g, village: { ...(g['village'] as Json), mechanic: nets } })).toMatch(
      /^(unknownKey|missing) at village\.mechanic\./,
    );
  });

  it('an unknown land id is refused', () => {
    const g = land1();
    expect(reason({ ...g, village: { ...(g['village'] as Json), id: 'zaporizhzhia' } })).toBe('range at village.id');
  });
});

describe('validateState v6: the lands of the kin', () => {
  it('land 1 has none left behind: an entry is refused', () => {
    expect(reason(land1({ completedVillages: [khortytsiaLeft()] }, { resettles: 1 }))).toBe(
      'range at completedVillages',
    );
  });

  it('land 2 has left exactly land 1: none, or another id, is refused', () => {
    expect(reason(land2({ completedVillages: [] }, { resettles: 0 }))).toBe('range at completedVillages');
    expect(reason(land2({ completedVillages: [{ ...khortytsiaLeft(), id: 'velykyi-luh' }] }))).toBe(
      'range at completedVillages.0.id',
    );
  });

  it('a land left behind keeps a level per building and per Sich building, each in range', () => {
    const left = khortytsiaLeft();
    const short = { ...left, levels: (left['levels'] as number[]).slice(1) };
    expect(reason(land2({ completedVillages: [short] }))).toBe('range at completedVillages.0.levels');
    const sich = { ...left, sichLevels: [...(left['sichLevels'] as number[]), 1] };
    expect(reason(land2({ completedVillages: [sich] }))).toBe('range at completedVillages.0.sichLevels');
    const high = { ...left, levels: (left['levels'] as number[]).map(() => 10_000) };
    expect(reason(land2({ completedVillages: [high] }))).toBe('range at completedVillages.0.levels.0');
  });

  it('bloomedAt lies in the game’s time: before `created` or past `lastSeen` is refused', () => {
    expect(reason(land2({ completedVillages: [khortytsiaLeft(T0 - 1)] }))).toBe(
      'range at completedVillages.0.bloomedAt',
    );
    expect(reason(land2({ completedVillages: [khortytsiaLeft(T0 + 2 * HOUR + 1)] }))).toBe(
      'range at completedVillages.0.bloomedAt',
    );
  });

  it('stats.resettles = the lands left behind', () => {
    expect(reason(land2({}, { resettles: 2 }))).toBe('range at stats.resettles');
    expect(reason(land1({}, { resettles: 1 }))).toBe('range at stats.resettles');
  });
});

describe('validateState v6: regalia, the legacy tree and the tribute', () => {
  it('regalia held ≤ regalia ever earned', () => {
    const currencies = (regalia: number): Json => ({ ...(land2()['currencies'] as Json), regalia });
    expect(reason(land2({ currencies: currencies(50) }))).toBe('ok');
    expect(reason(land2({ currencies: currencies(51) }))).toBe('range at currencies.regalia');
  });

  it('a legacy rank is 1…maxRank of its node; an unknown node id is dropped', () => {
    const node = found(LEGACY_NODES[0], 'a legacy node');
    const at = (rank: unknown): string => reason(land2({ legacyTree: { [node.id]: rank } }, { legacyRanks: 100 }));
    expect(at(node.maxRank)).toBe('ok');
    expect(at(node.maxRank + 1)).toBe(`range at legacyTree.${node.id}`);
    expect(at(0)).toBe(`range at legacyTree.${node.id}`);
    const r = validateState(land2({ legacyTree: { gone: 3, [node.id]: 1 } }, { legacyRanks: 1 }));
    expect(r.ok && r.state.legacyTree).toEqual({ [node.id]: 1 });
  });

  it('legacyRanks ≥ Σ ranks: a crafted rank is not a bought one', () => {
    expect(reason(land2({ legacyTree: { glory: 2, chest: 1 } }, { legacyRanks: 3 }))).toBe('ok');
    expect(reason(land2({ legacyTree: { glory: 2, chest: 1 } }, { legacyRanks: 2 }))).toBe(
      'range at stats.legacyRanks',
    );
  });

  it('created ≤ tribute.claimedAt ≤ lastSeen', () => {
    expect(reason(land1({ tribute: { claimedAt: T0 } }))).toBe('ok');
    expect(reason(land1({ tribute: { claimedAt: T0 + 2 * HOUR } }))).toBe('ok');
    expect(reason(land1({ tribute: { claimedAt: T0 - 1 } }))).toBe('range at tribute.claimedAt');
    expect(reason(land1({ tribute: { claimedAt: T0 + 2 * HOUR + 1 } }))).toBe('range at tribute.claimedAt');
  });

  it('settings.autoBuy is a boolean', () => {
    const g = land1();
    expect(reason({ ...g, settings: { ...(g['settings'] as Json), autoBuy: 'yes' } })).toBe('type at settings.autoBuy');
  });
});

describe('validateState v6: the nets (like the raid slots)', () => {
  it('the slot list has its frozen length (= NETS.maxNets)', () => {
    expect(NETS.maxNets).toBe(V6_NET_SLOTS);
    expect(reason(land2({}, {}, { slots: [{ kind: 'idle' }] }))).toBe('range at village.mechanic.slots');
  });

  it('a slot past the nets of the step stays idle (step 1: one net)', () => {
    const second = [{ kind: 'idle' }, { kind: 'set', net: net('h1', T0) }];
    expect(reason(land2({}, { netsSet: 1 }, { slots: second }))).toBe('range at village.mechanic.slots.1.kind');
    expect(reason(land2({}, { netsSet: 1 }, { slots: second, catchTotal: stepTwo.fromCatch }))).toBe('ok');
  });

  it('a тоня opens at its step: the 4-h one before step 2 is refused', () => {
    const four = tone('h4');
    expect(four.fromStep).toBeGreaterThan(1);
    const g = (catchTotal: number): Json =>
      land2(
        { time: { lastSeen: T0 + 6 * HOUR, maxSeen: T0 + 6 * HOUR, created: T0 } },
        { netsSet: 1 },
        {
          slots: slots({ kind: 'set', net: net('h4', T0) }),
          catchTotal,
        },
      );
    expect(reason(g(0))).toBe('range at village.mechanic.slots.0.net.tone');
    expect(reason(g(stepTwo.fromCatch))).toBe('ok');
  });

  it('a net stands exactly its тоня: until = setAt + duration', () => {
    const at = (until: number): string =>
      reason(land2({}, { netsSet: 1 }, { slots: slots({ kind: 'set', net: net('h1', T0, { until }) }) }));
    expect(at(T0 + HOUR)).toBe('ok');
    expect(at(T0 + HOUR + 1)).toBe('range at village.mechanic.slots.0.net.until');
    expect(at(T0 + HOUR - 1)).toBe('range at village.mechanic.slots.0.net.until');
  });

  it('time bounds: set inside the game’s time; a ready net is back by maxSeen', () => {
    const one = (kind: string, setAt: number): string =>
      reason(land2({}, { netsSet: 1 }, { slots: slots({ kind, net: net('h1', setAt) }) }));
    expect(one('set', T0 - 1)).toBe('range at village.mechanic.slots.0.net.setAt');
    expect(one('set', T0 + 2 * HOUR + 1)).toBe('range at village.mechanic.slots.0.net.setAt');
    expect(one('ready', T0 + HOUR)).toBe('ok');
    expect(one('ready', T0 + HOUR + 1)).toBe('range at village.mechanic.slots.0.net.until');
  });

  it('a catch is at most the richest water for the whole тоня', () => {
    const richest = Math.max(...WATER.levels.map((w) => w.catchPerHour));
    const at = (c: number): string =>
      reason(land2({}, { netsSet: 1 }, { slots: slots({ kind: 'set', net: net('h1', T0, { catch: c }) }) }));
    expect(at(richest)).toBe('ok');
    expect(at(richest + 0.01)).toBe('range at village.mechanic.slots.0.net.catch');
    expect(at(-1)).toBe('range at village.mechanic.slots.0.net.catch');
  });

  it('nets out ≤ netsSet − netsHauled, and netsHauled ≤ netsSet', () => {
    const out = { slots: slots({ kind: 'set', net: net('h1', T0) }) };
    expect(reason(land2({}, { netsSet: 1, netsHauled: 1 }, out))).toBe('range at village.mechanic.slots');
    expect(reason(land2({}, { netsSet: 2, netsHauled: 1 }, out))).toBe('ok');
    expect(reason(land2({}, { netsSet: 1, netsHauled: 2 }))).toBe('range at stats.netsHauled');
  });
});

describe('validateState v6: content of one land never acts in another (M5-04 review)', () => {
  it('a beat of a land not lived in is refused; land 1’s beats stay valid in land 2', () => {
    expect(reason(land1({ story: { seen: [...LAND1_BEATS, LAND2_BEAT] } }))).toBe(
      `range at story.seen.${String(LAND1_BEATS.length)}`,
    );
    expect(reason(land2({ story: { seen: [...LAND1_BEATS, LAND2_BEAT] } }))).toBe('ok');
  });

  it('a raid region of a land not lived in is refused; a squad from the land left behind may still be away', () => {
    const tier = found(
      RAID_TIERS.find((t) => t.id === 'm30'),
      'm30',
    );
    const away = (region: string): Json => ({
      slots: [
        {
          kind: 'running',
          raid: {
            region,
            tier: tier.id,
            startedAt: T0,
            returnAt: T0 + tier.durationSec * 1000,
            success: true,
            rumor: false,
            loot: { ducats: '10', glory: '1', pysanky: 0, relic: null },
            hurries: 0,
          },
        },
        { kind: 'idle' },
        { kind: 'idle' },
      ],
      rumorDay: -1,
      pity: 0,
    });
    const land1Region = found(REGIONS.khortytsia[0], 'a land-1 region').id;
    const land2Region = found(REGIONS['velykyi-luh'][0], 'a land-2 region').id;
    expect(reason(land1({ raids: away(land2Region) }, { raidsSent: 1 }))).toBe('range at raids.slots.0.raid.region');
    expect(reason(land2({ raids: away(land1Region) }, { raidsSent: 1 }))).toBe('ok');
  });

  it('a quest goal names the current land’s buildings only', () => {
    const g = land1();
    const quests = g['quests'] as Json;
    const goal = (id: string): Json => ({
      ...quests,
      chain: { kind: 'generated', goal: { kind: 'building', id, level: 60 } },
    });
    expect(reason(land1({ quests: goal('field') }))).toBe('ok');
    expect(reason(land1({ quests: goal('hayfield') }))).toBe('range at quests.chain.goal.id');
    expect(reason(land2({ quests: goal('field') }))).toBe('range at quests.chain.goal.id');
  });

  it('Q11: a culture rank up to the deepest any land allows (deeper ranks of land 2), not past it', () => {
    const node = found(CULTURE_NODES[0], 'a culture node');
    const deepest = Math.max(...LANDS.map((l) => maxRankByLand(node, l.id)));
    expect(deepest).toBeGreaterThan(node.maxRank);
    const at = (rank: number): string => reason(land1({ culture: { [node.id]: rank } }, { cultureRanks: 100 }));
    expect(at(deepest)).toBe('ok');
    expect(at(deepest + 1)).toBe(`range at culture.${node.id}`);
  });

  it('the land registry and the v6 shape agree: land 2 is a land of the nets', () => {
    expect(LUH.mechanic.kind).toBe('nets');
    expect(freshVillage('velykyi-luh').mechanic).toEqual({
      kind: 'nets',
      slots: Array.from({ length: V6_NET_SLOTS }, () => ({ kind: 'idle' })),
      catchTotal: 0,
    });
  });
});

describe('v6-land2 fixture (M5-08): a played game moved to land 2', () => {
  const text = readFileSync(`${DIR}/v6-land2.json`, 'utf8').trim();

  it('loads through the boot path; land 2 with a net set, Khortytsia a land of the kin, a legacy rank; re-encodes as is', () => {
    const r = decodeSave(text, MIGRATIONS);
    if (!r.ok) throw new Error(r.reason);
    const s = r.state;
    expect(s.village.id).toBe('velykyi-luh');
    expect(s.village.mechanic.kind === 'nets' && s.village.mechanic.slots.some((x) => x.kind === 'set')).toBe(true);
    expect(s.completedVillages.map((c) => c.id)).toEqual(['khortytsia']);
    expect(s.stats.resettles).toBe(1);
    expect(Object.values(s.legacyTree).some((rank) => rank > 0)).toBe(true);
    expect(s.stats.regaliaEarned).toBeGreaterThan(0);
    expect(chooseSave(text, null, MIGRATIONS).kind).toBe('loaded');
    // Byte for byte only in its own version: re-encoded as v7 it decodes to the same game.
    const again = decodeSave(encodeSave(s, 1), MIGRATIONS);
    expect(again.ok && again.state).toEqual(s);
  });

  it('plays on: the net comes in and is hauled, the tribute pays', () => {
    const r = decodeSave(text, MIGRATIONS);
    if (!r.ok) throw new Error(r.reason);
    const later = r.state.time.lastSeen + 4 * HOUR;
    const hauled = applyNets(r.state, { type: 'haulNets', slot: 0 }, later);
    expect(hauled.events.some((e) => e.type === 'NetsHauled')).toBe(true);
    const tribute = applyPrestige(hauled.state, { type: 'claimTribute' }, later);
    expect(tribute.events.some((e) => e.type === 'TributeClaimed')).toBe(true);
  });
});
