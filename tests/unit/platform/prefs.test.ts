// Device prefs (ADR 016, plan UI-03): `ck.prefs` is untrusted input — anything wrong gives the defaults, never a throw;
// a newer record is never written over; a write happens only when something changed.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFS,
  memoryPrefs,
  parsePrefs,
  PREFS_KEY,
  PREFS_MAX_CHARS,
  webPrefs,
  type Prefs,
} from '../../../src/platform/prefs.ts';

const CUSTOM: Prefs = {
  v: 3,
  motion: 'less',
  text: 'large',
  vibration: false,
  music: 3,
  sfx: 10,
  notify: 'on',
  look: 'light',
};
/** What a game before M6-12 wrote for the same choices. */
const V1 = { v: 1, motion: 'less', text: 'large', vibration: false, music: 3, sfx: 10 };
/** … and before the looks (ADR 030). */
const V2 = { ...V1, v: 2, notify: 'on' };

/** A localStorage stand-in that counts writes. */
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const writes: [string, string][] = [];
  return {
    data,
    writes,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      writes.push([k, v]);
      data.set(k, v);
    },
  };
}

describe('parsePrefs', () => {
  it('nothing stored → the defaults (motion follows the system, normal text, vibration on)', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS).toMatchObject({ v: 3, motion: 'system', text: 'normal', vibration: true, notify: 'unset' });
    expect(DEFAULT_PREFS.look).toBe('dark');
  });

  it('a valid record reads back as written', () => {
    expect(parsePrefs(JSON.stringify(CUSTOM))).toEqual(CUSTOM);
  });

  it.each([
    ['garbage', 'not json {'],
    ['an empty string', ''],
    ['a JSON number', '42'],
    ['JSON null', 'null'],
    ['an array', JSON.stringify([CUSTOM])],
    ['a __proto__ key', JSON.stringify(CUSTOM).replace('{', '{"__proto__":{"text":"large"},')],
    ['an unknown key', JSON.stringify({ ...CUSTOM, extra: 1 })],
    ['a missing key', JSON.stringify({ ...V2, v: 3 })],
    ['a v2 record with a missing key', JSON.stringify({ ...V1, v: 2 })],
    ['a v2 record with an unknown key', JSON.stringify({ ...V2, haptics: 'strong' })],
    ['an unknown look', JSON.stringify({ ...CUSTOM, look: 'navy' })],
    ['a v1 record with a missing key', JSON.stringify({ v: 1, motion: 'less', text: 'large', vibration: false })],
    ['a v1 record with an unknown key', JSON.stringify({ ...V1, haptics: 'strong' })],
    ['an unknown consent', JSON.stringify({ ...CUSTOM, notify: 'maybe' })],
    ['an unknown motion', JSON.stringify({ ...CUSTOM, motion: 'none' })],
    ['an unknown text size', JSON.stringify({ ...CUSTOM, text: 'huge' })],
    ['a string for a boolean', JSON.stringify({ ...CUSTOM, vibration: 'true' })],
    ['a volume above 10', JSON.stringify({ ...CUSTOM, music: 11 })],
    ['a negative volume', JSON.stringify({ ...CUSTOM, sfx: -1 })],
    ['a fractional volume', JSON.stringify({ ...CUSTOM, music: 2.5 })],
    ['an older version', JSON.stringify({ ...CUSTOM, v: 0 })],
    ['a newer version', JSON.stringify({ ...CUSTOM, v: 4 })],
    ['a string version', JSON.stringify({ ...CUSTOM, v: '2' })],
  ])('%s → the defaults, no throw', (_, raw) => {
    expect(parsePrefs(raw)).toEqual(DEFAULT_PREFS);
  });

  it('a v1 record keeps every choice; notifications are not asked about yet (ADR 027)', () => {
    expect(parsePrefs(JSON.stringify(V1))).toEqual({ ...V1, v: 3, notify: 'unset', look: 'dark' });
  });

  it('a v2 record keeps every choice and takes the default look (ADR 030)', () => {
    expect(parsePrefs(JSON.stringify(V2))).toEqual({ ...V2, v: 3, look: 'dark' });
  });

  it('a record over the size limit → the defaults, even when it would parse', () => {
    const padded = JSON.stringify(CUSTOM).replace('{', `{${' '.repeat(PREFS_MAX_CHARS)}`);
    expect(JSON.parse(padded)).toEqual(CUSTOM);
    expect(parsePrefs(padded)).toEqual(DEFAULT_PREFS);
  });

  it('the parsed record is a fresh plain object (no prototype tricks survive)', () => {
    const p = parsePrefs(JSON.stringify(CUSTOM));
    expect(Object.getPrototypeOf(p)).toBe(Object.prototype);
    expect(Object.keys(p).sort()).toEqual(Object.keys(DEFAULT_PREFS).sort());
  });
});

describe('webPrefs', () => {
  it('loads the stored record from ck.prefs', () => {
    const s = fakeStorage({ [PREFS_KEY]: JSON.stringify(CUSTOM) });
    expect(webPrefs(() => s).load()).toEqual(CUSTOM);
  });

  it('writes only changes: the same prefs as stored make no write', () => {
    const s = fakeStorage({ [PREFS_KEY]: JSON.stringify(CUSTOM) });
    const prefs = webPrefs(() => s);
    prefs.save(prefs.load());
    expect(s.writes).toEqual([]);
    prefs.save({ ...CUSTOM, text: 'normal' });
    prefs.save({ ...CUSTOM, text: 'normal' });
    expect(s.writes).toHaveLength(1);
    expect(parsePrefs(s.data.get(PREFS_KEY) ?? null)).toEqual({ ...CUSTOM, text: 'normal' });
  });

  it('a v1 record is written as v3 with the next change, the other choices kept', () => {
    const s = fakeStorage({ [PREFS_KEY]: JSON.stringify(V1) });
    const prefs = webPrefs(() => s);
    prefs.save({ ...prefs.load(), notify: 'off' });
    expect(JSON.parse(s.data.get(PREFS_KEY) ?? '')).toEqual({ ...V1, v: 3, notify: 'off', look: 'dark' });
  });

  it('a newer record is never written over (the defaults stay in memory)', () => {
    const newer = JSON.stringify({ ...CUSTOM, v: 4, haptics: 'strong' });
    const s = fakeStorage({ [PREFS_KEY]: newer });
    const prefs = webPrefs(() => s);
    expect(prefs.load()).toEqual(DEFAULT_PREFS);
    prefs.save({ ...DEFAULT_PREFS, text: 'large' });
    expect(s.writes).toEqual([]);
    expect(s.data.get(PREFS_KEY)).toBe(newer);
  });

  it('a record over the size limit is never written over (it may be a newer one that grew)', () => {
    const big = JSON.stringify({ ...CUSTOM, v: 4, notes: 'x'.repeat(PREFS_MAX_CHARS) });
    const s = fakeStorage({ [PREFS_KEY]: big });
    const prefs = webPrefs(() => s);
    expect(prefs.load()).toEqual(DEFAULT_PREFS);
    prefs.save({ ...DEFAULT_PREFS, motion: 'less' });
    expect(s.writes).toEqual([]);
    expect(s.data.get(PREFS_KEY)).toBe(big);
  });

  it('a record with an extra key is replaced: new keys need a v bump (ADR 016)', () => {
    const s = fakeStorage({ [PREFS_KEY]: JSON.stringify({ ...CUSTOM, haptics: 'strong' }) });
    const prefs = webPrefs(() => s);
    expect(prefs.load()).toEqual(DEFAULT_PREFS);
    prefs.save({ ...DEFAULT_PREFS, text: 'large' });
    expect(s.data.get(PREFS_KEY)).toBe(JSON.stringify({ ...DEFAULT_PREFS, text: 'large' }));
  });

  it('a damaged record is replaced on the next change', () => {
    const s = fakeStorage({ [PREFS_KEY]: '{oops' });
    const prefs = webPrefs(() => s);
    expect(prefs.load()).toEqual(DEFAULT_PREFS);
    prefs.save({ ...DEFAULT_PREFS, motion: 'full' });
    expect(parsePrefs(s.data.get(PREFS_KEY) ?? null)).toEqual({ ...DEFAULT_PREFS, motion: 'full' });
  });

  it('a storage that throws (blocked, quota, private mode) gives the defaults and never throws', () => {
    const blocked = (): never => {
      throw new DOMException('denied', 'SecurityError');
    };
    expect(webPrefs(blocked).load()).toEqual(DEFAULT_PREFS);
    expect(() => {
      webPrefs(blocked).save(CUSTOM);
    }).not.toThrow();
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    };
    const prefs = webPrefs(() => full);
    expect(() => {
      prefs.save(CUSTOM);
    }).not.toThrow();
  });
});

describe('memoryPrefs', () => {
  it('keeps what was saved, starting from the given record or the defaults', () => {
    expect(memoryPrefs().load()).toEqual(DEFAULT_PREFS);
    const prefs = memoryPrefs(CUSTOM);
    expect(prefs.load()).toEqual(CUSTOM);
    prefs.save({ ...CUSTOM, sfx: 0 });
    expect(prefs.load()).toEqual({ ...CUSTOM, sfx: 0 });
  });
});
