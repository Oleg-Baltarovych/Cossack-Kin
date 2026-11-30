// One `ui-frame` nine-slice behind a box (plan UI-06; FRAME_SPECS in ui/frames.ts). The piece is drawn on a decoration
// layer at 1 css px per image px — its `border-image` slices land on whole css px, where Chromium puts them — scaled by
// `--px-n` and moved onto whole device px. A plain `border-image` sized in `--px` is exact at dpr 3 but at 412@3.5 lays
// each 4-device-px image px out as 3 or 4 px with blended joins (UI-06 seam spike). The layer covers its parent's
// padding box (the parent is positioned, isolated and has no border of its own); it is decorative and takes no events.
// Needs `applyFrames` (the `--frame-<id>` variables) on an ancestor.
import { useLayoutEffect, useRef } from 'react';
import { frameSnap, type FrameId } from '../frames.ts';
import styles from './FrameArt.module.css';

export function FrameArt({ id }: { readonly id: FrameId }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const fit = (): void => {
      const r = host.getBoundingClientRect();
      const scale = Number.parseFloat(getComputedStyle(el).getPropertyValue('--px-n')) || 1;
      const dpr = window.devicePixelRatio || 1;
      // The layer's own layout position: the parent's padding box (no border on the parent).
      const left = r.left + host.clientLeft;
      const top = r.top + host.clientTop;
      el.style.width = `${String(Math.round(host.clientWidth / scale))}px`;
      el.style.height = `${String(Math.round(host.clientHeight / scale))}px`;
      el.style.transform = `translate(${String(frameSnap(left, dpr))}px, ${String(frameSnap(top, dpr))}px) scale(${String(scale)})`;
    };
    fit();
    // Like useDeviceSnap: any ancestor's resize can move the box without resizing its parent.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    for (let a: HTMLElement | null = host; a && observer; a = a.parentElement) observer.observe(a);
    window.addEventListener('resize', fit);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, []);
  return (
    <span
      ref={ref}
      className={styles.art}
      data-frame={id}
      aria-hidden="true"
      style={{ borderImage: `var(--frame-${id})`, borderWidth: `var(--frame-${id}-border)` }}
    />
  );
}
