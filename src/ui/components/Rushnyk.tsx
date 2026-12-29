// The рушник strip (ADR 029, SPEC §6.1): cross-stitch on linen in exactly three places — a window's title, the first
// section heading of a page or window (a stamp; owner decision 2026-12-04), the bottom sheet's top edge.
// Every strip is this component with its place; the place sets its length: whole 12-px tiles between the end caps
// (`rushnykWidth`), or its host's whole width (the sheet). rushnyk-places.test lists where each place may stand: a
// fourth place is a change to ADR 029.
import type { CSSProperties, ElementType, ReactNode } from 'react';
import { rushnykWidth } from '../frames.ts';
import skin from '../skin.module.css';
import { FrameArt } from './FrameArt.tsx';
import styles from './Rushnyk.module.css';

/** Whole tiles per place: the window title's strip, a section heading's short rule; the sheet's spans its host. */
export const RUSHNYK_PLACES = { title: 3, section: 1, sheet: null } as const;
export type RushnykPlace = keyof typeof RUSHNYK_PLACES;

/** The strip's width in logical px at `place`; null = its host's. */
export const rushnykAt = (place: RushnykPlace): number | null => {
  const tiles = RUSHNYK_PLACES[place];
  return tiles === null ? null : rushnykWidth(tiles);
};

/** A strip of the place's length, 6 logical px high; the host's CSS (`className`) places it. Decorative. */
export function Rushnyk({
  place,
  className,
}: {
  readonly place: RushnykPlace;
  readonly className?: string | undefined;
}) {
  const width = rushnykAt(place);
  // `--rw`: the strip's width in logical px, for a host that centres it (CSS custom properties pass through).
  const box = width === null ? undefined : ({ '--rw': width } as CSSProperties);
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
 * A section heading (ADR 029 place 2): bold words; on a page's or window's FIRST heading only (`first`, set by the
 * page's layout — owner decision 2026-12-04), a one-tile рушник «stamp» on the line's middle — it takes no height (the
 * strip is shorter than the line). Every later heading is plain words, so a heading that forgets the flag stays plain
 * (section-stamp.test renders each page). `className` recolours it (a document's crimson heads).
 */
export function SectionHeading({
  as: Tag = 'h3',
  id,
  className,
  first = false,
  children,
}: {
  readonly as?: ElementType;
  readonly id?: string | undefined;
  readonly className?: string | undefined;
  readonly first?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <Tag id={id} className={[skin.sectionHeading, className].filter(Boolean).join(' ')}>
      <span className={styles.words}>{children}</span>
      {first && <Rushnyk place="section" className={styles.rule} />}
    </Tag>
  );
}
