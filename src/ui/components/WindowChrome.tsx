// A window's look (ADR 029): the `window` Surface and the title over a short рушник. Every centred window (return, story
// beats, the chest, sources, confirmations, the save notice) draws these; the layout is ReturnModal.module.css's.
import type { ReactNode } from 'react';
import styles from './ReturnModal.module.css';
import { Rushnyk } from './Rushnyk.tsx';
import { Surface } from './Surface.tsx';

/** The window's face: the first child of its `.dialog`. */
export function WindowArt() {
  return <Surface kind="window" />;
}

/** The window's name, the рушник under it; `id` names the dialog. */
export function WindowTitle({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  return (
    <h2 id={id} className={styles.title}>
      {children}
      <Rushnyk place="title" className={styles.titleRushnyk} />
    </h2>
  );
}
