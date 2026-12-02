// A window's wood (plan M4.5 UI-13, ADR 014): the oak `frame` with its «зубці» lip over a plank `panel`, and the title
// on a `plaque` with the рушник hanging from its foot (place 1 of 3). Every centred window (return, story beats, the
// chest, sources, confirmations, the save notice) draws these; the look is ReturnModal.module.css's.
import type { ReactNode } from 'react';
import { FrameArt } from './FrameArt.tsx';
import styles from './ReturnModal.module.css';
import { Rushnyk } from './Rushnyk.tsx';

/** The window's frame and planks: the first child of its `.dialog` (a FrameArt host). */
export function WindowArt() {
  return (
    <>
      <span className={styles.board} aria-hidden="true">
        <FrameArt id="panel" />
      </span>
      <FrameArt id="frame" />
    </>
  );
}

/** The window's name on its plaque, the рушник under it; `id` names the dialog. */
export function WindowTitle({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  return (
    <h2 id={id} className={styles.title}>
      <FrameArt id="plaque" />
      {children}
      <Rushnyk place="title" className={styles.titleRushnyk} />
    </h2>
  );
}
