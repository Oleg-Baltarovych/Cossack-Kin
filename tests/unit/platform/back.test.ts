// The web «Назад» (plan M4.5 UI-04, SPEC §6.7/§9.4 Q14): one guard history entry (same URL) exists only while the game
// has something open; the browser's Back pops it and closes the top; with nothing open the browser behaves as usual.
// A reload with a window open steps off the old guard, so no dead entry is left. History here is a fake with the
// browser's order: `back()` moves later and fires `popstate` (the scheduler runs the queued steps in order); it can
// also lose a step's popstate, cancel a step, or refuse `pushState` (Safari's rate limit).
import { describe, expect, it } from 'vitest';
import { DROP_WAIT_MS, webBack, type BackWindow, type Later } from '../../../src/platform/back.ts';

interface Entry {
  readonly state: unknown;
}

/** A page's history: entries, the current index, `popstate` on traversal (queued like the browser's task). */
function fakeWindow(initial: readonly Entry[] = [{ state: null }]) {
  const entries: Entry[] = [...initial];
  let index = entries.length - 1;
  const queue: (() => void)[] = [];
  const pops = new Set<() => void>();
  /** How the page's own `history.back()` goes: as in a browser, without its popstate, or not at all. */
  let ownBack: 'normal' | 'lostPop' | 'cancelled' = 'normal';
  let refusePush = 0;
  const timers: { fn: () => void; at: number; live: boolean }[] = [];
  const go = (delta: number, pop = true): void => {
    queue.push(() => {
      const to = index + delta;
      if (to < 0 || to >= entries.length) return;
      index = to;
      if (pop) for (const l of [...pops]) l();
    });
  };
  const later: Later = (fn, ms) => {
    const t = { fn, at: ms, live: true };
    timers.push(t);
    return () => {
      t.live = false;
    };
  };
  const win: BackWindow = {
    history: {
      get state() {
        return entries[index]?.state ?? null;
      },
      pushState(data: unknown) {
        if (refusePush > 0) {
          refusePush -= 1;
          throw new DOMException('pushState rate limit', 'SecurityError');
        }
        entries.splice(index + 1, entries.length, { state: data });
        index = entries.length - 1;
      },
      replaceState(data: unknown) {
        entries[index] = { state: data };
      },
      back() {
        if (ownBack === 'cancelled') return;
        go(-1, ownBack === 'normal');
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
    later,
    /** Fires the timers that are still set (each waited `DROP_WAIT_MS`). */
    elapse: () => {
      for (const t of timers.splice(0)) if (t.live && t.at === DROP_WAIT_MS) t.fn();
      settle();
    },
    setOwnBack: (mode: 'normal' | 'lostPop' | 'cancelled') => {
      ownBack = mode;
    },
    refusePushes: (n: number) => {
      refusePush = n;
    },
    userForward: () => {
      go(1);
      settle();
    },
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
    const back = webBack(page.win, page.schedule, page.later);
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
    const back = webBack(page.win, page.schedule, page.later);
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
    const back = webBack(page.win, page.schedule, page.later);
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
    const back = webBack(page.win, page.schedule, page.later);
    let pressed = 0;
    back.onBack(() => (pressed += 1));
    page.userBack();
    expect(pressed).toBe(0);
    expect(page.index()).toBe(0);
  });

  it('a window closing as another opens (a chest, then its beat) keeps the one guard', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule, page.later);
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
    const back = webBack(page.win, page.schedule, page.later);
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

  // A reload with a window open is on the guard's entry; right after a window closed, a busy Chromium gives the page's
  // own entry the guard's old state (M6-17): the two cannot be told apart, so neither is stepped off.
  it('a reload on an entry with an old guard’s state never steps back: a step could leave the game', () => {
    const page = fakeWindow();
    webBack(page.win, page.schedule, page.later).guard(true);
    page.settle();
    // 0 is the page before the game.
    const reloaded = fakeWindow([{ state: null }, { state: page.win.history.state }]);
    const back = webBack(reloaded.win, reloaded.schedule, reloaded.later);
    let pressed = 0;
    back.onBack(() => {
      pressed += 1;
      back.guard(false); // the window closed
    });
    back.guard(false);
    reloaded.settle();
    reloaded.elapse();
    expect(reloaded.index()).toBe(1);
    // A plain entry again: the next window guards over it, and closing it either way comes back onto it.
    expect(reloaded.win.history.state).toBeNull();
    back.guard(true);
    reloaded.settle();
    back.guard(false);
    reloaded.settle();
    expect(reloaded.index()).toBe(1);
    back.guard(true);
    reloaded.settle();
    reloaded.userBack();
    expect(pressed).toBe(1);
    expect(reloaded.index()).toBe(1);
  });

  it('a window open from the start of a reload (the return window) gets its own guard', () => {
    const page = fakeWindow();
    webBack(page.win, page.schedule, page.later).guard(true);
    page.settle();
    const reloaded = fakeWindow([{ state: null }, { state: page.win.history.state }]);
    const back = webBack(reloaded.win, reloaded.schedule, reloaded.later);
    let pressed = 0;
    back.onBack(() => (pressed += 1));
    back.guard(true);
    reloaded.settle();
    expect(reloaded.index()).toBe(2);
    reloaded.userBack();
    expect(pressed).toBe(1);
  });

  it('a step back whose popstate is lost: after DROP_WAIT_MS the page stops waiting (Forward then is no step)', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule, page.later);
    back.guard(true);
    page.settle();
    page.setOwnBack('lostPop');
    back.guard(false);
    page.settle();
    expect(page.index()).toBe(0);
    page.setOwnBack('normal');
    page.elapse();
    // Waiting still, this Forward's popstate would be taken as the step and leave the player on a dead guard.
    page.userForward();
    expect(page.index()).toBe(0);
  });

  it('a lost popstate: the next guard(true) finds history off every guard and guards at once', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule, page.later);
    back.guard(true);
    page.settle();
    page.setOwnBack('lostPop');
    back.guard(false);
    page.settle();
    page.setOwnBack('normal');
    back.guard(true); // before the timeout
    page.settle();
    expect(page.index()).toBe(1);
    expect(page.length()).toBe(2);
  });

  it('a slow or cancelled step back (still on our guard after DROP_WAIT_MS): keeps waiting; a late popstate closes nothing', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule, page.later);
    let pressed = 0;
    back.onBack(() => (pressed += 1));
    back.guard(true);
    page.settle();
    page.setOwnBack('cancelled');
    back.guard(false);
    page.settle();
    back.guard(true); // a window opens while the step is pending: still on our guard, so no second guard
    page.settle();
    page.elapse();
    expect(page.length()).toBe(2);
    expect(page.index()).toBe(1);
    // The late step (or the player's Back) arrives: taken as the step, not a back press; the open window is guarded.
    page.setOwnBack('normal');
    page.userBack();
    expect(pressed).toBe(0);
    expect(page.index()).toBe(1);
    page.userBack();
    expect(pressed).toBe(1);
  });

  it('Forward onto our dropped guard with nothing open steps back off it: no dead entry, no back press', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule, page.later);
    let pressed = 0;
    back.onBack(() => {
      pressed += 1;
      back.guard(false);
    });
    back.guard(true);
    page.settle();
    back.guard(false);
    page.settle();
    page.userForward();
    expect(page.index()).toBe(0);
    expect(pressed).toBe(0);
    // Open again: one guard (the forward entry is replaced); Back closes it and the page stays.
    back.guard(true);
    page.settle();
    expect(page.length()).toBe(2);
    page.userBack();
    expect(pressed).toBe(1);
    expect(page.index()).toBe(0);
  });

  it('pushState refused (Safari rate limit): stays unarmed, the next guard() retries', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule, page.later);
    page.refusePushes(1);
    back.guard(true);
    expect(() => {
      page.settle();
    }).not.toThrow();
    expect(page.length()).toBe(1);
    back.guard(true);
    page.settle();
    expect(page.length()).toBe(2);
    let pressed = 0;
    back.onBack(() => (pressed += 1));
    page.userBack();
    expect(pressed).toBe(1);
  });

  it('an array is never a guard state', () => {
    const page = fakeWindow([{ state: null }, { state: Object.assign(['x'], { ckBack: 'old' }) }]);
    webBack(page.win, page.schedule, page.later);
    page.settle();
    expect(page.index()).toBe(1); // not stepped back over
  });

  it('stop removes the listener', () => {
    const page = fakeWindow();
    const back = webBack(page.win, page.schedule, page.later);
    let pressed = 0;
    const off = back.onBack(() => (pressed += 1));
    back.guard(true);
    page.settle();
    off();
    page.userBack();
    expect(pressed).toBe(0);
  });
});
