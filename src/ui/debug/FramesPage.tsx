// `?frames` (dev/test only, plan UI-06): every `ui-frame` nine-slice at four box sizes, for the seam check and the
// art review (frames.spec @screens). main.tsx renders it instead of the game behind `__CK_DEBUG__` as a lazy chunk, so
// it never reaches the start scripts or production. `body[data-ready="1"]` once the PNGs and the font are in.
import { useEffect } from 'react';
import { ATLAS_DIR } from '../atlasSource.ts';
import { FrameArt } from '../components/FrameArt.tsx';
import { applyFrames, FRAME_IDS, FRAME_SPECS, frameAtlas, type FrameId } from '../frames.ts';
import styles from './FramesPage.module.css';

/** Box sizes in image px beyond the smallest one: odd and even lengths (a `repeat` tile centres on half a px at odd). */
const WIDTHS = [23, 44, 81] as const;
const HEIGHTS = [13, 22, 33] as const;

/** The four boxes of a piece, image px: the smallest it can draw, then the fixed sizes (the рушник keeps its height). */
export function frameBoxes(id: FrameId): readonly (readonly [number, number])[] {
  const { slice, h } = FRAME_SPECS[id];
  const minW = slice[1] + slice[3] + 1;
  const minH = slice[0] + slice[2] + 1;
  const fixed = id === 'rushnyk';
  return [
    [minW, fixed ? h : minH],
    ...WIDTHS.map((w, i): readonly [number, number] => [w, fixed ? h : (HEIGHTS[i] ?? h)]),
  ];
}

function loaded(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve();
    };
    img.onerror = () => {
      reject(new Error(`${url} did not load`));
    };
    img.src = url;
  });
}

export function FramesPage() {
  useEffect(() => {
    applyFrames(document.documentElement, ATLAS_DIR);
    let live = true;
    Promise.all([...FRAME_IDS.map((id) => loaded(`${ATLAS_DIR}${frameAtlas(id)}.png`)), document.fonts.ready])
      .then(() => {
        // Two frames: the layers have measured and painted.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (live) document.body.dataset['ready'] = '1';
          });
        });
      })
      .catch((error: unknown) => {
        console.error('frames page', error);
        document.body.dataset['ready'] = 'error';
      });
    return () => {
      live = false;
    };
  }, []);
  return (
    <main className={styles.page}>
      {FRAME_IDS.map((id) => (
        <section key={id} className={styles.row} aria-label={id}>
          <h2 className={styles.label}>{id}</h2>
          <div className={styles.boxes}>
            {frameBoxes(id).map(([w, h]) => (
              <div
                key={`${String(w)}x${String(h)}`}
                className={styles.box}
                data-box={`${id}-${String(w)}x${String(h)}`}
                style={{ width: `calc(${String(w)} * var(--px))`, height: `calc(${String(h)} * var(--px))` }}
              >
                <FrameArt id={id} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
