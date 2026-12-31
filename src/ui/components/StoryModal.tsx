// A story beat (plan M2-25, SPEC §2.5): a short scene — portrait, title, text and what the beat paid — in a modal
// window: a document (UI-13), so its scene and reward lie on a page (`doc`). The reward was credited by the core when the beat fired; the window only tells of it. Beats wait in a queue
// (ui/storyQueue.ts, owned by GameUi) and come one at a time after the return window. A dialog named by its title:
// the focus moves to its button and stays inside (Tab cycles), Esc closes it like the button does (the beat is already
// paid, nothing is lost), and GameUi returns the focus once the last one closes (useDialogFocus).
// A beat that brings a hero (M4-16, П7) — or any beat of the queue before it — offers «До героя» on the queue's last
// window (`beat.lead`, ui/storyQueue.ts): it closes the window and GameUi has the sheet open «Культура» on his card, lit,
// with the focus on it. A land's Bloom offers «До Краю» the same way (M5-15): the sheet opens on «Край».
// A new game's first beat is the intro (M9-05): three pictures with «Далі» and «Пропустити»; Esc and «Назад» skip too.
// The window keeps one height through them (all three texts lie in one cell), so «Далі» stays under the finger.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { storyBeatView } from '../../core/selectors.ts';
import { useBackClose } from '../backStack.ts';
import { ATLAS_DIR } from '../atlasSource.ts';
import { trapTab } from '../hooks/useDialogFocus.ts';
import { useDeviceSnap } from '../hooks/useDeviceSnap.ts';
import { useText } from '../hooks/useText.ts';
import { INTRO, INTRO_BEAT, INTRO_SCENES } from '../intro.ts';
import { layerSnap } from '../pixelSnap.ts';
import { grantedText } from '../rewards.ts';
import { useCoinLaunch } from './CoinFlight.tsx';
import { Surface } from './Surface.tsx';
import type { ShownBeat, StoryLead } from '../storyQueue.ts';
import { Portrait } from './Portrait.tsx';
import { WindowArt, WindowTitle } from './WindowChrome.tsx';
import styles from './StoryModal.module.css';

/** The lead button's words by where it leads. */
const LEAD_KEY: Readonly<Record<StoryLead['kind'], string>> = {
  hero: 'story.toHero',
  kray: 'story.toKray',
  nets: 'story.toNets',
};

const LAST_SCENE = INTRO_SCENES.length - 1;

/** A scene of the intro at 1 logical px per sheet px, its middle in the window's middle. Decorative: the text tells it. */
function Scene({ at }: { readonly at: number }) {
  const ref = useDeviceSnap([], layerSnap);
  return (
    <div className={styles.scene} aria-hidden="true" data-scene={INTRO_SCENES[at]}>
      <span
        ref={ref}
        style={{
          width: `${String(INTRO.w)}px`,
          height: `${String(INTRO.h)}px`,
          left: `calc(50% - ${String(INTRO.w / 2)} * var(--px))`,
          backgroundImage: `url("${ATLAS_DIR}intro.png")`,
          backgroundPosition: `0 ${String(-at * INTRO.pitch)}px`,
        }}
      />
    </div>
  );
}

export interface StoryModalProps {
  readonly beat: ShownBeat;
  readonly onClose: () => void;
  /** «До героя» / «До Краю» / «До сітей»: after the window closed, lead the sheet there (absent: no such button). */
  readonly onLead?: ((lead: StoryLead) => void) | undefined;
}

export function StoryModal({ beat, onClose, onLead }: StoryModalProps) {
  const text = useText();
  const { t } = text;
  const titleId = useId();
  const bodyId = useId();
  const boxRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const launch = useCoinLaunch();
  const latest = useRef({ onClose, launch, granted: beat.granted });
  useEffect(() => {
    latest.current = { onClose, launch, granted: beat.granted };
  });
  // Closing (the button or Esc) sends the reward's coins from the button to its counter (M2-26), if it was large.
  const close = useCallback(() => {
    const l = latest.current;
    l.launch(buttonRef.current, l.granted);
    l.onClose();
  }, []);
  // A beat opens on its own: the window takes the focus, not its button — no focus ring on the call to action until the
  // keyboard moves there; Tab reaches «Гаразд» (M4-16a review). A passive effect, after GameUi noted the opener.
  useEffect(() => {
    boxRef.current?.focus();
  }, []);
  useBackClose(close);

  /** The scene on show; null for every beat but the intro. */
  const [scene, setScene] = useState(beat.id === INTRO_BEAT ? 0 : null);
  const more = scene !== null && scene < LAST_SCENE;

  const view = storyBeatView(beat.id);
  // An id the content no longer has (the core cannot send one): nothing to tell, the queue moves on.
  useEffect(() => {
    if (!view) latest.current.onClose();
  }, [view]);
  if (!view) return null;
  const g = beat.granted;
  // Only the last window of the queue leads on: another beat would open over the card at once.
  const lead = onLead ? beat.lead : null;
  const words = (i: number, part: 'title' | 'text'): string =>
    t(i === LAST_SCENE ? view[`${part}Key`] : `intro.${INTRO_SCENES[i] ?? ''}.${part}`);
  return (
    <div className={styles.backdrop}>
      <section
        ref={boxRef}
        tabIndex={-1}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onKeyDown={(e) => {
          if (boxRef.current) trapTab(e, boxRef.current);
        }}
      >
        <WindowArt />
        <WindowTitle id={titleId}>{scene === null ? t(view.titleKey) : words(scene, 'title')}</WindowTitle>
        <div className={styles.doc}>
          <Surface kind="doc" />
          {scene === null ? (
            <div id={bodyId} className={styles.body}>
              <Portrait id={view.portrait} />
              <p className={styles.text}>{t(view.textKey)}</p>
            </div>
          ) : (
            <div id={bodyId} className={styles.body} aria-live="polite">
              <Scene at={scene} />
              <div className={styles.texts}>
                {INTRO_SCENES.map((id, i) => (
                  <p key={id} className={styles.text} data-off={i === scene ? undefined : ''}>
                    {words(i, 'text')}
                  </p>
                ))}
              </div>
            </div>
          )}
          {g && (
            <dl className={styles.gains}>
              <div className={styles.gain}>
                <dt>{text.t('story.reward')}</dt>
                <dd>{grantedText(text, g)}</dd>
              </div>
            </dl>
          )}
        </div>
        <div className={styles.actions}>
          {lead !== null && (
            <button
              type="button"
              className={styles.lead}
              onClick={() => {
                close();
                onLead?.(lead);
              }}
            >
              {t(LEAD_KEY[lead.kind])}
            </button>
          )}
          {/* Gold only when the beat granted something (its claim); a plain «Гаразд» is a control. */}
          {more && (
            <button type="button" className={styles.dismiss} onClick={close}>
              {t('intro.skip')}
            </button>
          )}
          <button
            ref={buttonRef}
            type="button"
            className={g ? styles.claim : styles.dismiss}
            onClick={
              more
                ? () => {
                    setScene(scene + 1);
                  }
                : close
            }
          >
            {more
              ? t('intro.next', { n: String(scene + 1), total: String(INTRO_SCENES.length) })
              : t(beat.more > 0 ? 'story.next' : 'story.ok')}
          </button>
        </div>
      </section>
    </div>
  );
}
