// The culture branches as trees and the node card (plan M4-13, SPEC §10.3, §0.1 П1/П4): each branch root → 2 → 2 →
// top with its prerequisite lines in whole logical px, the whole tree shown from the start (a closed branch with its
// condition, closed nodes with their effect). A node says its ranks and state in words and an icon, never by colour
// alone. A tap (Enter/Space) opens its card, an overlay (UI-14): at full height over the bottom of the tree, on a half
// sheet over the world just above it. The card: ranks, each effect «зараз → після» with the absolute number, the fact
// (SPEC §16), «Вивчити» across the card — one rank a press (the shared picker is the heroes') — with the reason it is
// off on it (`aria-describedby`). One tab stop for the tree; the arrows move along it (`treeStep`). Every number is
// `cultureView`'s. A node opened by a tap scrolls in clear of its card (M4-16, UX audit M7); a quest's node
// (`openNode`) opens its card the same way, and the sheet scrolls it in.
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { CULTURE_NODE_IDS, CULTURE_NODES, type CultureNodeId } from '../../content/culture.ts';
import {
  cultureView,
  type CultureBlock,
  type CultureBranchView,
  type CultureNodeView,
  type CultureView,
} from '../../core/culture-selectors.ts';
import { isTreeKey, TREE_CELLS, treeStep } from '../cultureTree.ts';
import { sameBig, sameEffects } from '../effectText.ts';
import { EffectAmount, EffectLine } from './EffectLine.tsx';
import { useAct, useGame } from '../hooks/useGame.ts';
import { useHop } from '../hooks/useHop.ts';
import { useText, type Text } from '../hooks/useText.ts';
import { nearestDelta, ROUND_SLACK_PX, scrollerOf } from '../scrollNearest.ts';
import { useBackClose } from '../backStack.ts';
import type { SheetState } from '../sheet.ts';
import { WindowArt } from './WindowChrome.tsx';
import { observeLayout } from '../hooks/observeLayout.ts';
import type { OpenNode } from './Culture.tsx';
import { SourceLines } from './SourceLines.tsx';
import { CULTURE_ICON } from '../icons.ts';
import { Icon } from './Icon.tsx';
import { SectionHeading } from './Rushnyk.tsx';
import styles from './Culture.module.css';

const sameNode = (a: CultureNodeView, b: CultureNodeView): boolean =>
  a.id === b.id &&
  a.rank === b.rank &&
  a.blocked === b.blocked &&
  sameBig(a.price, b.price) &&
  sameEffects(a.effects, b.effects);

const sameCulture = (a: CultureView, b: CultureView): boolean =>
  a.branches.length === b.branches.length &&
  a.branches.every((x, i) => {
    const o = b.branches[i];
    return (
      o !== undefined &&
      x.id === o.id &&
      x.open === o.open &&
      x.nodes.length === o.nodes.length &&
      x.nodes.every((n, j) => o.nodes[j] !== undefined && sameNode(n, o.nodes[j]))
    );
  });

/** A node's state word: `buyCulture`'s refusal, or «open» (it can be learned now). */
type NodeState = Exclude<CultureBlock, null> | 'open';
const stateOf = (n: CultureNodeView): NodeState => n.blocked ?? 'open';

/** The icon beside a node's ranks (with its words in the label). Reachable but too dear: no icon. */
const STATE_ICON: Readonly<Record<NodeState, 'lock' | 'glory' | 'milestone' | null>> = {
  locked: 'lock',
  prereq: 'lock',
  glory: null,
  open: 'glory',
  max: 'milestone',
};

/** The icon of the reason «Вивчити» is off. */
const BLOCK_ICON = { locked: 'lock', prereq: 'lock', max: 'milestone', glory: 'glory' } as const;

const NODE_DEF = new Map(CULTURE_NODES.map((n) => [n.id, n]));
const CELL = new Map(TREE_CELLS.map((c) => [c.id, c]));

type Place = 'left' | 'right' | 'mid';

/** Where a node stands: the left or right half of its row, or the middle (the root and the top). */
const placeOf = (id: CultureNodeId): Place => {
  const col = CELL.get(id)?.col ?? null;
  return col === null ? 'mid' : col === 0 ? 'left' : 'right';
};

interface TreeNav {
  readonly focus: CultureNodeId;
  readonly open: CultureNodeId | null;
  /** The quest target's node, lit for SHEET.highlightMs (`node.<id>`), or null. */
  readonly lit: string | null;
  readonly cardId: string;
  readonly onKey: (from: CultureNodeId, e: KeyboardEvent<HTMLButtonElement>) => void;
  readonly onFocus: (id: CultureNodeId) => void;
  readonly onToggle: (id: CultureNodeId) => void;
  readonly bind: (id: CultureNodeId) => (el: HTMLButtonElement | null) => void;
}

const NodeButton = memo(function NodeButton({ n, nav }: { readonly n: CultureNodeView; readonly nav: TreeNav }) {
  const { t } = useText();
  const state = stateOf(n);
  const icon = STATE_ICON[state];
  const name = t(n.nameKey);
  const open = nav.open === n.id;
  return (
    <button
      ref={nav.bind(n.id)}
      type="button"
      className={styles.node}
      data-node={n.id}
      data-state={state}
      data-place={placeOf(n.id)}
      data-learned={n.rank > 0 ? '' : undefined}
      data-target={`node.${n.id}`}
      data-lit={nav.lit === `node.${n.id}` ? '' : undefined}
      tabIndex={nav.focus === n.id ? 0 : -1}
      aria-label={t('ui.node.label', { name, rank: n.rank, max: n.maxRank, state: t(`ui.node.state.${state}`) })}
      aria-expanded={open}
      aria-controls={open ? nav.cardId : undefined}
      onKeyDown={(e) => {
        nav.onKey(n.id, e);
      }}
      onFocus={() => {
        nav.onFocus(n.id);
      }}
      onClick={() => {
        nav.onToggle(n.id);
      }}
    >
      <span className={styles.niche}>
        <Icon id={CULTURE_ICON[n.id]} />
      </span>
      <span className={styles.nodeText}>
        <span>{name}</span>
        <span className={styles.rank}>
          {icon !== null && <Icon id={icon} />}
          <span>{t('ui.node.rank', { rank: n.rank, max: n.maxRank })}</span>
        </span>
      </span>
    </button>
  );
});

/**
 * The prerequisite lines between two rows: stubs down from the row above, a bar across, stubs down to the row below.
 * Gold once the row below may be learned; decorative — each node's words say its state.
 */
function Link({
  up,
  down,
  lit,
}: {
  readonly up: readonly Place[];
  readonly down: readonly Place[];
  readonly lit: boolean;
}) {
  return (
    <div className={styles.link} data-lit={lit ? '' : undefined} aria-hidden="true">
      {up.map((p) => (
        <span key={`u-${p}`} className={styles.stub} data-end="up" data-place={p} />
      ))}
      <span className={styles.bar} />
      {down.map((p) => (
        <span key={`d-${p}`} className={styles.stub} data-end="down" data-place={p} />
      ))}
    </div>
  );
}

/**
 * Whether a link is drawn gold: the row below may be learned (open branch, prerequisites met — a node at the max had
 * them). Presentation read from the view's refusals, not an economy rule: `buyCulture` alone decides.
 */
const reachable = (row: readonly CultureNodeView[]): boolean =>
  row.some((n) => n.blocked !== 'locked' && n.blocked !== 'prereq');

const ROWS = [1, 2, 3, 4] as const;

function BranchTree({ b, nav }: { readonly b: CultureBranchView; readonly nav: TreeNav }) {
  const { t } = useText();
  const nameId = useId();
  const learned = b.nodes.filter((n) => n.rank > 0).length;
  const rows = ROWS.map((r) => b.nodes.filter((n) => n.row === r));
  return (
    <div
      role="group"
      aria-labelledby={nameId}
      className={styles.branch}
      data-branch={b.id}
      data-open={b.open ? '' : undefined}
    >
      <div className={styles.branchHead}>
        <span className={styles.niche}>
          <Icon id={CULTURE_ICON[b.id]} />
        </span>
        <div className={styles.text}>
          <p id={nameId} className={styles.name}>
            {t(b.nameKey)}
          </p>
          {b.open ? (
            <p className={styles.learned}>{t('ui.culture.learned', { count: learned, total: b.nodes.length })}</p>
          ) : (
            <p className={styles.unlock}>
              <Icon id="lock" />
              <span>{t(b.unlockKey)}</span>
            </p>
          )}
        </div>
      </div>
      <div className={styles.tree}>
        {rows.map((row, i) => (
          <Fragment key={ROWS[i]}>
            {i > 0 && (
              <Link
                up={(rows[i - 1] ?? []).map((n) => placeOf(n.id))}
                down={row.map((n) => placeOf(n.id))}
                lit={reachable(row)}
              />
            )}
            <div className={styles.row}>
              {row.map((n) => (
                <NodeButton key={n.id} n={n} nav={nav} />
              ))}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** Why «Вивчити» is off; for a prerequisite, the nodes it waits for («… або …», «… і …»). */
function blockText(text: Text, n: CultureNodeView, b: CultureBranchView): string {
  switch (n.blocked) {
    case 'locked':
      return text.t(b.unlockKey);
    case 'prereq': {
      if (n.requires.kind === 'root') return '';
      const names = n.requires.ids.map((id) =>
        text.t('ui.node.quote', { name: text.t(NODE_DEF.get(id)?.nameKey ?? id) }),
      );
      // «{a} або {b}» / «{a} і {b}» from our own keys, folded left (content: one or two nodes of the row above).
      const join = `ui.node.list.${n.requires.kind}`;
      const nodes = names.reduce((x, y) => text.t(join, { a: x, b: y }));
      return text.t('ui.node.block.prereq', { nodes });
    }
    case 'max':
      return text.t('ui.node.block.max');
    case 'glory':
      return text.t('ui.block.glory');
    case null:
      return '';
  }
}

/** A reason with its icon glued to the first word, so the icon never stands alone on a line (UI-14 art review). */
function Reason({ icon, words }: { readonly icon: 'lock' | 'milestone' | null; readonly words: string }) {
  if (icon === null) return <>{words}</>;
  const cut = words.indexOf(' ');
  const first = cut < 0 ? words : words.slice(0, cut);
  return (
    <>
      <span className={styles.nowrap}>
        <Icon id={icon} />
        {first}
      </span>
      {cut < 0 ? null : words.slice(cut)}
    </>
  );
}

function NodeCard({
  id,
  n,
  b,
  onClose,
  onRefocus,
  overWorld,
}: {
  readonly id: string;
  readonly n: CultureNodeView;
  readonly b: CultureBranchView;
  readonly onClose: () => void;
  readonly onRefocus: () => void;
  /** Over a half sheet the card stands over the world: a window's frame over planks (UI-14 art review). */
  readonly overWorld: boolean;
}) {
  const text = useText();
  const { t } = text;
  const act = useAct();
  const nameId = useId();
  const noteId = useId();
  const disabled = n.blocked !== null;
  // Another node's card is not «became affordable»: the node id is the hop's mode.
  const hop = useHop<HTMLButtonElement>(!disabled, n.id);
  const pressed = useRef(false);
  const [factOpen, setFactOpen] = useState(false);
  // A press that turned the button off (the max, or the glory spent) would drop focus to the page: back to the node.
  useEffect(() => {
    if (disabled && pressed.current) onRefocus();
    pressed.current = false;
  }, [disabled, onRefocus]);
  const name = t(n.nameKey);
  const top = n.blocked === 'max';
  const price = n.price === null ? t('ui.price.none') : t('ui.price.glory', { value: text.num(n.price) });
  return (
    <section
      id={id}
      className={styles.nodeCard}
      aria-labelledby={nameId}
      data-card={n.id}
      data-sticky=""
      data-over={overWorld ? 'world' : 'tree'}
    >
      {overWorld && <WindowArt />}
      <div className={styles.cardHead}>
        <span className={styles.niche} data-learned={n.rank > 0 ? '' : undefined}>
          <Icon id={CULTURE_ICON[n.id]} />
        </span>
        <div className={styles.text}>
          <p id={nameId} className={styles.name}>
            {name}
          </p>
          <p className={styles.level}>{t('ui.node.rankLong', { rank: n.rank, max: n.maxRank })}</p>
        </div>
        <button type="button" className={styles.close} aria-label={t('ui.node.close')} onClick={onClose}>
          {t('ui.node.closeShort')}
        </button>
      </div>
      <ul className={styles.effects}>
        {n.effects.map((e) => (
          <li key={e.kind}>
            <EffectLine text={text} effect={e} />
            {e.amount !== null && <EffectAmount text={text} amount={e.amount} />}
          </li>
        ))}
      </ul>
      {/* Two lines until tapped (the card leaves room for the tree); assistive tech reads it whole either way. */}
      <button
        type="button"
        className={styles.fact}
        aria-expanded={factOpen}
        onClick={() => {
          setFactOpen((o) => !o);
        }}
      >
        <span className={styles.factText}>{t(n.factKey)}</span>
      </button>
      {n.price !== null && <SourceLines field="cultureCostMult" className={styles.discount} />}
      {/* «Вивчити» across the card with the reason it is off on it (UI-14, audit M7): an off button never stands
          alone to be guessed at. Glory short on a node is quiet, like a ducat shortage (M4-16a review); locks keep
          their icon. */}
      <button
        ref={hop}
        type="button"
        className={[styles.buy, styles.learn].join(' ')}
        disabled={disabled}
        aria-label={top ? t('ui.node.buyTop', { name }) : t('ui.node.buy', { name, rank: n.rank + 1, price })}
        aria-describedby={n.blocked !== null ? noteId : undefined}
        onClick={() => {
          pressed.current = true;
          act({ type: 'buyCulture', id: n.id });
        }}
      >
        <span className={styles.learnMain}>
          <span>{top ? t('ui.node.buttonTop') : t('ui.node.button')}</span>
          {n.price !== null && (
            <span className={styles.price}>
              <Icon id="glory" fallback={t('ui.price.gloryAbbr')} />
              <span>{text.short(n.price)}</span>
            </span>
          )}
        </span>
        {n.blocked !== null && (
          <span id={noteId} className={styles.why}>
            <Reason icon={n.blocked === 'glory' ? null : BLOCK_ICON[n.blocked]} words={blockText(text, n, b)} />
          </span>
        )}
      </button>
    </section>
  );
}

/** No outline round a node: nothing to keep clear beyond its box. */
const NO_RING = 0;

/** What to keep clear round a node: its outline (the crimson selection frame, a focus ring) plus the rounding slack. */
function clearance(button: HTMLElement): number {
  const css = getComputedStyle(button);
  const ring = parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset);
  return (Number.isFinite(ring) ? ring : NO_RING) + ROUND_SLACK_PX;
}

/** Scrolls a node into its list, clear of the card over the list's bottom (UI-14). */
function reveal(button: HTMLElement | undefined): void {
  const scroll = button && scrollerOf(button);
  if (button && scroll) scroll.scrollTop += nearestDelta(scroll, button, 'nearest', clearance(button));
}

/** The first node of the tree (content orders the nodes branch by branch, row by row — the tree's own order). */
const FIRST: CultureNodeId = CULTURE_NODE_IDS[0];

export interface CultureTreeProps {
  /** The sheet's lit target (`node.<id>` lights that node), or null. */
  readonly lit?: string | null;
  /** A quest's node to open (a new object per tap); its card is open in the same render, so the sheet scrolls past it. */
  readonly openNode?: OpenNode | null;
  /** The sheet's height: the card is on the back stack only while the sheet is open; over a half sheet it is a window. */
  readonly sheet?: SheetState;
}

export function CultureTree({ lit = null, openNode = null, sheet = 'half' }: CultureTreeProps) {
  const { t } = useText();
  const headingId = useId();
  const cardId = useId();
  const view = useGame(cultureView, sameCulture);
  const [focus, setFocus] = useState<CultureNodeId>(openNode?.id ?? FIRST);
  const [open, setOpen] = useState<CultureNodeId | null>(openNode?.id ?? null);
  // A new request opens its node during render (not in an effect): the card stands in the DOM when the sheet measures.
  const [request, setRequest] = useState(openNode);
  if (openNode !== request) {
    setRequest(openNode);
    if (openNode) {
      setOpen(openNode.id);
      setFocus(openNode.id);
    }
  }
  // A node opened by a tap: scrolled in above its card once the card is laid out (UX audit M7).
  const tapped = useRef(false);
  const buttons = useRef(new Map<CultureNodeId, HTMLButtonElement>());
  useLayoutEffect(() => {
    if (!tapped.current || open === null) return;
    tapped.current = false;
    reveal(buttons.current.get(open));
  }, [open]);
  // The card stays put while the list around it changes size (the sheet snaps to full and the card turns sticky over
  // the tree, larger text, a rotation): its node is revealed again — on the shared layout watcher, only when a size
  // changed (never after a scroll: the player may scroll the node away).
  useEffect(() => {
    const card = open === null ? null : document.getElementById(cardId);
    const button = open === null ? undefined : buttons.current.get(open);
    const scroll = button && scrollerOf(button);
    if (!card || !button || !scroll) return undefined;
    let sizes: string | null = null;
    return observeLayout(card, {
      read: () => {
        const now = `${String(scroll.clientWidth)}×${String(scroll.clientHeight)}:${String(card.offsetHeight)}`;
        const moved = sizes !== null && now !== sizes;
        sizes = now;
        return moved ? nearestDelta(scroll, button, 'nearest', clearance(button)) : 0;
      },
      write: (delta) => {
        if (delta !== 0) scroll.scrollTop += delta;
      },
    });
  }, [open, cardId]);
  // One stable ref callback per node, so a re-render does not detach and re-attach every button.
  const binders = useRef(new Map<CultureNodeId, (el: HTMLButtonElement | null) => void>());
  const nav = useMemo<TreeNav>(
    () => ({
      focus,
      open,
      lit,
      cardId,
      onKey: (from, e) => {
        if (!isTreeKey(e.key)) return;
        e.preventDefault();
        const next = treeStep(TREE_CELLS, from, e.key);
        setFocus(next);
        const button = buttons.current.get(next);
        button?.focus();
        // The browser scrolls a focused node into the list, not clear of the card over it (UI-14 review).
        if (open !== null) reveal(button);
      },
      onFocus: setFocus,
      onToggle: (id) => {
        tapped.current = true;
        setOpen((o) => (o === id ? null : id));
      },
      bind: (id) => {
        let f = binders.current.get(id);
        if (f === undefined) {
          f = (el) => {
            if (el) buttons.current.set(id, el);
            else buttons.current.delete(id);
          };
          binders.current.set(id, f);
        }
        return f;
      },
    }),
    [focus, open, lit, cardId],
  );
  /** Focus back to the open card's node: after its button turned off under the finger, or on close. */
  const toNode = useCallback(() => {
    if (open !== null) buttons.current.get(open)?.focus();
  }, [open]);
  const close = useCallback(() => {
    toNode();
    setOpen(null);
  }, [toNode]);
  // Esc / «Назад» close the card first (focus back on its node), the next one the sheet — while the card shows.
  useBackClose(close, open !== null && sheet !== 'collapsed');
  const branch = open === null ? undefined : view.branches.find((b) => b.nodes.some((n) => n.id === open));
  const node = branch?.nodes.find((n) => n.id === open);
  return (
    <>
      <section className={styles.block} aria-labelledby={headingId}>
        <SectionHeading as="h2" id={headingId} className={styles.heading}>
          {t('ui.culture.branches')}
        </SectionHeading>
        {view.branches.map((b) => (
          <BranchTree key={b.id} b={b} nav={nav} />
        ))}
      </section>
      {/* A direct child of the sheet's scroller (`CultureTab` is a fragment): it sticks to its bottom at full height;
          over a half sheet it stands above the sheet (Culture.module.css). */}
      {node !== undefined && branch !== undefined && (
        <NodeCard
          key={node.id}
          id={cardId}
          n={node}
          b={branch}
          onClose={close}
          onRefocus={toNode}
          overWorld={sheet === 'half'}
        />
      )}
    </>
  );
}
