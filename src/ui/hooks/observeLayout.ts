// One layout watcher for every DOM pixel-art box that must land on whole device px (icons: useDeviceSnap; nine-slices:
// FrameArt — UI-06 review). A module-level registry owns one ResizeObserver over the boxes' ancestors (ref-counted:
// the sheet's height tween moves a box without resizing its parent), one window `resize` listener and the font events
// (the pixel font arriving moves line boxes). Every notification runs the jobs in phases over all boxes: undo the
// jobs' own writes, read every rect (dpr and `--px-n` read once), then write — one forced layout, no per-box thrash.

import { layoutUnit } from '../pixelSnap.ts';

/** What a read phase gets, read once per pass. */
export interface LayoutContext {
  readonly dpr: number;
  /** `--px-n` on the root (one logical px in css px); NaN when the page has not set it. */
  readonly pxN: number;
  /** The px layout works in, in css px (`layoutUnit`): 1/dpr on a phone, 1 where the dpr is emulated. */
  readonly unit: number;
}

export interface LayoutJob<R> {
  /** Undo this job's own layout-visible writes (a `translate`) before anything is read. */
  readonly reset?: () => void;
  readonly read: (ctx: LayoutContext) => R;
  readonly write: (result: R) => void;
}

interface Entry {
  readonly job: LayoutJob<unknown>;
  readonly targets: readonly Element[];
}

const entries = new Set<Entry>();
const watched = new Map<Element, number>();
let observer: ResizeObserver | null = null;
let fonts: FontFaceSet | null = null;

/** `layoutUnit` of the dpr it was probed at: a dpr changes only with the screen. */
let probed: { readonly dpr: number; readonly unit: number } | null = null;

function context(): LayoutContext {
  const dpr = window.devicePixelRatio || 1;
  if (probed?.dpr !== dpr) probed = { dpr, unit: layoutUnit(dpr) };
  const pxN = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px-n'));
  return { dpr, pxN, unit: probed.unit };
}

function run(list: readonly Entry[]): void {
  if (list.length === 0) return;
  for (const e of list) e.job.reset?.();
  const ctx = context();
  const results = list.map((e) => e.job.read(ctx));
  list.forEach((e, i) => {
    e.job.write(results[i]);
  });
}

const runAll = (): void => {
  run([...entries]);
};

function start(): void {
  observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(runAll);
  window.addEventListener('resize', runAll);
  // A scroll moves boxes by whole css px — half a device px at 3.5 — without resizing anything: snap again once it
  // ends (`scrollend` bubbles to no one, so capture it on the document; every scroller, programmatic scrolls too).
  document.addEventListener('scrollend', runAll, { capture: true });
  fonts = typeof document.fonts === 'undefined' ? null : document.fonts;
  fonts?.addEventListener('loadingdone', runAll);
  const ready = fonts?.ready;
  void ready?.then(() => {
    if (fonts && fonts.ready === ready) runAll();
  });
}

function stop(): void {
  observer?.disconnect();
  observer = null;
  watched.clear();
  window.removeEventListener('resize', runAll);
  document.removeEventListener('scrollend', runAll, { capture: true });
  fonts?.removeEventListener('loadingdone', runAll);
  fonts = null;
}

/**
 * Runs `job` on `el` now, again after the next layout, and then (with every other box) whenever `el`, an ancestor or
 * one of the `extra` boxes the job reads (descendants whose size moves without `el`'s) resizes, the window resizes or
 * fonts load. Returns the stop function.
 */
export function observeLayout<R>(el: HTMLElement, job: LayoutJob<R>, extra: readonly Element[] = []): () => void {
  if (entries.size === 0) start();
  // The box itself too: a newly observed element gets one notification after the next layout, so every box is measured
  // again once the page around it has settled (a per-box observer did that for free; without it a box whose ancestors
  // were already watched kept its mount-time snap — 412@3.5 culture icons 1 device px off on CI, UI-06 review).
  const targets: Element[] = [el, ...extra];
  for (let a = el.parentElement; a; a = a.parentElement) targets.push(a);
  // A job's result type is its own; the registry only passes it from read to write.
  const entry: Entry = { job: job as LayoutJob<unknown>, targets };
  entries.add(entry);
  for (const a of targets) {
    const n = watched.get(a) ?? 0;
    if (n === 0) observer?.observe(a);
    watched.set(a, n + 1);
  }
  run([entry]);
  return () => {
    if (!entries.delete(entry)) return;
    for (const a of entry.targets) {
      const n = (watched.get(a) ?? 1) - 1;
      if (n <= 0) {
        watched.delete(a);
        observer?.unobserve(a);
      } else watched.set(a, n);
    }
    if (entries.size === 0) stop();
  };
}
