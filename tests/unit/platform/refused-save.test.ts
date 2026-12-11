// @vitest-environment jsdom
// «Почати заново» on the refused-save screen and the kept copies in Settings (ADR 024, plan M8-04b AC 6 + review):
// a kept copy is never destroyed before a newer verified copy exists, a different older copy turns `_prev`, and the
// slots go only if nobody wrote them since the boot.
import { afterEach, describe, expect, it } from 'vitest';
import { refusedCopies, refusedFileName, startAnew } from '../../../src/platform/refusedSave.ts';

/** A save-shaped text: its payload's `time.lastSeen` dates it (seq restarts after a reset, so it does not). */
const env = (lastSeen: number, tag: string): string =>
  JSON.stringify({ version: 7, seq: 1, checksum: '00000000', payload: JSON.stringify({ time: { lastSeen }, tag }) });

const DAY = 86_400_000;
const T = Date.UTC(2026, 5, 1, 10);

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const local = (): KV => localStorage;

afterEach(() => {
  localStorage.clear();
});

const raw = { a: env(T, 'a'), b: env(T + 1, 'b') };
function seed(): void {
  localStorage.setItem('ck.prefs', '{"v":1}');
  localStorage.setItem('ck.save_damaged_a', 'old damage');
  localStorage.setItem('ck.save_a', raw.a);
  localStorage.setItem('ck.save_b', raw.b);
}
const slots = (): (string | null)[] => [localStorage.getItem('ck.save_a'), localStorage.getItem('ck.save_b')];

describe('startAnew (ADR 024)', () => {
  it('copies both slots aside (a different older copy turns `_prev`), reads them back, then removes only the slots', async () => {
    seed();
    localStorage.setItem('ck.save_refused_a', 'an older copy');
    expect(await startAnew(raw, false, local)).toBe('done');
    expect([localStorage.getItem('ck.save_refused_a'), localStorage.getItem('ck.save_refused_b')]).toEqual([
      raw.a,
      raw.b,
    ]);
    expect(localStorage.getItem('ck.save_refused_a_prev')).toBe('an older copy');
    expect(slots()).toEqual([null, null]);
    expect(localStorage.getItem('ck.prefs')).toBe('{"v":1}');
    expect(localStorage.getItem('ck.save_damaged_a')).toBe('old damage');
  });

  it('an empty slot leaves its own kept copy alone', async () => {
    localStorage.setItem('ck.save_refused_a', 'an older copy');
    localStorage.setItem('ck.save_b', raw.b);
    expect(await startAnew({ a: null, b: raw.b }, false, local)).toBe('done');
    expect(localStorage.getItem('ck.save_refused_a')).toBe('an older copy');
    expect(localStorage.getItem('ck.save_refused_b')).toBe(raw.b);
  });

  it('a copy the storage refuses (quota) → copyFailed, the slots untouched', async () => {
    seed();
    const quota: KV = {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k) => {
        throw new DOMException(`quota for ${k}`, 'QuotaExceededError');
      },
      removeItem: (k) => {
        localStorage.removeItem(k);
      },
    };
    expect(await startAnew(raw, false, () => quota)).toBe('copyFailed');
    expect(slots()).toEqual([raw.a, raw.b]);
  });

  it('a copy that does not read back equal → copyFailed, the slots untouched', async () => {
    seed();
    const lossy: KV = {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k, v) => {
        localStorage.setItem(k, k.startsWith('ck.save_refused_b') ? v.slice(1) : v);
      },
      removeItem: (k) => {
        localStorage.removeItem(k);
      },
    };
    expect(await startAnew(raw, false, () => lossy)).toBe('copyFailed');
    expect(slots()).toEqual([raw.a, raw.b]);
  });

  it('a slot written since the boot (another tab, another webview) → copyFailed, nothing removed', async () => {
    seed();
    localStorage.setItem('ck.save_b', env(T + 2, 'written meanwhile'));
    expect(await startAnew(raw, false, local)).toBe('copyFailed');
    expect(slots()).toEqual([raw.a, env(T + 2, 'written meanwhile')]);
    localStorage.setItem('ck.save_b', raw.b);
    expect(await startAnew(raw, true, local)).toBe('done');
    localStorage.setItem('ck.save_a', raw.a);
    expect(await startAnew({ a: null, b: null }, true, local)).toBe('copyFailed');
    expect(slots()).toEqual([raw.a, null]);
  });

  it('force («Почати без копії»): the slots go without a copy', async () => {
    seed();
    expect(await startAnew(raw, true, local)).toBe('done');
    expect([...slots(), localStorage.getItem('ck.save_refused_b')]).toEqual([null, null, null]);
  });

  it('a storage that cannot remove the slots → storage', async () => {
    seed();
    const stuck: KV = {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k, v) => {
        localStorage.setItem(k, v);
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(await startAnew(raw, false, () => stuck)).toBe('storage');
  });
});

describe('refusedCopies (ADR 024: Settings «Відкладене збереження»)', () => {
  it('none kept → []; else every kept copy (current and `_prev`, both slots) once, the latest played first', async () => {
    expect(await refusedCopies(local)).toEqual([]);
    localStorage.setItem('ck.save_refused_a', env(T, 'a'));
    localStorage.setItem('ck.save_refused_a_prev', env(T - DAY, 'a prev'));
    localStorage.setItem('ck.save_refused_b', env(T + DAY, 'b'));
    localStorage.setItem('ck.save_refused_b_prev', env(T, 'a'));
    expect(await refusedCopies(local)).toEqual([env(T + DAY, 'b'), env(T, 'a'), env(T - DAY, 'a prev')]);
  });

  it('a copy with no readable time goes last; a blocked storage → [], never a throw', async () => {
    localStorage.setItem('ck.save_refused_a', 'not a save');
    localStorage.setItem('ck.save_refused_b', env(T, 'b'));
    expect(await refusedCopies(local)).toEqual([env(T, 'b'), 'not a save']);
    expect(
      await refusedCopies(() => {
        throw new Error('SecurityError');
      }),
    ).toEqual([]);
  });
});

describe('refusedFileName', () => {
  it('dated by the save’s own last play (UTC), undated when the text has none', () => {
    expect(refusedFileName(env(T, 'a'))).toBe('cossack-kin-save-refused-2026-06-01.txt');
    expect(refusedFileName(env(-5, 'a'))).toBe('cossack-kin-save-refused.txt');
    expect(refusedFileName('garbage')).toBe('cossack-kin-save-refused.txt');
    expect(refusedFileName(env(9e15, 'a'))).toBe('cossack-kin-save-refused.txt');
  });
});
