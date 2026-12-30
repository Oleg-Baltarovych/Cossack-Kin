// The UI's prefs store (ADR 016, plan UI-03): one reader over the platform record; a change notifies and saves once;
// debug presets play prefs in memory and never write the player's record.
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, memoryPrefs, PREFS_KEY, webPrefs, type PrefsService } from '../../../src/platform/prefs.ts';
import { createPrefsStore, prefsServiceFor } from '../../../src/ui/prefs.ts';

function countingService(): PrefsService & { saves: number } {
  const inner = memoryPrefs();
  const svc = {
    saves: 0,
    load: () => inner.load(),
    save: (p: Parameters<PrefsService['save']>[0]) => {
      svc.saves += 1;
      inner.save(p);
    },
  };
  return svc;
}

describe('createPrefsStore', () => {
  it('starts from the service and applies a patch: listeners told, the record saved', () => {
    const svc = countingService();
    const store = createPrefsStore(svc);
    expect(store.get()).toEqual(DEFAULT_PREFS);
    let calls = 0;
    const stop = store.subscribe(() => (calls += 1));
    store.set({ text: 'large' });
    expect(store.get()).toEqual({ ...DEFAULT_PREFS, text: 'large' });
    expect(calls).toBe(1);
    expect(svc.saves).toBe(1);
    expect(svc.load().text).toBe('large');
    stop();
    store.set({ motion: 'less' });
    expect(calls).toBe(1);
  });

  it('a patch that changes nothing neither notifies nor saves', () => {
    const svc = countingService();
    const store = createPrefsStore(svc);
    const before = store.get();
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.set({ text: 'normal', motion: 'system' });
    expect(calls).toBe(0);
    expect(svc.saves).toBe(0);
    expect(store.get()).toBe(before);
  });

  it('an invalid patch (out of bounds, unknown enum) is refused and leaves the prefs as they were', () => {
    const store = createPrefsStore(countingService());
    // The store re-validates what reaches it (the debug hook takes page input): bounds, and an enum outside the type.
    store.set({ music: 11 });
    store.set({ motion: 'none' } as never);
    expect(store.get()).toEqual(DEFAULT_PREFS);
  });
});

describe('prefsServiceFor (debug params and a second tab never write)', () => {
  const storage = () => {
    const data = new Map<string, string>([[PREFS_KEY, JSON.stringify({ ...DEFAULT_PREFS, text: 'large' })]]);
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
  };

  it('a memory-only page starts from the stored prefs and leaves ck.prefs untouched', () => {
    const s = storage();
    const before = s.data.get(PREFS_KEY);
    const store = createPrefsStore(
      prefsServiceFor(
        { owner: true, memoryOnly: true },
        webPrefs(() => s),
      ),
    );
    expect(store.get().text).toBe('large');
    store.set({ text: 'normal', motion: 'less' });
    expect(store.get()).toMatchObject({ text: 'normal', motion: 'less' });
    expect(s.data.get(PREFS_KEY)).toBe(before);
  });

  it('a normal page writes through to ck.prefs', () => {
    const s = storage();
    const store = createPrefsStore(
      prefsServiceFor(
        { owner: true, memoryOnly: false },
        webPrefs(() => s),
      ),
    );
    store.set({ motion: 'full' });
    expect(JSON.parse(s.data.get(PREFS_KEY) ?? '{}')).toMatchObject({ motion: 'full', text: 'large' });
  });

  it('a second tab (OtherTab: the game runs elsewhere) reads ck.prefs and never writes it (UI-12)', () => {
    const s = storage();
    let writes = 0;
    const counted = {
      getItem: s.getItem,
      setItem: (k: string, v: string) => {
        writes += 1;
        s.setItem(k, v);
      },
    };
    const store = createPrefsStore(
      prefsServiceFor(
        { owner: false, memoryOnly: false },
        webPrefs(() => counted),
      ),
    );
    expect(store.get().text).toBe('large');
    store.set({ text: 'normal', vibration: false, music: 0 });
    expect(store.get()).toMatchObject({ text: 'normal', vibration: false, music: 0 });
    expect(writes).toBe(0);
  });
});
