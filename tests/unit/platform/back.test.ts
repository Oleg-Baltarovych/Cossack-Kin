// The web «Назад» (plan M4.5 UI-04, SPEC §6.7/§9.4 Q14): one guard history entry (same URL) exists only while the game
// has something open; the browser's Back pops it and closes the top; with nothing open the browser behaves as usual.
// A reload with a window open steps off the old guard, so no dead entry is left. History here is a fake with the browser's order: `back()`
// moves later and fires `popstate` (the scheduler runs the queued steps in order).
import { describe, expect, it } from 'vitest';
import { webBack, type BackWindow } from '../../../src/platform/back.ts';

interface Entry {
  readonly state: unknown;
}

/** A page's history: entries, the current index, `popstate` on traversal (queued like the browser's task). */
function fakeWindow(initial: readonly Entry[] = [{ state: null }]) {
  const entries: Entry[] = [...initial];
  let index = entries.length - 1;
  const queue: (() => void)[] = [];
  const pops = new Set<() => void>();
  const go = (delta: number): void => {
    queue.push(() => {
      const to = index + delta;
      if (to < 0 || to >= entries.length) return;
      index = to;
      for (const l of [...pops]) l();
    });
  };
  const win: BackWindow = {
    history: {
      get state() {
        return entries[index]?.state ?? null;
      },
      pushState(data: unknown) {
        entries.splice(index + 1, entries.length, { state: data });
        index = entries.length - 1;
      },
      back() {
        go(-1);
      },
    },
    addEventListener: (_type: 'popstate', l: () => void) => {
      pops.add(l);
    },
    removeEventListener: (_type: 'popstate', l: () => void) => {
      pops.delete(l);
    },
  };
  /** Runs the queued work (microtasks and traversals) until nothing is left. */
  const settle = (): void => {
    for (let job = queue.shift(); job; job = queue.shift()) job();
  };
  return {
    win,
    settle,
    schedule: (fn: () => void) => queue.push(fn),
    /** The browser's own Back (the button, a gesture, `page.goBack()`). */
    userBack: () => {
      go(-1);
      settle();
    },
    length: () => entries.length,
    index: () => index,
  };
}

describe('webBack', () => {
  it('pushes one guard entry while something is open and drops it when all closed', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule);
    back.guard(true);
    back.guard(true);
    page.settle();
    expect(page.length()).toBe(2);
    expect(page.index()).toBe(1);
    back.guard(false);
    page.settle();
    expect(page.index()).toBe(0);
  });

  it('the browser Back pops the guard and calls back; the page stays', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule);
    let pressed = 0;
    back.onBack(() => {
      pressed += 1;
      back.guard(false); // the last window closed
    });
    back.guard(true);
    page.settle();
    page.userBack();
    expect(pressed).toBe(1);
    expect(page.index()).toBe(0); // no second step back: the page was not left
  });

  it('with two windows open, Back closes one and guards again for the other', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule);
    let open = 2;
    back.onBack(() => {
      open -= 1;
      back.guard(open > 0);
    });
    back.guard(true);
    page.settle();
    page.userBack();
    expect(open).toBe(1);
    expect(page.index()).toBe(1); // a new guard for the window left open
    page.userBack();
    expect(open).toBe(0);
    expect(page.index()).toBe(0);
  });

  it('with nothing open, Back is the browser’s: no guard, no call', () => {
    const page = fakeWindow([{ state: null }, { state: null }]);
    const back = webBack(page.win, page.schedule);
    let pressed = 0;
    back.onBack(() => (pressed += 1));
    page.userBack();
    expect(pressed).toBe(0);
    expect(page.index()).toBe(0);
  });

  it('a window closing as another opens (a chest, then its beat) keeps the one guard', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule);
    back.guard(true);
    page.settle();
    back.guard(false);
    back.guard(true);
    page.settle();
    expect(page.length()).toBe(2);
    expect(page.index()).toBe(1);
  });

  it('a window opening while the old guard is being dropped gets a fresh guard after it', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule);
    back.guard(true);
    page.settle();
    back.guard(false);
    page.schedule(() => {
      back.guard(true); // between the history.back() and its popstate
    });
    page.settle();
    expect(page.index()).toBe(1);
    let pressed = 0;
    back.onBack(() => (pressed += 1));
    page.userBack();
    expect(pressed).toBe(1);
  });

  it('a reload on a guard entry steps off it: no dead entry for the player’s Back, the next window guards anew', () => {
    const page = fakeWindow();
    const first = webBack(page.win, page.schedule);
    first.guard(true);
    page.settle();
    // Reload: a new document on the old guard entry, nothing open.
    const reloaded = fakeWindow([{ state: null }, { state: page.win.history.state }]);
    const back = webBack(reloaded.win, reloaded.schedule);
    let pressed = 0;
    back.onBack(() => {
      pressed += 1;
      back.guard(false); // the window closed
    });
    back.guard(false);
    reloaded.settle();
    expect(reloaded.index()).toBe(0);
    expect(pressed).toBe(0); // stepping off is not a back press
    // A window opens after the reload: one fresh guard replaces the old entry; Back closes it.
    back.guard(true);
    reloaded.settle();
    expect(reloaded.length()).toBe(2);
    reloaded.userBack();
    expect(pressed).toBe(1);
    expect(reloaded.index()).toBe(0);
  });

  it('a window opening while the reload steps off the old guard still gets its own', () => {
    const page = fakeWindow();
    webBack(page.win, page.schedule).guard(true);
    page.settle();
    const reloaded = fakeWindow([{ state: null }, { state: page.win.history.state }]);
    const back = webBack(reloaded.win, reloaded.schedule);
    back.guard(true); // the return window at boot
    reloaded.settle();
    expect(reloaded.index()).toBe(1);
    expect(reloaded.length()).toBe(2);
    let pressed = 0;
    back.onBack(() => (pressed += 1));
    reloaded.userBack();
    expect(pressed).toBe(1);
  });

  it('stop removes the listener', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule);
    let pressed = 0;
    const off = back.onBack(() => (pressed += 1));
    back.guard(true);
    page.settle();
    off();
    page.userBack();
    expect(pressed).toBe(0);
  });
});
