// The «Культура» tab (plan M4-12, SPEC §10.3, §0.1 П5): on top the «Герої» block — a card per hero: his ×2 portrait,
// name and title, level of the cap, each effect «зараз → після» in % and its absolute number (П4, as the node card)
// for the shared ×1/×10/×25/Max picker, and «Підвищити» with its price (off with the reason, `aria-describedby`, as a
// building row). A hero who has not come is a silhouette, «Невідомий гість» and when he comes (his beat's trigger from
// content). Below, the two branches as trees with the node card (`CultureTree`, M4-13). Every number is a core view's
// (`heroesView`, percents by `effectPercent`); the UI only formats. A quest's or a story beat's target (M4-16) lights a
// hero's card (`data-target`, the rows' gold rim for SHEET.highlightMs) or opens a node's card; the sheet scrolls it in
// and, for «До героя», focuses the card.
import '../../i18n/areas/culture.ts';
import { memo, useCallback, useId, type ReactNode } from 'react';
import type { CultureNodeId } from '../../content/culture.ts';
import type { StoryTrigger } from '../../content/story.ts';
import { heroesView, type HeroBlock, type HeroView } from '../../core/culture-selectors.ts';
import type { BuyMode } from '../../core/economy.ts';
import type { GameState } from '../../core/state.ts';
import { applyCulture } from '../../core/systems/culture-actions.ts';
import { useDispatchWith, useGame } from '../hooks/useGame.ts';
import type { SheetState } from '../sheet.ts';
import { useHop } from '../hooks/useHop.ts';
import { useText } from '../hooks/useText.ts';
import { sameBig, sameEffects } from '../effectText.ts';
import { EffectAmount, EffectLine } from './EffectLine.tsx';
import { Icon } from './Icon.tsx';
import { ShortBy } from './ShortBy.tsx';
import { Portrait } from './Portrait.tsx';
import { CultureTree } from './CultureTree.tsx';
import styles from './Culture.module.css';
import { SectionHeading } from './Rushnyk.tsx';

/** The threshold `{n}` of a hero's «Прийде, коли…» (null: a trigger without a number). */
function triggerN(u: StoryTrigger | null): number | null {
  if (u === null) return null;
  switch (u.kind) {
    case 'building':
    case 'sich':
      return u.level;
    case 'hired':
    case 'storms':
    case 'raidsWon':
    case 'catch':
      return u.count;
    case 'mechanicStep':
      return u.step;
    case 'start':
    case 'bloom':
      return null;
  }
}

/** What a card shows changes only with these (its effect lines with their absolute numbers included). */
const sameHero = (a: HeroView, b: HeroView): boolean =>
  a.id === b.id &&
  a.level === b.level &&
  a.count === b.count &&
  a.blocked === b.blocked &&
  sameBig(a.price, b.price) &&
  sameEffects(a.effects, b.effects);

const sameHeroes = (a: readonly HeroView[], b: readonly HeroView[]): boolean =>
  a.length === b.length && a.every((x, i) => b[i] !== undefined && sameHero(x, b[i]));

/** A hero who came: his button can only be off for the cap or glory (`levelHero` refuses `locked` before he comes). */
type ComeHero = HeroView & { readonly blocked: Exclude<HeroBlock, 'locked'> };
const hasCome = (v: HeroView): v is ComeHero => v.blocked !== 'locked';

/** Why the button is off, with the icon that says it (not by colour alone): the cap, or not enough glory. */
const BLOCK_ICON = { max: 'milestone', glory: 'glory' } as const;

/** A hero card's marks from the sheet: `lit` = the gold rim (fades), `current` = aria-current. */
interface CardMarks {
  readonly lit: boolean;
  readonly current: boolean;
}

/** The card's own attributes for a reveal: its target key, the marks, and a focus stop for «До героя» (not in Tab). */
const cardProps = (id: string, m: CardMarks) =>
  ({
    'data-hero': id,
    'data-target': `hero.${id}`,
    'data-lit': m.lit ? '' : undefined,
    'aria-current': m.current ? 'true' : undefined,
    tabIndex: -1,
  }) as const;

function AwaitedCard({ v, marks }: { readonly v: HeroView; readonly marks: CardMarks }) {
  const { t } = useText();
  const n = triggerN(v.unlock);
  return (
    <li className={styles.hero} {...cardProps(v.id, marks)}>
      <div className={styles.card}>
        <Portrait id={v.id} silhouette />
        <div className={styles.text}>
          <p className={styles.unknown}>{t('ui.hero.unknown')}</p>
          <p className={styles.unlock}>
            <Icon id="lock" />
            <span>{t(v.unlockKey, n === null ? {} : { n })}</span>
          </p>
        </div>
      </div>
    </li>
  );
}

const ComeCard = memo(function ComeCard({
  v,
  mode,
  lit,
  current,
  nearest,
}: {
  readonly v: ComeHero;
  readonly mode: BuyMode;
  readonly lit: boolean;
  readonly current: boolean;
  /** The first hero the glory does not reach (UI-10, Q8): his reason says by how much and when. */
  readonly nearest: boolean;
}) {
  const text = useText();
  const { t } = text;
  const send = useDispatchWith();
  const noteId = useId();
  const disabled = v.blocked !== null;
  const hop = useHop<HTMLButtonElement>(!disabled, mode);
  const name = t(v.nameKey);
  const title = t(v.titleKey);
  const top = v.blocked === 'max';
  const price = v.price === null ? t('ui.price.none') : t('ui.price.glory', { value: text.num(v.price) });
  return (
    <li className={styles.hero} {...cardProps(v.id, { lit, current })} data-come="">
      <div className={styles.card}>
        <Portrait id={v.id} />
        <div className={styles.text}>
          <p className={styles.head}>
            <span className={styles.name}>{name}</span>
            <span className={styles.level}>{t('ui.hero.level', { level: v.level, max: v.levelMax })}</span>
          </p>
          {/* Wraps whole (UI-14): a title cut with «…» showed itself only on hover, which a phone has not. */}
          <p className={styles.title} data-title="">
            {title}
          </p>
          <ul className={styles.effects}>
            {v.effects.map((e) => (
              <li key={e.kind}>
                <EffectLine text={text} effect={e} />
                {e.amount !== null && <EffectAmount text={text} amount={e.amount} />}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className={styles.foot}>
        {v.blocked !== null && (
          // The nearest hero out of reach says by how much and when (UI-10): quiet words, the crimson on its number.
          <p
            id={noteId}
            className={styles.note}
            data-short={(v.blocked === 'glory' && !(nearest && v.price !== null)) || undefined}
          >
            {nearest && v.blocked === 'glory' && v.price !== null ? (
              <span className={styles.noteText}>
                <ShortBy price={v.price} currency="glory" fallback={t('ui.block.glory')} urgent />
              </span>
            ) : (
              <>
                <Icon id={BLOCK_ICON[v.blocked]} />
                <span>{t(`ui.block.${v.blocked}`)}</span>
              </>
            )}
          </p>
        )}
        <button
          ref={hop}
          type="button"
          className={styles.buy}
          disabled={disabled}
          aria-label={top ? t('ui.hero.buyTop', { name }) : t('ui.hero.buy', { name, count: v.count, price })}
          aria-describedby={v.blocked !== null ? noteId : undefined}
          onClick={() => {
            send((st, at) => applyCulture(st, { type: 'levelHero', id: v.id, mode }, at));
          }}
        >
          <span>{top ? t('ui.hero.buttonTop') : t('ui.hero.button', { count: v.count })}</span>
          {v.price !== null && (
            <span className={styles.price}>
              <Icon id="glory" fallback={t('ui.price.gloryAbbr')} />
              <span>{text.short(v.price)}</span>
            </span>
          )}
        </button>
      </div>
    </li>
  );
});

function Heroes({
  mode,
  picker,
  lit,
  current,
}: {
  readonly mode: BuyMode;
  readonly picker: ReactNode;
  readonly lit: string | null;
  readonly current: string | null;
}) {
  const { t } = useText();
  const headingId = useId();
  const select = useCallback((s: GameState) => heroesView(s, mode), [mode]);
  const heroes = useGame(select, sameHeroes);
  const nearest = heroes.find((v) => v.blocked === 'glory')?.id ?? null;
  return (
    // `data-culture`: the tab's chunk has come (a reveal that finds no row then says «missing», M4-16 review).
    <section className={styles.block} aria-labelledby={headingId} data-culture="">
      {/* The heading and the buy-amount chip on one line (UI-10): the picker takes no row of its own. */}
      <div className={styles.headRow}>
        <SectionHeading as="h2" id={headingId} className={styles.heading} first>
          {t('ui.heroes.title')}
        </SectionHeading>
        {picker}
      </div>
      <ul className={styles.list}>
        {heroes.map((v) => {
          const key = `hero.${v.id}`;
          const marks = { lit: lit === key, current: current === key };
          return hasCome(v) ? (
            <ComeCard key={v.id} v={v} mode={mode} nearest={v.id === nearest} {...marks} />
          ) : (
            <AwaitedCard key={v.id} v={v} marks={marks} />
          );
        })}
      </ul>
    </section>
  );
}

/** A request to open a node's card (M4-16): a new object per quest tap, so the same node opens again. */
export interface OpenNode {
  readonly id: CultureNodeId;
}

/**
 * `picker`: the shared ×1/×10/×25/Max picker — on this tab it levels only the heroes, so it stands in their block.
 * `lit`/`current`: the sheet's reveal marks (`hero.<id>`, `node.<id>`); `openNode`: a quest's node to open.
 */
export interface CultureTabProps {
  readonly mode: BuyMode;
  readonly picker: ReactNode;
  readonly lit?: string | null;
  readonly current?: string | null;
  readonly openNode?: OpenNode | null;
  /** The sheet's height (the node card's place and its Esc / «Назад» entry). */
  readonly sheet?: SheetState;
}

export function CultureTab({
  mode,
  picker,
  lit = null,
  current = null,
  openNode = null,
  sheet = 'half',
}: CultureTabProps) {
  return (
    <>
      <Heroes mode={mode} picker={picker} lit={lit} current={current} />
      <CultureTree lit={lit} openNode={openNode} sheet={sheet} />
    </>
  );
}
