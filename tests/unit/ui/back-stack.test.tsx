// @vitest-environment jsdom
// One stack for Esc and «Назад» (plan M4.5 UI-04, SPEC §6.7 Q14): windows register their closer where their Esc was;
// Esc and the system back close only the topmost; with nothing open neither is taken from the page (the sheet's own
// Esc and the browser's Back behave as before).
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackButton } from '../../../src/platform/back.ts';
import {
  appBackStack,
  closeOnEscape,
  connectBackButton,
  createBackStack,
  useBackClose,
} from '../../../src/ui/backStack.ts';

function opened(log: string[], name: string): () => void {
  return () => {
    log.push(name);
  };
}

function escape(target: EventTarget, init: KeyboardEventInit = {}): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

/** A back button the test presses; it records the guard the stack asked for. */
function fakeButton(): BackButton & { press: () => void; guards: boolean[] } {
  const listeners = new Set<() => void>();
  const guards: boolean[] = [];
  return {
    guards,
    onBack: (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    guard: (on) => {
      guards.push(on);
    },
    press: () => {
      for (const cb of [...listeners]) cb();
    },
  };
}

describe('createBackStack', () => {
  it('closes the topmost window only, last opened first', () => {
    const stack = createBackStack();
    const log: string[] = [];
    stack.push(opened(log, 'map'));
    stack.push(opened(log, 'sources'));
    expect(stack.back()).toBe(true);
    expect(log).toEqual(['sources']);
    expect(stack.back()).toBe(true);
    expect(log).toEqual(['sources', 'map']);
    expect(stack.back()).toBe(false);
    expect(stack.size()).toBe(0);
  });

  it('runs each closer at most once: removing it after a back is a no-op that spares the others', () => {
    const stack = createBackStack();
    const log: string[] = [];
    stack.push(opened(log, 'map'));
    const removeTop = stack.push(opened(log, 'chest'));
    stack.back();
    removeTop(); // the window unmounts after its close
    expect(stack.size()).toBe(1);
    stack.back();
    expect(log).toEqual(['chest', 'map']);
  });

  it('a window closed by its own button leaves the stack; the rest keep their order', () => {
    const stack = createBackStack();
    const log: string[] = [];
    stack.push(opened(log, 'a'));
    const removeB = stack.push(opened(log, 'b'));
    stack.push(opened(log, 'c'));
    removeB();
    stack.back();
    stack.back();
    expect(log).toEqual(['c', 'a']);
  });

  it('tells its listeners the size after each change, never on a no-op', () => {
    const stack = createBackStack();
    const sizes: number[] = [];
    const off = stack.subscribe(() => sizes.push(stack.size()));
    const remove = stack.push(() => undefined);
    stack.push(() => undefined);
    stack.back();
    remove();
    remove();
    expect(stack.back()).toBe(false);
    off();
    stack.push(() => undefined);
    expect(sizes).toEqual([1, 2, 1, 0]);
  });
});

describe('createBackStack listeners', () => {
  it('a listener that throws skips none of the others; its error is rethrown apart, in a microtask', () => {
    const stack = createBackStack();
    const heard: string[] = [];
    const later: (() => void)[] = [];
    const micro = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((fn) => {
      later.push(fn);
    });
    stack.subscribe(() => {
      throw new Error('boom');
    });
    stack.subscribe(() => heard.push('second'));
    stack.push(() => undefined);
    micro.mockRestore();
    expect(heard).toEqual(['second']);
    expect(later).toHaveLength(1);
    expect(() => later[0]?.()).toThrow('boom');
  });
});

describe('closeOnEscape', () => {
  it('Esc closes only the top and is taken from the page', () => {
    const stack = createBackStack();
    const target = new EventTarget();
    const log: string[] = [];
    stack.push(opened(log, 'map'));
    stack.push(opened(log, 'sources'));
    const stop = closeOnEscape(stack, target);
    const e = escape(target);
    expect(log).toEqual(['sources']);
    expect(e.defaultPrevented).toBe(true);
    stop();
    escape(target);
    expect(log).toEqual(['sources']);
  });

  it('with nothing open, Esc stays with the page (the sheet collapses on it)', () => {
    const stack = createBackStack();
    const target = new EventTarget();
    closeOnEscape(stack, target);
    expect(escape(target).defaultPrevented).toBe(false);
  });

  it('a held Esc (key auto-repeat) closes nothing more: swallowed while a window is open, left alone after', () => {
    const stack = createBackStack();
    const target = new EventTarget();
    const log: string[] = [];
    stack.push(opened(log, 'map'));
    stack.push(opened(log, 'return'));
    closeOnEscape(stack, target);
    escape(target);
    expect(escape(target, { repeat: true }).defaultPrevented).toBe(true);
    expect(escape(target, { repeat: true }).defaultPrevented).toBe(true);
    expect(log).toEqual(['return']);
    stack.back();
    expect(escape(target, { repeat: true }).defaultPrevented).toBe(false); // the sheet ignores a held Esc itself
    expect(log).toEqual(['return', 'map']);
  });

  it('ignores other keys and an Esc already handled', () => {
    const stack = createBackStack();
    const target = new EventTarget();
    const log: string[] = [];
    stack.push(opened(log, 'map'));
    closeOnEscape(stack, target);
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    handled.preventDefault();
    target.dispatchEvent(handled);
    expect(log).toEqual([]);
  });
});

describe('connectBackButton', () => {
  it('guards the back press only while something is open', () => {
    const stack = createBackStack();
    const button = fakeButton();
    const stop = connectBackButton(stack, button);
    const guarded = (): boolean | undefined => button.guards.at(-1);
    expect(guarded()).toBe(false);
    const remove = stack.push(() => undefined);
    expect(guarded()).toBe(true);
    stack.push(() => undefined);
    stack.back();
    expect(guarded()).toBe(true);
    remove();
    expect(guarded()).toBe(false);
    stack.push(() => undefined);
    stop();
    expect(guarded()).toBe(false);
  });

  it('the back press closes the topmost window', () => {
    const stack = createBackStack();
    const button = fakeButton();
    const log: string[] = [];
    connectBackButton(stack, button);
    stack.push(opened(log, 'map'));
    stack.push(opened(log, 'chest'));
    button.press();
    expect(log).toEqual(['chest']);
  });

  it('after stop, the back press closes nothing', () => {
    const stack = createBackStack();
    const button = fakeButton();
    const log: string[] = [];
    const stop = connectBackButton(stack, button);
    stack.push(opened(log, 'map'));
    stop();
    button.press();
    expect(log).toEqual([]);
    expect(stack.size()).toBe(1);
  });
});

function Win({
  name,
  log,
  open = true,
  held = false,
}: {
  name: string;
  log: string[];
  open?: boolean;
  held?: boolean;
}) {
  useBackClose(() => log.push(name), open, held);
  return null;
}

describe('useBackClose and appBackStack', () => {
  afterEach(cleanup);
  const esc = (): boolean => !window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

  it('appBackStack is one stack with one Esc listener, however often it is asked for', () => {
    const stack = appBackStack();
    expect(appBackStack()).toBe(stack);
    const log: string[] = [];
    const a = stack.push(opened(log, 'a'));
    const b = stack.push(opened(log, 'b'));
    expect(esc()).toBe(true);
    expect(log).toEqual(['b']); // a second listener would also have closed «a»
    a();
    b();
    expect(stack.size()).toBe(0);
  });

  it('registers while open, in mount order; the latest closer runs; unmount leaves the stack', () => {
    const log: string[] = [];
    const view = render(
      <>
        <Win name="map" log={log} />
        <Win name="chest-old" log={log} />
      </>,
    );
    view.rerender(
      <>
        <Win name="map" log={log} />
        <Win name="chest-new" log={log} />
      </>,
    );
    expect(appBackStack().size()).toBe(2);
    act(() => {
      esc();
    });
    expect(log).toEqual(['chest-new']);
    view.unmount();
    expect(appBackStack().size()).toBe(0);
    expect(esc()).toBe(false);
  });

  it('open toggling: off leaves the stack, on comes back on top', () => {
    const log: string[] = [];
    const view = render(
      <>
        <Win name="return" log={log} open={false} />
        <Win name="map" log={log} />
      </>,
    );
    expect(appBackStack().size()).toBe(1);
    view.rerender(
      <>
        <Win name="return" log={log} open />
        <Win name="map" log={log} />
      </>,
    );
    expect(appBackStack().size()).toBe(2);
    act(() => {
      esc();
    });
    expect(log).toEqual(['return']);
    view.unmount();
    expect(appBackStack().size()).toBe(0);
  });

  it('a held window (its action running, UI-12) swallows Esc and Back and stays on top; released, it closes', () => {
    const log: string[] = [];
    const view = render(
      <>
        <Win name="page" log={log} />
        <Win name="confirm" log={log} held />
      </>,
    );
    expect(esc()).toBe(true);
    expect(esc()).toBe(true);
    expect(log).toEqual([]);
    expect(appBackStack().size()).toBe(2);
    view.rerender(
      <>
        <Win name="page" log={log} />
        <Win name="confirm" log={log} />
      </>,
    );
    expect(esc()).toBe(true);
    expect(log).toEqual(['confirm']);
    view.unmount();
    expect(appBackStack().size()).toBe(0);
  });
});
