// Keeps a pixel-art box (a CSS sprite scaled by whole `--px`) on whole device px (plan M2-14 icons; M3-11 raid map):
// layout puts boxes on 1/64 css px, and at a fractional dpr a sprite starting between device px blurs or seams.
import { useLayoutEffect, useRef, type DependencyList, type RefObject } from 'react';
import { deviceSnap, layerSnap } from '../pixelSnap.ts';
import { observeLayout } from './observeLayout.ts';

/**
 * Moves the box onto whole device px (`translate`: layout is untouched) on mount, window resize, font load and a resize
 * of any ancestor. Ancestors, not only the parent: the bottom sheet's height tween moves its content without resizing the
 * icon's parent, and a snap measured on a mid-tween frame stayed there (412@3.5 landed on a different translate run to
 * run). The shared watcher (observeLayout.ts) measures every box after layout in one pass, so the last snap measures the
 * settled box. `deps`: what decides whether the ref'd element is in the page (it may appear only once an atlas arrived)
 * or where it stands — the watch is set up again when one changes. `snap`: `layerSnap` for a ref on the scaled sprite
 * itself (top-left origin), the default for a plain box.
 */
export function useDeviceSnap<T extends HTMLElement = HTMLSpanElement>(
  deps: DependencyList,
  snap: typeof layerSnap = deviceSnap,
): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    return observeLayout(el, {
      reset: () => {
        el.style.translate = '';
      },
      read: ({ dpr, unit }) => {
        const r = el.getBoundingClientRect();
        return { dx: snap(r.left, dpr, unit), dy: snap(r.top, dpr, unit) };
      },
      write: ({ dx, dy }) => {
        // Float noise is no correction: a needless transform would make a layer of every icon.
        if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) el.style.translate = `${String(dx)}px ${String(dy)}px`;
      },
    });
    // The caller's deps say when the element can appear or move; the ref itself is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a wrapper hook: the list is its argument
  }, deps);
  return ref;
}
