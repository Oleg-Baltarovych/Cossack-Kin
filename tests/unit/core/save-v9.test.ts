// Save v8 → v9 (plan M6-06, §0; SPEC §9.3; ADR 026): one bump for the M6 meta — the stork's and the visitors' last
// slots, the visitor buff, the news ledger, the claimed achievements and their counters. Migration 008 starts each
// empty (slots −1, news { 0, −1 }, no achievements, no buff, counters 0). The v9 gate refuses each new invariant.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, VISITOR_BUFFS } from '../../../src/content/meta.ts';
import { fnv1a32 } from '../../../src/core/save/checksum.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { chooseSave } from '../../../src/core/save/load.ts';
import { migrate, MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { createInitialState, STATE_VERSION, TZ_OFFSET_MIN } from '../../../src/core/state.ts';
import { storkSlot } from '../../../src/core/systems/stork.ts';
import { dayAt } from '../../../src/core/systems/quests.ts';
import { visitSlot } from '../../../src/core/systems/visitors.ts';

const T0 = 1_763_400_000_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = T0 + 2 * HOUR;
const BUFF_MS = VISITOR_BUFFS.durationSec * 1000;
const LAST_DAY = dayAt(NOW, TZ_OFFSET_MIN.max) + 1;
const DIR = 'tests/fixtures/saves';
type Json = Record<string, unknown>;
const raw = (name: string): string => readFileSync(`${DIR}/${name}.json`, 'utf8').trim();
const payloadOf = (text: string): Json => JSON.parse((JSON.parse(text) as { payload: string }).payload) as Json;
const json = (v: unknown): Json => JSON.parse(JSON.stringify(v)) as Json;
const envelope = (payload: unknown, version: number, seq = 1): string => {
  const p = JSON.stringify(payload);
  return JSON.stringify({ version, seq, checksum: fnv1a32(p), payload: p });
};
const toV9 = (payload: unknown): Json => {
  const m = migrate(payload, 8, MIGRATIONS, 9);
  if (!m.ok) throw new Error('migration');
  return m.value as Json;
};
const reason = (value: unknown): string => {
  const r = validateState(value);
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};
const at = (o: Json, key: string): Json => o[key] as Json;
const ID0 = ACHIEVEMENTS.list[0].id;
const ID1 = ACHIEVEMENTS.list[1].id;

/** A new land-1 game two hours in (JSON form), `over` on top of the root and `stats` on top of its counters. */
function game(over: Json = {}, stats: Json = {}): Json {
  const g = json(createInitialState({ seed: 7, now: T0 }));
  return {
    ...g,
    time: { lastSeen: NOW, maxSeen: NOW, created: T0 },
    ...over,
    stats: { ...at(g, 'stats'), ...stats },
  };
}
const NEW_STATS = ['storks', 'newsAnswered', 'visitorBuffs', 'achievementsClaimed'] as const;

describe('migration v8 → v9 (M6-06)', () => {
  it.each(['v8', 'v8-shop'])('%s: version 9, the M6 fields empty, everything else untouched', (name) => {
    const before = payloadOf(raw(name));
    const after = toV9(before);
    expect(after['version']).toBe(9);
    expect(after['stork']).toEqual({ slot: -1 });
    expect(after['visitors']).toEqual({ slot: -1 });
    expect(after['news']).toEqual({ n: 0, day: -1 });
    expect(after['achievements']).toEqual([]);
    expect(after['boosts']).toEqual({ ...at(before, 'boosts'), visitor: null });
    expect(after['stats']).toEqual({
      ...at(before, 'stats'),
      storks: 0,
      newsAnswered: 0,
      visitorBuffs: 0,
      achievementsClaimed: 0,
    });
    for (const key of Object.keys(before).filter((k) => !['version', 'boosts', 'stats'].includes(k)))
      expect(after[key], key).toEqual(before[key]);
    expect(reason(after)).toBe('ok');
  });

  it('v9 keys crafted into a v8 payload are overwritten by the migration, never carried', () => {
    const v8 = payloadOf(raw('v8'));
    const crafted = {
      ...v8,
      stork: { slot: 9e12 },
      visitors: { slot: 9e12 },
      news: { n: 40, day: 1e6 },
      achievements: [ID0, ID1],
      boosts: { ...at(v8, 'boosts'), visitor: { id: 'kobzar', until: 9e15, doubled: true } },
      stats: { ...at(v8, 'stats'), storks: 7, achievementsClaimed: 50 },
    };
    expect(toV9(crafted)).toEqual(toV9(v8));
  });

  it('a malformed v8 payload is a refusal (migration) with the envelope seq, never a fresh game', () => {
    const v8 = payloadOf(raw('v8'));
    for (const broken of [
      { ...v8, boosts: null },
      { ...v8, stats: [] },
      { ...v8, version: 7 },
    ]) {
      const text = envelope(broken, 8, 5);
      expect(decodeSave(text, MIGRATIONS)).toEqual({ ok: false, reason: 'migration', seq: 5 });
      expect(chooseSave(text, null, MIGRATIONS)).toEqual({ kind: 'unreadable', slot: 'a' });
    }
  });

  it('every older fixture (v1…v8, v6-land2, v8-shop) walks to v9 and passes the gate', () => {
    for (const name of ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v6-land2', 'v7', 'v8', 'v8-shop']) {
      const r = decodeSave(raw(name), MIGRATIONS);
      if (!r.ok) throw new Error(`${name}: ${r.reason}`);
      expect(r.state.version, name).toBe(9);
      expect(r.state.boosts.visitor, name).toBeNull();
      expect(reason(json(r.state)), name).toBe('ok');
    }
  });

  it('a v10 save (envelope or payload) is «newer»: refused, and blocks both slots', () => {
    const g = game();
    expect(STATE_VERSION).toBe(9);
    expect(decodeSave(envelope(g, 10), MIGRATIONS)).toEqual({ ok: false, reason: 'newer' });
    expect(decodeSave(envelope({ ...g, version: 10 }, 9), MIGRATIONS)).toEqual({ ok: false, reason: 'newer' });
    expect(chooseSave(envelope(g, 9), envelope({ ...g, version: 10 }, 10), MIGRATIONS)).toEqual({
      kind: 'newer',
      slot: 'b',
    });
  });
});

describe('validateState v9: the gate of ADR 026', () => {
  it('a new game: the M6 fields empty and valid', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    expect(s.stork).toEqual({ slot: -1 });
    expect(s.visitors).toEqual({ slot: -1 });
    expect(s.news).toEqual({ n: 0, day: -1 });
    expect(s.achievements).toEqual([]);
    expect(s.boosts).toEqual({ fairUntil: 0, visitor: null });
    for (const k of NEW_STATS) expect(s.stats[k], k).toBe(0);
    expect(reason(json(s))).toBe('ok');
  });

  it('stork.slot: −1 … the slot of maxSeen', () => {
    const last = storkSlot(NOW);
    expect(reason(game({ stork: { slot: last } }, { storks: 1 }))).toBe('ok');
    // A caught slot was counted.
    expect(reason(game({ stork: { slot: last } }))).toBe('range at stats.storks');
    expect(reason(game({ stork: { slot: last + 1 } }))).toBe('range at stork.slot');
    expect(reason(game({ stork: { slot: -2 } }))).toBe('range at stork.slot');
    expect(reason(game({ stork: { slot: 1.5 } }))).toBe('range at stork.slot');
    expect(reason(game({ stork: { slot: -1, at: 0 } }))).toBe('unknownKey at stork.at');
  });

  it('visitors.slot: −1 … the visit slot of maxSeen', () => {
    const last = visitSlot(NOW);
    expect(reason(game({ visitors: { slot: last } }, { visitorBuffs: 1 }))).toBe('ok');
    // A tapped visit was counted (M6-08: every tap, the chumak's too).
    expect(reason(game({ visitors: { slot: last } }))).toBe('range at stats.visitorBuffs');
    expect(reason(game({ visitors: { slot: last + 1 } }, { visitorBuffs: 1 }))).toBe('range at visitors.slot');
    expect(reason(game({ visitors: { slot: -2 } }, { visitorBuffs: 1 }))).toBe('range at visitors.slot');
    expect(reason(game({ visitors: null }))).toBe('type at visitors');
  });

  it('boosts.visitor: a buffing visitor, until ≤ maxSeen + buffSec (doubled: 2 ×), doubled a boolean', () => {
    const buff = (v: Json | null, buffs = 1): Json =>
      game({ boosts: { fairUntil: 0, visitor: v } }, { visitorBuffs: buffs });
    expect(reason(buff(null, 0))).toBe('ok');
    expect(reason(buff({ id: 'kobzar', until: NOW + BUFF_MS, doubled: false }))).toBe('ok');
    expect(reason(buff({ id: 'kobzar', until: NOW + BUFF_MS + 1, doubled: false }))).toBe(
      'range at boosts.visitor.until',
    );
    expect(reason(buff({ id: 'kobzar', until: NOW + 2 * BUFF_MS, doubled: true }))).toBe('ok');
    expect(reason(buff({ id: 'kobzar', until: NOW + 2 * BUFF_MS + 1, doubled: true }))).toBe(
      'range at boosts.visitor.until',
    );
    // A buff running was counted.
    expect(reason(buff({ id: 'kobzar', until: NOW, doubled: false }, 0))).toBe('range at stats.visitorBuffs');
    expect(reason(buff({ id: 'kobzar', until: -1, doubled: false }))).toBe('range at boosts.visitor.until');
    expect(reason(buff({ id: 'kobzar', until: NOW, doubled: 1 }))).toBe('type at boosts.visitor.doubled');
    expect(reason(buff({ id: 'kobzar', until: NOW, doubled: false, x: 1 }))).toBe('unknownKey at boosts.visitor.x');
    expect(reason(buff({ id: 7, until: NOW, doubled: false }))).toBe('type at boosts.visitor.id');
    // A visitor who leaves no buff in this build — unknown (renamed, dropped) or paid at once (the chumak; a visitor
    // content turns into one) — loses the buff, never the save.
    for (const id of ['skomorokh', 'chumak']) {
      const r = validateState(buff({ id, until: NOW, doubled: false }));
      expect(r.ok && r.state.boosts.visitor, id).toBeNull();
    }
    expect(reason(game({ boosts: { fairUntil: 0 } }))).toBe('missing at boosts.visitor');
  });

  it('news: n ≤ newsAnswered, day −1 … the last day maxSeen can be anywhere', () => {
    const news = (n: number, day: number, answered = 3): Json => game({ news: { n, day } }, { newsAnswered: answered });
    expect(reason(news(3, LAST_DAY))).toBe('ok');
    expect(reason(news(0, -1, 0))).toBe('ok');
    expect(reason(news(4, LAST_DAY))).toBe('range at news.n');
    expect(reason(news(-1, -1))).toBe('range at news.n');
    expect(reason(news(1, LAST_DAY + 1))).toBe('range at news.day');
    expect(reason(news(1, -2))).toBe('range at news.day');
    expect(reason(game({ news: { n: 0, day: -1, pick: 'a' } }))).toBe('unknownKey at news.pick');
    // A day only with an answer, and an answer only with its day; a day was counted.
    expect(reason(news(0, LAST_DAY))).toBe('range at news.day');
    expect(reason(news(1, -1))).toBe('range at news.day');
    expect(reason(news(0, LAST_DAY, 0))).toBe('range at stats.newsAnswered');
  });

  it('achievements: unique, no more than claimed; an unknown id dropped', () => {
    const ach = (ids: unknown, claimed = 2): Json => game({ achievements: ids }, { achievementsClaimed: claimed });
    expect(reason(ach([ID0, ID1]))).toBe('ok');
    expect(reason(ach([ID0, ID0]))).toBe('range at achievements.1');
    expect(reason(ach([ID0, ID1], 1))).toBe('range at achievements');
    expect(reason(ach([ID0, 3]))).toBe('type at achievements.1');
    expect(reason(ach({}))).toBe('type at achievements');
    expect(reason(ach([], ACHIEVEMENTS.list.length))).toBe('ok');
    expect(reason(ach([], ACHIEVEMENTS.list.length + 1))).toBe('range at stats.achievementsClaimed');
    const r = validateState(ach(['notAnAchievement', ID1]));
    expect(r.ok && r.state.achievements).toEqual([ID1]);
  });

  it('every new counter is a whole number ≥ 0', () => {
    for (const k of NEW_STATS) {
      expect(reason(game({}, { [k]: -1 })), k).toBe(`range at stats.${k}`);
      expect(reason(game({}, { [k]: 0.5 })), k).toBe(`range at stats.${k}`);
      expect(reason(game({}, { [k]: '1' })), k).toBe(`type at stats.${k}`);
    }
  });

  it('the v8 shape is refused at v9: each M6 field is required', () => {
    for (const key of ['stork', 'visitors', 'news', 'achievements']) {
      const g = game();
      Reflect.deleteProperty(g, key);
      expect(reason(g), key).toBe(`missing at ${key}`);
    }
  });

  it('decode → encode → decode: a game with every v9 field in use comes back the same', () => {
    const g = game(
      {
        stork: { slot: storkSlot(NOW) - 3 },
        visitors: { slot: visitSlot(NOW) },
        boosts: { fairUntil: NOW + HOUR, visitor: { id: 'hanchar', until: NOW + BUFF_MS, doubled: false } },
        news: { n: 2, day: dayAt(NOW, 0) },
        achievements: [ID1, ID0],
      },
      { storks: 4, newsAnswered: 2, visitorBuffs: 1, achievementsClaimed: 2 },
    );
    expect(reason(g)).toBe('ok');
    const first = decodeSave(envelope(g, 9), MIGRATIONS);
    if (!first.ok) throw new Error(first.reason);
    const again = decodeSave(encodeSave(first.state, first.seq), MIGRATIONS);
    if (!again.ok) throw new Error(again.reason);
    expect(again.state).toEqual(first.state);
    expect(json(again.state)).toEqual(json(first.state));
  });
});

describe('the v9 fixture (M6-06)', () => {
  it('v9.json (seed 7, 4 days; a buff on, a news answered, 2 achievements) loads with no chain', () => {
    const boot = chooseSave(raw('v9'), null, null);
    if (boot.kind !== 'loaded') throw new Error(boot.kind);
    const s = boot.state;
    expect(s.version).toBe(9);
    expect(s.boosts.visitor?.until ?? 0).toBeGreaterThan(s.time.lastSeen);
    expect(s.visitors.slot).toBeGreaterThanOrEqual(0);
    expect(s.stats.visitorBuffs).toBeGreaterThanOrEqual(1);
    expect(s.news.n).toBe(1);
    expect(s.news.day).toBe(dayAt(s.time.lastSeen, s.settings.tzOffsetMin));
    expect(s.stats.newsAnswered).toBe(1);
    expect(s.achievements).toHaveLength(2);
    expect(s.stats.achievementsClaimed).toBe(2);
  });
});
