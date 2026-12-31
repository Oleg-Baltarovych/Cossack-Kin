// The onboarding hints (plan M9-06, SPEC §10): one arrow with a few words over the thing to press — the ground, a row's
// button, the strip's «Забрати» — or over what leads there: the tab, or the quest strip when the row is scrolled out.
// Which step it is comes from core `onboardingHint`; this only finds it on screen. The arrow follows its target frame by
// frame (the sheet moves, the list scrolls) and never takes a tap. Lazy: the start mounts it while `inOnboarding`.
import { useEffect, useRef } from 'react';
import '../../i18n/areas/hints.ts';
import { onboardingHint, type OnboardingHint } from '../../core/onboarding-selectors.ts';
import { useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { Surface } from './Surface.tsx';
import styles from './Hints.module.css';

/** A field of plain ids: equal text = the same hint. */
const sameHint = (a: OnboardingHint | null, b: OnboardingHint | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** The words of a hint. */
function wordsKey(h: OnboardingHint): string {
  if (h.kind !== 'row') return `hint.${h.kind}`;
  return `hint.${h.target.kind === 'farm' ? h.target.id : h.target.kind}`;
}

interface Spot {
  readonly x: number;
  readonly y: number;
}

const topOf = (el: Element): Spot => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top };
};

/** Where the arrow's tip goes now, or null when nothing on screen leads to the hint. */
export function spotOf(hint: OnboardingHint, page: ParentNode = document): Spot | null {
  const sheet = page.querySelector('section[data-state]');
  if (!sheet) return null;
  if (hint.kind === 'tap') {
    // The middle of the open world between the HUD and the sheet; none under the full sheet.
    const top = page.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    const s = sheet.getBoundingClientRect();
    const open = s.top - top;
    return open > s.width / 4 ? { x: s.left + s.width / 2, y: top + open * 0.6 } : null;
  }
  const target = hint.kind === 'claim' ? null : hint.target;
  const list = sheet.querySelector('[data-scroll]');
  const chosen = sheet.querySelector('[role="tab"][aria-selected="true"]');
  const onTab = (id: string): boolean => chosen?.id.endsWith(`-tab-${id}`) === true;
  const tab = target === null ? 'farm' : target.kind === 'farm' ? 'farm' : 'sich';
  const there = target === null ? onTab('farm') || onTab('sich') : onTab(tab);
  const view = list?.getBoundingClientRect();
  if (!there || !list || !view || view.height === 0) {
    const button = sheet.querySelector(`[role="tab"][id$="-tab-${tab}"]`);
    return button && topOf(button);
  }
  const inView = (el: Element | null): el is Element => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.top >= view.top && r.bottom <= view.bottom;
  };
  const strip = list.querySelector('[data-quest="chain"] button');
  if (target === null) {
    const claim = list.querySelector('[data-quest="chain"] [data-claim]');
    return inView(claim) ? topOf(claim) : null;
  }
  const key = target.kind === 'farm' ? target.id : target.kind === 'hire' ? 'hire' : `raid.${String(target.slot)}`;
  const row = list.querySelector(`[data-target="${key}"]`);
  const button = row?.querySelector('button:not([data-show])') ?? null;
  // A buy amount the purse does not cover greys the button: no arrow at a button that refuses.
  if (button?.hasAttribute('disabled')) return null;
  if (inView(button)) {
    // «Найкраще» sits on the button's top edge: the arrow stands on it, not over its word.
    const badge = row?.querySelector('[data-badge]');
    return { x: topOf(button).x, y: topOf(badge ?? button).y };
  }
  // The strip's line leads to the row by itself; food is not its goal.
  return hint.kind === 'row' && inView(strip) ? topOf(strip) : null;
}

export function Hints() {
  const { t } = useText();
  const hint = useGame(onboardingHint, sameHint);
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = box.current;
    const text = words.current;
    if (!hint || !el || !text) return undefined;
    let frame = 0;
    let last = '';
    const follow = (): void => {
      frame = requestAnimationFrame(follow);
      const spot = spotOf(hint);
      const snap = (v: number): number => Math.round(v * devicePixelRatio) / devicePixelRatio;
      // The words stay on the screen; the arrow stays on its target.
      const half = text.offsetWidth / 2 + 4;
      const wide = document.documentElement.clientWidth;
      const mid = spot ? Math.min(Math.max(spot.x, half), wide - half) : 0;
      const now = spot ? `${String(snap(spot.x))} ${String(snap(spot.y))} ${String(snap(mid - spot.x))}` : '';
      if (now === last) return;
      last = now;
      el.toggleAttribute('data-on', spot !== null);
      if (!spot) return;
      el.style.left = `${String(snap(spot.x))}px`;
      el.style.top = `${String(snap(spot.y))}px`;
      el.style.setProperty('--shift', `${String(snap(mid - spot.x))}px`);
    };
    follow();
    return () => {
      cancelAnimationFrame(frame);
      el.removeAttribute('data-on');
    };
  }, [hint]);
  return (
    <div className={styles.layer} role="status" data-hints="">
      {hint && (
        <div key={wordsKey(hint)} ref={box} className={styles.hint} data-hint={wordsKey(hint).slice('hint.'.length)}>
          <span ref={words} className={styles.words}>
            <Surface kind="plate" />
            {t(wordsKey(hint))}
          </span>
          <span className={styles.arrow} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
