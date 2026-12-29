// A sheet tab in its own chunk (M4-13: «Культура»; the start scripts have a budget, ui.md). While the chunk loads, one
// line «Завантаження…»; if it fails (offline web build, a deploy replaced the chunk), «Не вдалося завантажити» and a
// retry that asks for the chunk again — `React.lazy` keeps a rejected import, so the retry makes a new lazy component.
// The rest of the sheet runs on either way. A chunk the first frame does not show but a tap may soon need (the «Походи»
// block, the raid chest: M5-02) is `preload`ed once the world is ready; a slot mounted once it is here renders it at
// once — no loading line, no extra frame.
import {
  Component,
  lazy,
  Suspense,
  useState,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import { useBackClose } from '../backStack.ts';
import { useText } from '../hooks/useText.ts';
import styles from './LazySlot.module.css';

export interface Retryable<P extends object> {
  /** The lazy component of the latest attempt. */
  readonly current: () => LazyExoticComponent<ComponentType<P>>;
  /** Drops a failed attempt: the next render imports again. */
  readonly retry: () => void;
  /** The component once an import has resolved (a preload or a slot's own); null before. */
  readonly loaded: () => ComponentType<P> | null;
  /** Calls `listener` once the component is here; returns the unsubscribe. */
  readonly onLoad: (listener: () => void) => () => void;
  /** Imports the chunk ahead of its first slot; a failure is left to the slot (its notice and retry). */
  readonly preload: () => Promise<void>;
}

export function retryable<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): Retryable<P> {
  let done: ComponentType<P> | null = null;
  const waiting = new Set<() => void>();
  const remember = (): Promise<{ default: ComponentType<P> }> =>
    load().then((m) => {
      done = m.default;
      for (const l of waiting) l();
      return m;
    });
  let current = lazy(remember);
  return {
    current: () => current,
    retry: () => {
      current = lazy(remember);
    },
    loaded: () => done,
    onLoad: (l) => {
      waiting.add(l);
      return () => waiting.delete(l);
    },
    preload: () =>
      done !== null
        ? Promise.resolve()
        : remember().then(
            () => undefined,
            () => undefined,
          ),
  };
}

interface BoundaryProps {
  readonly failed: ReactNode;
  readonly children: ReactNode;
}

/** Catches the failed import (and only shows `failed`; the attempt is reset by remounting with a new key). */
class Boundary extends Component<BoundaryProps, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.failed : this.props.children;
  }
}

/**
 * A way out while a window's chunk loads or after it failed (the raid map, M4-14 review): the rest of the UI is inert
 * under it, so «Закрити» and Esc close it. Mounted only in those states — the loaded window has its own.
 */
function Exit({ onClose }: { readonly onClose: () => void }) {
  const { t } = useText();
  useBackClose(onClose);
  return (
    <button type="button" className={styles.close} onClick={onClose}>
      {t('ui.sources.close')}
    </button>
  );
}

export function LazySlot<P extends object>({
  of,
  props,
  onClose,
}: {
  readonly of: Retryable<P>;
  readonly props: P;
  /** A window's chunk: its loading line and its failure get a «Закрити» (and Esc). */
  readonly onClose?: () => void;
}) {
  const { t } = useText();
  const [attempt, setAttempt] = useState(0);
  // Chosen once per mount: a slot that began lazy stays lazy (a type swap on a re-render would remount the tab).
  const [ready] = useState(of.loaded);
  const Tab = ready ?? of.current();
  const exit = onClose && <Exit onClose={onClose} />;
  return (
    <Boundary
      key={attempt}
      failed={
        <div className={styles.failed} role="alert">
          <p className={styles.text}>{t('ui.lazy.failed')}</p>
          <button
            type="button"
            className={styles.retry}
            onClick={() => {
              of.retry();
              setAttempt((a) => a + 1);
            }}
          >
            {t('world.failed.retry')}
          </button>
          {exit}
        </div>
      }
    >
      <Suspense
        fallback={
          exit ? (
            <div className={styles.failed}>
              <p className={styles.text}>{t('ui.loading')}</p>
              {exit}
            </div>
          ) : (
            <p className={styles.loading}>{t('ui.loading')}</p>
          )
        }
      >
        <Tab {...props} />
      </Suspense>
    </Boundary>
  );
}
