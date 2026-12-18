// Resettling (plan M5-08; SPEC §3.6 «Модель M5»; ADR 018; Q3, Q4, Q9): the regalia formula at its bounds and its
// inverse, the refusals, and `RESETTLE` ↔ behaviour — every `carry` row byte-identical, every `reset` row the new
// land's fresh start, every `credit` paid and then fresh, every `grow` by its `how`; the game after a move passes the
// save gate.
import { describe, expect, it } from 'vitest';
import { DAILY, WEEKLY, type PoolQuestDef } from '../../../src/content/quests.ts';
import { offered } from '../../../src/core/systems/daily.ts';
import { poolNeeds, poolRoom } from '../../../src/core/systems/day-roll.ts';
import { landOf } from '../../../src/content/lands.ts';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { PRESTIGE, RESETTLE, type ResettleField } from '../../../src/content/prestige.ts';
import { SICH_BUILDING_IDS } from '../../../src/content/sich.ts';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { freshVillage, type GameState } from '../../../src/core/state.ts';
import {
  applyPrestige,
  regaliaFor,
  regaliaLifetime,
  regaliaAt,
  regaliaNextAt,
  regaliaNow,
  resettle,
  resettlePreview,
} from '../../../src/core/systems/prestige.ts';
import { newQuests } from '../../../src/core/systems/quests.ts';
import { adOffer, applyAds } from '../../../src/core/systems/ads.ts';
import { ADS } from '../../../src/content/monetization.ts';
import { ACHIEVEMENTS, VISITOR_BUFFS } from '../../../src/content/meta.ts';
import { storkSlot } from '../../../src/core/systems/meta-time.ts';
import { dayAt } from '../../../src/core/systems/quests.ts';
import { visitSlot } from '../../../src/core/systems/visitors.ts';
import { bloomed, moved } from './prestige-states.ts';

const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);
const LAND1 = landOf('khortytsia');
const LAND2 = landOf('velykyi-luh');
/** The lifetime that gives exactly `n` regalia in `land` by the formula (n² × scale × base / mult²). */
const exactly = (n: number, scale: number): Big =>
  Big.from((n ** 2 * scale * PRESTIGE.regaliaBase) / PRESTIGE.regaliaMult ** 2);
const read = (o: object, field: string): unknown =>
  field.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], o);
const bytes = (v: unknown): string => JSON.stringify(v);
/**
 * `s` with the v9 meta in use on odd seeds (M6-06): a stork and a visit taken, a traveller's buff running, news
 * answered, achievements claimed — so every v9 `RESETTLE` row is tested on a value that would show a wrong rule.
 */
function withMeta(s: GameState, seed: number): GameState {
  if (seed % 2 === 0) return s;
  const t = s.time.lastSeen;
  const ids = ACHIEVEMENTS.list.slice(0, 2).map((a) => a.id);
  return {
    ...s,
    stork: { slot: storkSlot(t) - 1 },
    visitors: { slot: visitSlot(t) },
    boosts: {
      ...s.boosts,
      visitor: { id: 'kobzar', until: t + VISITOR_BUFFS.durationSec * 1000, doubled: seed % 4 === 1 },
    },
    news: { n: 3, day: dayAt(t, s.settings.tzOffsetMin) },
    achievements: ids,
    stats: { ...s.stats, storks: 5, newsAnswered: 3, visitorBuffs: 2, achievementsClaimed: ids.length },
  };
}
const rejected = (events: readonly GameEvent[]) =>
  events.flatMap((e) => (e.type === 'ActionRejected' ? [e.reason] : []));

describe('regalia (Q4): floor(mult × sqrt(lifetime / (scale × base)))', () => {
  it('nothing earned → 0; the formula exactly at a threshold, one ducat short is one less', () => {
    expect(regaliaFor(Big.ZERO, LAND1)).toBe(0);
    for (const land of [LAND1, LAND2])
      for (const n of [1, 2, 7, 10, 49, 50, 51, 333]) {
        const at = exactly(n, land.scale);
        expect(regaliaFor(at, land), `${land.id} ${String(n)}`).toBe(n);
        expect(regaliaFor(at.sub(Math.max(1, at.toNumber() * 1e-12)), land), `${land.id} ${String(n)} − 1`).toBe(n - 1);
      }
  });

  it('scale-free: the same lifetime / scale gives the same regalia in every land', () => {
    for (const l of [3e12, 1e13, 7.7e13])
      expect(regaliaFor(Big.from(l * LAND2.scale), LAND2)).toBe(regaliaFor(Big.from(l), LAND1));
  });

  it('regaliaNextAt: there the regalia are exactly one more, one ducat before it still the same (credits count)', () => {
    for (const seed of SEEDS) {
      for (const s of [bloomed(seed), bloomed(seed, { report: true }), moved(seed)]) {
        const land = landOf(s.village.id);
        const now = regaliaNow(s);
        expect(now).toBe(regaliaFor(regaliaLifetime(s), land));
        const next = regaliaNextAt(s);
        if (next === null) throw new Error('test setup: at the regalia cap');
        expect(next.gt(regaliaLifetime(s))).toBe(true);
        expect(regaliaFor(next, land)).toBe(now + 1);
        expect(regaliaFor(next.sub(1), land)).toBe(now);
      }
    }
  });
});

describe('regaliaAt / regaliaNextAt: the inverse over the whole range (review M5-08)', () => {
  /**
   * «One ducat less»: a ducat while the lifetime is a safe integer; past 2⁵³ a ducat is below the float's (and `Big`'s)
   * resolution, so one relative step of 1e-14 — still far under one regalia's width (n² × 1e-14 ≪ 2n).
   */
  const below = (x: Big): Big => (x.lte(Number.MAX_SAFE_INTEGER) ? x.sub(1) : x.mul(1 - 1e-14));
  // Seeded n over 1 … regaliaMax: small, round, powers of two and their neighbours, and an LCG spread.
  const ns = new Set<number>([1, 2, 3, 49, 50, 999, 1000, 1001, PRESTIGE.regaliaMax - 1, PRESTIGE.regaliaMax]);
  for (let k = 1; 2 ** k <= PRESTIGE.regaliaMax; k++) for (const d of [-1, 0, 1]) ns.add(2 ** k + d);
  let x = 12345;
  for (let i = 0; i < 400; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    ns.add(1 + (x % PRESTIGE.regaliaMax));
  }

  it('regaliaFor(regaliaAt(n)) = n and one step below gives n − 1, in every land', () => {
    for (const land of [LAND1, LAND2])
      for (const n of ns) {
        if (n < 1 || n > PRESTIGE.regaliaMax) continue;
        const at = regaliaAt(n, land);
        expect(regaliaFor(at, land), `${land.id} ${String(n)}`).toBe(n);
        expect(regaliaFor(below(at), land), `${land.id} ${String(n)} below`).toBe(n - 1);
      }
  });

  it('the cap: a lifetime past any float gives regaliaMax, and there is no next one', () => {
    const inf = Big.from(1e300).mul(1e300);
    expect(Number.isFinite(inf.toNumber())).toBe(false);
    for (const land of [LAND1, LAND2]) {
      expect(regaliaFor(inf, land)).toBe(PRESTIGE.regaliaMax);
      expect(regaliaFor(regaliaAt(PRESTIGE.regaliaMax, land).mul(4), land)).toBe(PRESTIGE.regaliaMax);
    }
    const s = bloomed(1);
    const capped = { ...s, village: { ...s.village, lifetimeDucats: inf } };
    expect(regaliaNow(capped)).toBe(PRESTIGE.regaliaMax);
    expect(regaliaNextAt(capped)).toBeNull();
  });
});

describe('resettle: refusals (Q9)', () => {
  it('before the Bloom: notBloomed, and the state is only advanced', () => {
    const s = bloomed(3);
    const short = { ...s, village: { ...s.village, sichLevels: { ...s.village.sichLevels, kurins: 0 } } };
    expect(resettlePreview(short)).toEqual({ ok: false, reason: 'notBloomed' });
    const r = applyPrestige(short, { type: 'resettle' }, short.time.lastSeen);
    expect(rejected(r.events)).toEqual(['notBloomed']);
    expect(r.state).toBe(short);
  });

  it('land 2 bloomed: noNextLand (the road to the sea opens in an update)', () => {
    const s = moved(4);
    if (s.village.id !== 'velykyi-luh') throw new Error('test setup');
    const levels = Object.fromEntries(Object.keys(s.village.levels).map((k) => [k, 60]));
    const sichLevels = Object.fromEntries(SICH_BUILDING_IDS.map((k) => [k, 30]));
    const done: GameState = {
      ...s,
      village: {
        ...s.village,
        levels: { ...s.village.levels, ...levels },
        sichLevels: { ...s.village.sichLevels, ...sichLevels },
        mechanic: { ...s.village.mechanic, catchTotal: LAND2.bloomGoal.n },
      },
    };
    expect(resettlePreview(done)).toEqual({ ok: false, reason: 'noNextLand' });
    expect(rejected(applyPrestige(done, { type: 'resettle' }, done.time.lastSeen).events)).toEqual(['noNextLand']);
  });
});

describe('resettle: RESETTLE row ↔ behaviour (property over seeded bloomed games)', () => {
  const rows = Object.entries(RESETTLE) as [ResettleField, (typeof RESETTLE)[ResettleField]][];

  it('the seeded games carry something: a raid on the road, legacy ranks, culture, a waiting report', () => {
    const games = SEEDS.map((seed) => withMeta(bloomed(seed, { report: seed % 2 === 0 }), seed));
    expect(games.some((s) => s.raids.slots.some((x) => x.kind !== 'idle'))).toBe(true);
    expect(games.some((s) => (s.legacyTree.chest ?? 0) > 0)).toBe(true);
    expect(games.some((s) => s.returnReport !== null)).toBe(true);
    expect(games.every((s) => Object.keys(s.culture).length > 0)).toBe(true);
    expect(games.some((s) => s.boosts.visitor !== null && s.achievements.length > 0 && s.news.n > 0)).toBe(true);
  });

  it('carry byte-identical; reset = the new land fresh; credit paid then fresh; grow by its how', () => {
    for (const seed of SEEDS) {
      const before = withMeta(bloomed(seed, { report: seed % 2 === 0 }), seed);
      const p = resettlePreview(before);
      if (!p.ok) throw new Error(`seed ${String(seed)}: ${p.reason}`);
      const after = p.state;
      const at = before.time.lastSeen;
      const village = freshVillage(LAND2.id);
      const chest = LEGACY_NODES.find((n) => n.effect.kind === 'startDucats');
      const chestDucats =
        chest?.effect.kind === 'startDucats' ? chest.effect.perRank * (before.legacyTree[chest.id] ?? 0) : 0;
      const report = before.returnReport;
      const regalia = regaliaFor(regaliaLifetime(before), LAND1);
      expect(p.regalia).toBe(regalia);
      expect(regalia).toBeGreaterThan(0);
      const fresh: Partial<Record<ResettleField, unknown>> = {
        'currencies.ducats': Big.from(LAND2.start.ducats + chestDucats * LAND2.scale),
        village,
        'quests.chain': newQuests({ village, stats: before.stats }, before.seed, at, before.settings.tzOffsetMin).chain,
        returnReport: null,
        tribute: { claimedAt: at },
        // v9: a traveller's buff ends with the move.
        'boosts.visitor': null,
      };
      const grown: Partial<Record<ResettleField, unknown>> = {
        'currencies.glory': before.currencies.glory.add(report?.glory ?? 0),
        'currencies.regalia': before.currencies.regalia + regalia,
        completedVillages: [
          {
            id: LAND1.id,
            levels: LAND1.buildingIds.map((id) => levelOf(before.village, id)),
            sichLevels: SICH_BUILDING_IDS.map((id) => before.village.sichLevels[id]),
            bloomedAt: at,
          },
        ],
        stats: {
          ...before.stats,
          resettles: before.stats.resettles + 1,
          regaliaEarned: before.stats.regaliaEarned + regalia,
        },
      };
      for (const [field, row] of rows) {
        const got = bytes(read(after, field));
        const tag = `seed ${String(seed)} ${field} (${row.rule})`;
        switch (row.rule) {
          case 'carry':
            // The daily/weekly sets go on, but an unclaimed quest the new land cannot offer gives way (review M8-05).
            if (field === 'quests.daily' || field === 'quests.weekly') {
              const kind = field === 'quests.daily' ? 'daily' : 'weekly';
              const was = before.quests[kind];
              const now = after.quests[kind];
              const pool: readonly PoolQuestDef[] = kind === 'daily' ? DAILY.pool : WEEKLY.pool;
              for (const i of [0, 1, 2] as const) {
                const kept = now.ids[i] === was.ids[i] && now.base[i] === was.base[i];
                const def = pool.find((q) => q.id === was.ids[i]);
                const gone = !was.claimed[i] && def !== undefined && !offered(def, poolNeeds(after), poolRoom(after));
                expect(kept !== gone, `${tag} ${String(i)}`).toBe(true);
              }
              expect(bytes({ ...now, ids: was.ids, base: was.base }), tag).toBe(bytes(was));
              break;
            }
            expect(got, tag).toBe(bytes(read(before, field)));
            break;
          case 'reset':
          case 'credit':
            expect(field in fresh, tag).toBe(true);
            expect(got, tag).toBe(bytes(fresh[field]));
            break;
          case 'grow':
            expect(field in grown, tag).toBe(true);
            expect(got, tag).toBe(bytes(grown[field]));
            break;
        }
      }
      // The credit was paid: its event, before the move's.
      const types = p.events.map((e) => e.type);
      expect(types.at(-1)).toBe('Resettled');
      expect(types.includes('ReturnClaimed')).toBe(report !== null);
      expect(p.events.at(-1)).toEqual({ type: 'Resettled', from: LAND1.id, to: LAND2.id, regalia });
    }
  });

  it('the ad times carry: a gift watched before the move still waits its 2 h after it (save v8 `ads.at`, M8-06b)', () => {
    const watched = { noAds: false };
    const s = bloomed(1);
    const gift = s.time.lastSeen + 60 * 1000;
    const g = applyAds(s, { type: 'adReward', placement: 'gift', proof: 'rewarded' }, gift, watched);
    expect(rejected(g.events)).toEqual([]);
    const after = applyPrestige(g.state, { type: 'resettle' }, gift + 60 * 1000);
    expect(after.events.some((e) => e.type === 'Resettled')).toBe(true);
    expect(after.state.village.id).toBe('velykyi-luh');
    expect(after.state.ads.at).toEqual({ gift });
    const until = gift + ADS.placements.gift.reward.cooldownSec * 1000;
    expect(adOffer(after.state, 'gift', undefined, until - 1, watched)).toEqual({ kind: 'cooldown', until });
    expect(adOffer(after.state, 'gift', undefined, until, watched).kind).toBe('ready');
  });

  it('preview = action; the game after the move passes the save gate (encode → decode)', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      const s = withMeta(bloomed(seed, { report: seed % 2 === 1 }), seed);
      const p = resettlePreview(s);
      const r = resettle(s);
      if (!p.ok || typeof r === 'string') throw new Error('test setup');
      expect(r.state).toEqual(p.state);
      expect(r.events).toEqual(p.events);
      const via = applyPrestige(s, { type: 'resettle' }, s.time.lastSeen);
      expect(via.events.some((e) => e.type === 'Resettled')).toBe(true);
      const decoded = decodeSave(encodeSave(via.state), MIGRATIONS);
      expect(decoded.ok, `seed ${String(seed)}`).toBe(true);
      if (decoded.ok) expect(bytes(decoded.state)).toBe(bytes(via.state));
    }
  });
});
