// @vitest-environment jsdom
// The page's prefs (UI-12, ADR 016): main.tsx hands the tab claim to `startAppPrefs`; only the tab that owns the game
// writes `ck.prefs` — a second tab (`OtherTab`) and a page without a claim (`?frames`) keep changes in memory.
import { afterEach, describe, expect, it } from 'vitest';
import { PREFS_KEY } from '../../../src/platform/prefs.ts';
import { appPrefs, startAppPrefs } from '../../../src/ui/prefs.ts';

afterEach(() => {
  localStorage.clear();
});

describe('startAppPrefs(claim)', () => {
  it('the owner tab writes ck.prefs', () => {
    const store = startAppPrefs('owner');
    expect(appPrefs()).toBe(store);
    store.set({ text: 'large' });
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}')).toMatchObject({ text: 'large' });
  });

  it('a second tab reads ck.prefs and never writes it', () => {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        v: 3,
        motion: 'less',
        text: 'normal',
        vibration: true,
        music: 7,
        sfx: 7,
        notify: 'unset',
        look: 'dark',
      }),
    );
    const before = localStorage.getItem(PREFS_KEY);
    const store = startAppPrefs('elsewhere');
    expect(store.get().motion).toBe('less');
    store.set({ text: 'large', motion: 'full' });
    expect(store.get()).toMatchObject({ text: 'large', motion: 'full' });
    expect(localStorage.getItem(PREFS_KEY)).toBe(before);
  });

  it('no claim (the ?frames page) never writes either', () => {
    startAppPrefs(null).set({ vibration: false });
    expect(localStorage.getItem(PREFS_KEY)).toBeNull();
  });
});
