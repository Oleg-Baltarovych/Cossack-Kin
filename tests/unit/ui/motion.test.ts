// @vitest-environment jsdom
// «Менше руху» (SPEC §6.8, plan UI-03, Q9): «Система» follows prefers-reduced-motion, an explicit choice beats it, the
// dev/test `?still` stills everything; the result lives on `html[data-motion]` only and follows changes live.
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, memoryPrefs, type Prefs } from '../../../src/platform/prefs.ts';
import { lessMotion, onMotionChange, resolveMotion, trackMotion } from '../../../src/ui/motion.ts';
import { createPrefsStore } from '../../../src/ui/prefs.ts';

describe('resolveMotion', () => {
  const cases: [Prefs['motion'], boolean, boolean, boolean][] = [
    // choice, system reduced, ?still → less motion
    ['system', false, false, false],
    ['system', true, false, true],
    ['less', false, false, true],
    ['less', true, false, true],
    ['full', false, false, false],
    ['full', true, false, false],
    ['system', false, true, true],
    ['system', true, true, true],
    ['less', false, true, true],
    ['full', false, true, true],
    ['full', true, true, true],
  ];
  it.each(cases)('%s, system reduced %s, ?still %s → %s', (choice, system, still, expected) => {
    expect(resolveMotion(choice, system, still)).toBe(expected);
  });
});

/** A `matchMedia` whose reduced-motion answer the test flips. */
function fakeMedia(initial: boolean) {
  const listeners = new Set<() => void>();
  const list = {
    matches: initial,
    addEventListener: (_: 'change', l: () => void) => listeners.add(l),
    removeEventListener: (_: 'change', l: () => void) => listeners.delete(l),
  };
  return {
    win: { matchMedia: () => list as unknown as MediaQueryList }, // a stub: only matches + change listeners are read
    flip(on: boolean) {
      list.matches = on;
      for (const l of [...listeners]) l();
    },
    listeners,
  };
}

describe('trackMotion', () => {
  it('writes html[data-motion] from prefs ⊕ system and follows both live; listeners hear each flip once', () => {
    const root = document.documentElement;
    const media = fakeMedia(false);
    const prefs = createPrefsStore(memoryPrefs(DEFAULT_PREFS));
    const heard: boolean[] = [];
    const unlisten = onMotionChange(() => heard.push(lessMotion()));
    const stop = trackMotion(root, media.win, prefs, false);
    try {
      expect(root.dataset['motion']).toBeUndefined();
      expect(lessMotion()).toBe(false);
      media.flip(true);
      expect(root.dataset['motion']).toBe('reduced');
      prefs.set({ motion: 'full' });
      expect(root.dataset['motion']).toBeUndefined();
      media.flip(false);
      prefs.set({ motion: 'less' });
      expect(lessMotion()).toBe(true);
      prefs.set({ vibration: false });
      expect(heard).toEqual([true, false, true]);
    } finally {
      stop();
      unlisten();
    }
    expect(media.listeners.size).toBe(0);
    expect(root.dataset['motion']).toBeUndefined();
  });

  it('under ?still the attribute stays reduced whatever the prefs say', () => {
    const root = document.documentElement;
    const media = fakeMedia(false);
    const prefs = createPrefsStore(memoryPrefs({ ...DEFAULT_PREFS, motion: 'full' }));
    const stop = trackMotion(root, media.win, prefs, true);
    try {
      expect(root.dataset['motion']).toBe('reduced');
      prefs.set({ motion: 'system' });
      expect(lessMotion()).toBe(true);
    } finally {
      stop();
    }
  });

  it('lessMotion reads only the attribute (the system query is folded in by trackMotion)', () => {
    const root = document.documentElement;
    delete root.dataset['motion'];
    expect(lessMotion()).toBe(false);
    root.dataset['motion'] = 'reduced';
    expect(lessMotion()).toBe(true);
    delete root.dataset['motion'];
  });
});
