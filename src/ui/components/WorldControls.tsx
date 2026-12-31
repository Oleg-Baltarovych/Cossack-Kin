// The world without a gesture (plan M9-08, SPEC §6.8): what a finger does on the canvas, as buttons. The closer view
// (a pinch, WCAG 2.5.1) is a plate on the sheet's left shoulder; a tap on the ground is a button for a screen reader and
// a keyboard, out of sight until the keyboard is on it.
import { useCallback, useState, useSyncExternalStore } from 'react';
import type { WorldApp } from '../../render/index.ts';
import { useAct } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { Surface } from './Surface.tsx';
import styles from './WorldControls.module.css';

export type ZoomWorld = Pick<WorldApp, 'zoom' | 'setZoom' | 'onZoom'>;

/** «Ближчий вигляд»: + and − as on a map, pressed while the closer view is on (a pinch flips it too). */
export function ZoomButton({ world }: { world: ZoomWorld }) {
  const { t } = useText();
  const subscribe = useCallback((listener: () => void) => world.onZoom(listener), [world]);
  const closer = useSyncExternalStore(subscribe, () => world.zoom()) === 1;
  return (
    <button
      type="button"
      className={styles.zoom}
      data-zoom=""
      aria-label={t('ui.world.closer')}
      aria-pressed={closer}
      onClick={(e) => {
        // The sheet's top edge: the middle of the world above it stays where it is.
        world.setZoom(closer ? 0 : 1, e.currentTarget.getBoundingClientRect().bottom);
      }}
    >
      <Surface kind="plate" />
    </button>
  );
}

/** A tap on the ground: the same action, its gain said instead of floating up. */
export function GroundTap() {
  const act = useAct();
  const { t, num } = useText();
  const [said, setSaid] = useState({ id: 0, text: '' });
  return (
    <>
      <button
        type="button"
        className={styles.ground}
        data-ground=""
        onClick={() => {
          const tapped = act({ type: 'tap' }).find((e) => e.type === 'Tapped');
          if (tapped) setSaid(({ id }) => ({ id: id + 1, text: t('ui.world.gain', { value: num(tapped.amount) }) }));
        }}
      >
        {t('ui.world.tap')}
      </button>
      <p className={styles.said} role="status">
        <span key={said.id}>{said.text}</span>
      </p>
    </>
  );
}
