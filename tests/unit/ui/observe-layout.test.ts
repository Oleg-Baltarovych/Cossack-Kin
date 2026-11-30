// @vitest-environment jsdom
// The shared layout watcher (UI-06 review): one ResizeObserver for every pixel-art box, ancestors ref-counted, and each
// notification runs every box in phases — all resets, then all reads, then all writes (no read after a write).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { observeLayout } from '../../../src/ui/hooks/observeLayout.ts';

class FakeObserver {
  static all: FakeObserver[] = [];
  readonly targets = new Set<Element>();
  private readonly cb: () => void;
  constructor(cb: () => void) {
    this.cb = cb;
    FakeObserver.all.push(this);
  }
  observe(el: Element): void {
    this.targets.add(el);
  }
  unobserve(el: Element): void {
    this.targets.delete(el);
  }
  disconnect(): void {
    this.targets.clear();
  }
  static resize(el: Element): void {
    for (const o of FakeObserver.all) if (o.targets.has(el)) o.cb();
  }
}

function tree(): { root: HTMLElement; a: HTMLElement; b: HTMLElement } {
  const root = document.createElement('div');
  const a = document.createElement('span');
  const b = document.createElement('span');
  root.append(a, b);
  document.body.append(root);
  return { root, a, b };
}

beforeEach(() => {
  FakeObserver.all = [];
  vi.stubGlobal('ResizeObserver', FakeObserver);
  document.documentElement.style.setProperty('--px-n', '1.25');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('observeLayout', () => {
  it('shares one observer, counts ancestors and stops watching when the last box leaves', () => {
    const { root, a, b } = tree();
    const job = { read: () => 0, write: () => undefined };
    const stopA = observeLayout(a, job);
    const stopB = observeLayout(b, job);
    expect(FakeObserver.all).toHaveLength(1);
    const observer = FakeObserver.all[0];
    expect(observer?.targets.has(root)).toBe(true);
    stopA();
    expect(observer?.targets.has(root)).toBe(true);
    stopB();
    expect(observer?.targets.size).toBe(0);
  });

  it('runs every box on a resize: resets, then reads (one context), then writes', () => {
    const { root, a, b } = tree();
    const log: string[] = [];
    const job = (name: string) => ({
      reset: () => log.push(`reset ${name}`),
      read: (ctx: { pxN: number }) => {
        log.push(`read ${name} ${String(ctx.pxN)}`);
        return name;
      },
      write: (r: string) => log.push(`write ${r}`),
    });
    const stops = [observeLayout(a, job('a')), observeLayout(b, job('b'))];
    // Mounting runs only the new box.
    expect(log).toEqual(['reset a', 'read a 1.25', 'write a', 'reset b', 'read b 1.25', 'write b']);
    log.length = 0;
    FakeObserver.resize(root);
    expect(log).toEqual(['reset a', 'reset b', 'read a 1.25', 'read b 1.25', 'write a', 'write b']);
    log.length = 0;
    window.dispatchEvent(new Event('resize'));
    expect(log).toHaveLength(6);
    for (const stop of stops) stop();
    log.length = 0;
    window.dispatchEvent(new Event('resize'));
    expect(log).toEqual([]);
  });
});
