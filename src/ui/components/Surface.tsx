// The face of a box (ADR 029 «Біла хата»): a decorative layer under its host's content — an outline and a fill in colour
// roles with pixel corners. A layer, not the host's own background: its corners are a clip, which on the host would also
// cut the focus ring and the tap boxes that overhang it. Host contract: positioned, `isolation: isolate`.
import styles from './Surface.module.css';

export type SurfaceKind =
  /** A row, a card, an entry: a step off the sheet in a soft outline. */
  | 'card'
  /** A button that neither buys nor claims: a raised blue face. */
  | 'control'
  /** A window. */
  | 'window'
  /** A document's page (a story beat, the return window, a legend). */
  | 'doc'
  /** A picture's ground. */
  | 'tile'
  /** A figure over the world (the HUD): a card in the strong outline. */
  | 'plate';

export function Surface({ kind }: { readonly kind: SurfaceKind }) {
  return <span className={`${styles.surface ?? ''} ${styles[kind] ?? ''}`} data-surface={kind} aria-hidden="true" />;
}
