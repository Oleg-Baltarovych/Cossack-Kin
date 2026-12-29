// «Ще › Досягнення» (plan M6-15; SPEC §3.9, Q8): all 52, none hidden. First what can be taken now, each with its
// «Забрати» — several stand at once, so a control in the gold rim, never solid gold (ui.md); then what is under way, by theme, with its progress in words and a bar; what is taken closes the page. The
// pysanky count on the head answers a claim («+N», as in the calendar); the focus goes on to the next one to take.
// Rows are memoized on primitives and drawn with plain CSS — a tick re-renders only the row whose count moved.
import '../../i18n/areas/meta.ts';
import { memo, useCallback, useId, useRef, useState, type ReactNode } from 'react';
import type { AchievementCounter, AchievementId } from '../../content/meta.ts';
import type { GameEvent } from '../../core/events.ts';
import { achievementViews, type AchievementView } from '../../core/meta-selectors.ts';
import { applyMeta } from '../../core/systems/meta-actions.ts';
import { sameView, useDispatchWith, useGame, useGameEvent } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { Surface } from './Surface.tsx';
import styles from './Achievements.module.css';
import { PysankyHead } from './PysankyHead.tsx';
import { SectionHeading } from './Rushnyk.tsx';

const GROUPS = ['farm', 'army', 'culture', 'nature', 'kin', 'days'] as const;
type Group = (typeof GROUPS)[number];

const GROUP_OF: Readonly<Record<AchievementCounter, Group>> = {
  taps: 'farm',
  purchases: 'farm',
  levelsBought: 'farm',
  tiersReached: 'farm',
  hires: 'army',
  raidsDone: 'army',
  relics: 'army',
  cultureRanks: 'culture',
  heroLevels: 'culture',
  heroes: 'culture',
  storms: 'nature',
  netsHauled: 'nature',
  resettles: 'kin',
  regaliaEarned: 'kin',
  legacyRanks: 'kin',
  calendarClaims: 'days',
  dailyClaims: 'days',
  storks: 'days',
  newsAnswered: 'days',
  visitorBuffs: 'days',
};

const sameViews = (a: readonly AchievementView[], b: readonly AchievementView[]): boolean =>
  a.every((x, i) => {
    const y = b[i];
    return y !== undefined && sameView(x, y);
  });

const claimedPysanky = (e: GameEvent): number => (e.type === 'AchievementClaimed' ? e.pysanky : 0);

export function AchievementsPage() {
  const text = useText();
  const { t } = text;
  const page = useRef<HTMLElement>(null);
  const all = useGame(achievementViews, sameViews);
  const send = useDispatchWith();
  const [said, setSaid] = useState({ id: 0, line: '' });
  useGameEvent((e) => {
    if (e.type !== 'AchievementClaimed') return;
    const line = t('ui.achievements.said', {
      name: t(`achievement.${e.id}.name`),
      reward: t('reward.pysanky', { count: e.pysanky }),
    });
    setSaid((prev) => ({ id: prev.id + 1, line }));
  });
  const claim = useCallback(
    (id: AchievementId) => {
      // The next one to take, or the one before it: where the focus goes when this button leaves with its row.
      const buttons = [...(page.current?.querySelectorAll<HTMLElement>('[data-claim]') ?? [])];
      const at = buttons.findIndex((b) => b.dataset.claim === id);
      const next = buttons[at + 1] ?? buttons[at - 1] ?? page.current;
      send((s, now) => applyMeta(s, { type: 'claimAchievement', id }, now));
      next?.focus({ preventScroll: true });
    },
    [send],
  );
  const ready = all.filter((a) => a.done && !a.claimed);
  const taken = all.filter((a) => a.claimed);
  const sections = [
    { key: 'ready', title: t('ui.achievements.ready'), rows: ready },
    ...GROUPS.map((g) => ({
      key: g,
      title: t(`ui.achievements.group.${g}`),
      rows: all.filter((a) => !a.done && !a.claimed && GROUP_OF[a.counter] === g),
    })),
    { key: 'claimed', title: t('ui.achievements.claimed'), rows: taken },
  ].filter((s) => s.rows.length > 0);
  return (
    <section
      ref={page}
      className={styles.page}
      aria-label={t('ui.more.achievements')}
      tabIndex={-1}
      data-page="achievements"
    >
      <div className={styles.head}>
        <PysankyHead gainOf={claimedPysanky} />
        <p className={styles.count}>{t('ui.achievements.count', { have: taken.length, need: all.length })}</p>
      </div>
      {sections.map((s, i) => (
        <Section key={s.key} name={s.key} title={s.title} first={i === 0}>
          {s.rows.map((a) => (
            <Row key={a.id} {...a} onClaim={claim} />
          ))}
        </Section>
      ))}
      <p className={styles.said} role="status">
        {said.line !== '' && <span key={said.id}>{said.line}</span>}
      </p>
    </section>
  );
}

function Section({
  name,
  title,
  first,
  children,
}: {
  readonly name: string;
  readonly title: string;
  readonly first: boolean;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-section={name}>
      <SectionHeading id={id} className={styles.heading} first={first}>
        {title}
      </SectionHeading>
      <ul className={styles.list}>{children}</ul>
    </section>
  );
}

const Row = memo(function Row({
  id,
  counter,
  n,
  progress,
  pysanky,
  done,
  claimed,
  onClaim,
}: AchievementView & { readonly onClaim: (id: AchievementId) => void }) {
  const { t } = useText();
  const name = t(`achievement.${id}.name`);
  const reward = t('reward.pysanky', { count: pysanky });
  return (
    <li className={styles.line} data-achievement={id} data-state={claimed ? 'claimed' : done ? 'ready' : 'going'}>
      <Surface kind="card" />
      <div className={styles.text}>
        <p className={styles.name}>
          {claimed && <span className={styles.tick} aria-hidden="true" />}
          {name}
        </p>
        <p className={styles.goal}>{t(`achievement.counter.${counter}`, { count: n })}</p>
        {!done && (
          <>
            <span className={styles.bar} aria-hidden="true">
              <span style={{ width: `${String(Math.floor((progress / n) * 100))}%` }} />
            </span>
            <p className={styles.meta}>
              <span className={styles.whole}>{t('ui.achievements.progress', { have: progress, need: n })}</span>
              <span className={styles.reward}>{reward}</span>
            </p>
          </>
        )}
        {done && !claimed && <p className={styles.reward}>{reward}</p>}
      </div>
      {done && !claimed && (
        <button
          type="button"
          className={styles.claim}
          data-claim={id}
          aria-label={t('ui.achievements.claimLabel', { name, reward })}
          onClick={() => {
            onClaim(id);
          }}
        >
          {t('ui.quest.claim')}
        </button>
      )}
    </li>
  );
});
