// The рушник strip (ADR 014, SPEC §6.1): cross-stitch on linen in exactly three places — a window's title plaque, the
// first section heading of a page or window (a stamp; owner decision 2026-12-04), the middle of the HUD's lower edge.
// Every strip is this component with its place; the place sets its length in whole 12-px tiles between the end caps
// (`rushnykWidth`). rushnyk-places.test lists where each place may stand: a fourth place is a change to ADR 014.
import type { CSSProperties, ElementType, ReactNode } from 'react';
import { FRAME_SPECS, rushnykWidth } from '../frames.ts';
import skin from '../skin.module.css';
import { FrameArt } from './FrameArt.tsx';
import styles from './Rushnyk.module.css';

/** Whole tiles per place: the window title's strip, a section heading's short rule, the HUD's (UI-08). */
export const RUSHNYK_PLACES = { title: 3, section: 1, hud: 2 } as const;
export type RushnykPlace = keyof typeof RUSHNYK_PLACES;

/** The strip's width in logical px at `place`. */
export const rushnykAt = (place: RushnykPlace): number => rushnykWidth(RUSHNYK_PLACES[place]);

/** The strip's end caps (image px): a fringe spans them too, from the layer's padding box out. */
const [, CAP_R, , CAP_L] = FRAME_SPECS.rushnyk.slice;

/**
 * A strip of the place's length, 6 logical px high; the host's CSS (`className`) places it. Decorative. `fringe`: the
 * class of a fringe drawn under the strip on its own image-px layer (the HUD's, UI-17: placed in `--px` beside the
 * snapped layer it sat 1–2 device px off and blended at 412@3.5); its CSS is in image px (1 css px each).
 */
export function Rushnyk({
  place,
  className,
  fringe,
}: {
  readonly place: RushnykPlace;
  readonly className?: string | undefined;
  readonly fringe?: string | undefined;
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
      <FrameArt id="rushnyk">
        {fringe !== undefined && <span className={fringe} style={{ left: -CAP_L, right: -CAP_R }} data-fringe="" />}
      </FrameArt>
    </span>
  );
}

/**
 * A section heading (ADR 014 place 2): ochre words; on a page's or window's FIRST heading only (`first`, set by the
 * page's layout — owner decision 2026-12-04), a one-tile рушник «stamp» on the line's middle — it takes no height (the
 * strip is shorter than the line). Every later heading is plain words, so a heading that forgets the flag stays plain
 * (section-stamp.test renders each page). `className` recolours it (a document's crimson heads on parchment).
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
