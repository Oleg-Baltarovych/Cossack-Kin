// Save v7 → v8 (plan M8-06b; SPEC §9.3, §4.3; ADR 022 amendment 1): the ad ledger's shared `lastAt` becomes a time per
// placement (`ads.at`), so the gift's 2 h run from the last gift. Migration 007 hands the shared time to the gift
// (30 s unchanged, the gift never waits less than under v7); the v8 gate bounds every time by `maxSeen` and drops a
// placement it does not know, as it does for the counts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ADS } from '../../../src/content/monetization.ts';
import { fnv1a32 } from '../../../src/core/save/checksum.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { chooseSave } from '../../../src/core/save/load.ts';
import { migrate, MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { createInitialState, STATE_VERSION } from '../../../src/core/state.ts';
import { adOffer } from '../../../src/core/systems/ads.ts';
import { dayAt } from '../../../src/core/systems/quests.ts';

const T0 = 1_763_400_000_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DIR = 'tests/fixtures/saves';
type Json = Record<string, unknown>;
const raw = (name: string): string => readFileSync(`${DIR}/${name}.json`, 'utf8').trim();
const payloadOf = (text: string): Json => JSON.parse((JSON.parse(text) as { payload: string }).payload) as Json;
const json = (v: unknown): Json => JSON.parse(JSON.stringify(v)) as Json;
const envelope = (payload: unknown, version: number, seq = 1): string => {
  const p = JSON.stringify(payload);
  return JSON.stringify({ version, seq, checksum: fnv1a32(p), payload: p });
};
const toV8 = (payload: unknown): Json => {
  const m = migrate(payload, 7, MIGRATIONS, 8);
  if (!m.ok) throw new Error('migration');
  return m.value as Json;
};
const reason = (value: unknown): string => {
  const r = validateState(value);
  return r.ok ? 'ok' : `${r.error.reason} at ${r.error.path}`;
};
const at = (o: Json, key: string): Json => o[key] as Json;

/** The v7 fixture's payload with its ad ledger replaced (a v7 game that watched ads). */
const v7With = (ads: Json): Json => ({ ...payloadOf(raw('v7')), ads });
const LAST_SEEN = (at(payloadOf(raw('v7')), 'time') as { maxSeen: number }).maxSeen;

/** A new land-1 game two hours in (JSON form), `ads` on top. */
function game(ads: Json): Json {
  const g = json(createInitialState({ seed: 7, now: T0 }));
  return {
    ...g,
    time: { lastSeen: T0 + 2 * HOUR, maxSeen: T0 + 2 * HOUR, created: T0 },
    ads: { day: dayAt(T0 + 2 * HOUR, 0), total: 0, at: {}, counts: {}, ...ads },
    stats: { ...at(g, 'stats'), adsRewarded: 25 },
  };
}

describe('migration v7 → v8 (M8-06b)', () => {
  it('the v7 fixture (no ad watched): version 8, `at` empty, everything else untouched', () => {
    const before = payloadOf(raw('v7'));
    const after = toV8(before);
    expect(after['version']).toBe(8);
    expect(after['ads']).toEqual({ day: -1, total: 0, at: {}, counts: {} });
    for (const key of Object.keys(before).filter((k) => !['version', 'ads'].includes(k)))
      expect(after[key], key).toEqual(before[key]);
  });

  it('a shared lastAt becomes the gift time: max(at) = lastAt, the counts and the day kept', () => {
    const ads = { day: 20_400, total: 3, lastAt: LAST_SEEN - HOUR, counts: { fair: 2, gift: 1 } };
    expect(toV8(v7With(ads))['ads']).toEqual({
      day: 20_400,
      total: 3,
      at: { gift: LAST_SEEN - HOUR },
      counts: { fair: 2, gift: 1 },
    });
  });

  it('a migrated gift waits no less than under v7: 2 h from the shared time, the 30 s for the rest', () => {
    const last = LAST_SEEN - 30 * MIN;
    // An earlier day's ledger: today's counts start again, the time carries (as it did in v7).
    const m = decodeSave(envelope(v7With({ day: -1, total: 0, lastAt: last, counts: {} }), 7), MIGRATIONS);
    if (!m.ok) throw new Error(m.reason);
    const cd = ADS.placements.gift.reward.cooldownSec * 1000;
    expect(adOffer(m.state, 'gift', undefined, LAST_SEEN, { noAds: false })).toEqual({
      kind: 'cooldown',
      until: last + cd,
    });
    expect(adOffer(m.state, 'fair', undefined, LAST_SEEN, { noAds: false }).kind).not.toBe('cooldown');
  });

  it('a malformed v7 ledger is a refusal (migration) with the envelope seq, never a fresh game', () => {
    for (const ads of [{ day: -1, total: 0, counts: {} }, { day: -1, total: 0, lastAt: '5', counts: {} }, null]) {
      const text = envelope(v7With(ads as Json), 7, 4);
      expect(decodeSave(text, MIGRATIONS)).toEqual({ ok: false, reason: 'migration', seq: 4 });
      expect(chooseSave(text, null, MIGRATIONS)).toEqual({ kind: 'unreadable', slot: 'a' });
    }
  });

  it('every older fixture (v1…v7, v6-land2) walks to the current version and passes the gate', () => {
    for (const name of ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v6-land2', 'v7']) {
      const r = decodeSave(raw(name), MIGRATIONS);
      if (!r.ok) throw new Error(`${name}: ${r.reason}`);
      expect(r.state.version, name).toBe(STATE_VERSION);
      expect(reason(json(r.state)), name).toBe('ok');
    }
  });

  it('a save newer than this build (envelope or payload) is «newer»: refused, and blocks both slots', () => {
    const g = game({});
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
});

describe('validateState v8: ads.at (M8-06b)', () => {
  it('each placement time 0…maxSeen', () => {
    expect(reason(game({ at: { gift: T0 + 2 * HOUR, fair: 0 } }))).toBe('ok');
    expect(reason(game({ at: { gift: T0 + 2 * HOUR + 1 } }))).toBe('range at ads.at.gift');
    expect(reason(game({ at: { fair: -1 } }))).toBe('range at ads.at.fair');
    expect(reason(game({ at: { fair: 1.5 } }))).toBe('range at ads.at.fair');
    expect(reason(game({ at: [] }))).toBe('type at ads.at');
  });

  it('a placement this build does not know is dropped, never refused; __proto__ is refused', () => {
    // `stork` was this example until M6-04 appended it (ADR 022: sparse, no bump) — now kept like any known one.
    const r = validateState(game({ at: { toloka: T0, gift: T0 } }));
    expect(r.ok && r.state.ads.at).toEqual({ gift: T0 });
    const known = validateState(game({ at: { stork: T0, gift: T0 } }));
    expect(known.ok && known.state.ads.at).toEqual({ stork: T0, gift: T0 });
    expect(reason(game({ at: JSON.parse(`{"__proto__":${String(T0)}}`) as Json }))).toBe(
      'forbiddenKey at ads.at.__proto__',
    );
  });

  it('the v7 shape is refused at v8: lastAt is an unknown key, at is required', () => {
    expect(reason(game({ lastAt: 0 }))).toBe('unknownKey at ads.lastAt');
    const noAt = Object.fromEntries(Object.entries(at(game({}), 'ads')).filter(([k]) => k !== 'at'));
    expect(reason({ ...game({}), ads: noAt })).toMatch(/ads\.at$/);
  });

  it('decode → encode → decode: a game with per-placement times comes back the same', () => {
    const g = game({ total: 2, at: { gift: T0 + HOUR, fair: T0 + HOUR + MIN }, counts: { gift: 1, fair: 1 } });
    expect(reason(g)).toBe('ok');
    const first = decodeSave(envelope(g, STATE_VERSION), MIGRATIONS);
    if (!first.ok) throw new Error(first.reason);
    const again = decodeSave(encodeSave(first.state, first.seq), MIGRATIONS);
    if (!again.ok) throw new Error(again.reason);
    expect(again.state).toEqual(first.state);
    expect(json(again.state)).toEqual(g);
  });
});

describe('the v8 fixture (M8-06b)', () => {
  it('v8.json (captured: seed 7, 8 days, then a gift and a fair a minute apart) holds a time per placement', () => {
    const boot = chooseSave(raw('v8'), null, MIGRATIONS);
    if (boot.kind !== 'loaded') throw new Error(boot.kind);
    const s = boot.state;
    expect(s.version).toBe(STATE_VERSION);
    const gift = s.ads.at.gift ?? 0;
    expect(s.ads.at).toEqual({ gift, fair: gift + MIN });
    expect(s.ads.counts).toEqual({ gift: 1, fair: 1 });
    expect(s.ads.total).toBe(2);
    expect(s.stats.adsRewarded).toBe(2);
    // The gift waits its own 2 h; the next ad of another placement only the shared 30 s after the fair.
    const cd = ADS.placements.gift.reward.cooldownSec * 1000;
    const later = s.time.lastSeen + ADS.cooldownSec.watched * 1000;
    expect(adOffer(s, 'gift', undefined, later, { noAds: false })).toEqual({ kind: 'cooldown', until: gift + cd });
    expect(adOffer(s, 'calendarDouble', undefined, later, { noAds: false }).kind).not.toBe('cooldown');
  });
});
