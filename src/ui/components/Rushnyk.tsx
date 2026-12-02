// The рушник strip (ADR 014, SPEC §6.1): cross-stitch on linen in exactly three places — a window's title plaque, a
// section heading's rule, the middle of the HUD's lower edge. Every strip is this component with its place; the place
// sets its length in whole 12-px tiles between the end caps (`rushnykWidth`). rushnyk-places.test lists where each
// place may stand: a fourth place is a change to ADR 014, not to a component.
import type { CSSProperties, ElementType, ReactNode } from 'react';
import { rushnykWidth } from '../frames.ts';
import skin from '../skin.module.css';
import { FrameArt } from './FrameArt.tsx';
import styles from './Rushnyk.module.css';

/** Whole tiles per place: the window title's strip, a section heading's short rule, the HUD's (UI-08). */
export const RUSHNYK_PLACES = { title: 3, section: 1, hud: 2 } as const;
export type RushnykPlace = keyof typeof RUSHNYK_PLACES;

/** The strip's width in logical px at `place`. */
export const rushnykAt = (place: RushnykPlace): number => rushnykWidth(RUSHNYK_PLACES[place]);

/** A strip of the place's length, 6 logical px high; the host's CSS (`className`) places it. Decorative. */
export function Rushnyk({
  place,
  className,
}: {
  readonly place: RushnykPlace;
  readonly className?: string | undefined;
}) {
  // `--rw`: the strip's width in logical px, for a host that centres it (CSS custom properties pass through).
  const box = { '--rw': rushnykAt(place) } as CSSProperties;
  return (
    <span
      className={[styles.strip, className].filter(Boolean).join(' ')}
      style={box}
      data-rushnyk={place}
      aria-hidden="true"
    >
      <FrameArt id="rushnyk" />
    </span>
  );
}

/**
 * A section heading (ADR 014 place 2): ochre words, then a one-tile рушник on the line's middle — it takes no height
 * (the strip is shorter than the line). `className` recolours it (a document's crimson heads on parchment).
 */
export function SectionHeading({
  as: Tag = 'h3',
  id,
  className,
  children,
}: {
  readonly as?: ElementType;
  readonly id?: string | undefined;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Tag id={id} className={[skin.sectionHeading, className].filter(Boolean).join(' ')}>
      <span className={styles.words}>{children}</span>
      <Rushnyk place="section" className={styles.rule} />
    </Tag>
  );
}
