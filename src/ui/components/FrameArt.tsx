// One `ui-frame` nine-slice behind a box (plan UI-06; FRAME_SPECS in ui/frames.ts). The piece is drawn on a decoration
// layer at 1 css px per image px — its `border-image` slices land on whole css px, where Chromium puts them — scaled by
// `--px-n` and moved to where the host's box lands on the device grid (`layerSnap`, pixelSnap.ts). A plain `border-image` sized in
// `--px` is exact at dpr 3 but at 412@3.5 lays each 4-device-px image px out as 3 or 4 px with blended joins (UI-06
// seam spike). The layer covers its host's padding box, under the host's content; it is decorative and takes no events.
// Host contract (asserted in dev/test): positioned, `isolation: isolate`, no border. Needs `applyFrames` on an ancestor.
import { useLayoutEffect, useRef } from 'react';
import { FRAME_SPECS, frameFit, repeatFits, type FrameId } from '../frames.ts';
import { observeLayout } from '../hooks/observeLayout.ts';
import styles from './FrameArt.module.css';

interface Fit {
  /** Layer size in whole image px (= css px on the unscaled layer). */
  readonly w: number;
  readonly h: number;
  readonly transform: string;
}

function assertHost(host: HTMLElement): void {
  const s = getComputedStyle(host);
  const problems = [
    s.position === 'static' ? 'is not positioned' : '',
    s.isolation !== 'isolate' ? 'lacks isolation: isolate' : '',
    [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].some((b) => Number.parseFloat(b) > 0)
      ? 'has a border'
      : '',
  ].filter(Boolean);
  if (problems.length > 0) throw new Error(`FrameArt host ${problems.join(', ')}`);
}

export function FrameArt({ id }: { readonly id: FrameId }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    if (__CK_DEBUG__) assertHost(host);
    return observeLayout<Fit | null>(el, {
      read: ({ dpr, pxN, unit }) => {
        if (!Number.isFinite(pxN) || pxN <= 0) {
          if (__CK_DEBUG__) throw new Error('FrameArt: --px-n is not set (ui/theme.ts trackScale)');
          return null;
        }
        // The host's padding box from its unrounded rect (no border by contract; clientWidth would round to css px).
        const r = host.getBoundingClientRect();
        // The layer spans whole image px: a box laid out in whole `--px` only drops 1/64-css-px noise; a fractional one
        // (full width at 412@3.5) overhangs both ends evenly so a repeated tile stays on whole image px (`frameFit`).
        const spec = FRAME_SPECS[id];
        const fx = frameFit(spec.repeat[0], spec.w, r.width / pxN);
        const fy = frameFit(spec.repeat[1], spec.h, r.height / pxN);
        const w = fx.length;
        const h = fy.length;
        // An odd device-px scale (dpr 3) ties a half-px tile phase: the box must keep the parity rule (frames.ts).
        if (__CK_DEBUG__ && Math.round(pxN * dpr) % 2 === 1 && !repeatFits(id, w, h))
          console.warn('FrameArt %s: a %d×%d box breaks repeatFits (even length on a repeated axis)', id, w, h);
        // Where the layer is painted (its layout box is the host's, Chromium starts it on a whole layout px — `layerSnap`).
        const at = (host0: number, shift: number): number => {
          const pos = host0 - shift * pxN;
          return Math.round(pos * dpr) / dpr - Math.round(host0 / unit) * unit;
        };
        const dx = at(r.left, fx.shift);
        const dy = at(r.top, fy.shift);
        return { w, h, transform: `translate(${String(dx)}px, ${String(dy)}px) scale(${String(pxN)})` };
      },
      write: (fit) => {
        if (!fit) return;
        el.style.width = `${String(fit.w)}px`;
        el.style.height = `${String(fit.h)}px`;
        el.style.transform = fit.transform;
      },
    });
  }, [id]);
  return <span ref={ref} className={`${styles.art ?? ''} ${styles[id] ?? ''}`} data-frame={id} aria-hidden="true" />;
}
