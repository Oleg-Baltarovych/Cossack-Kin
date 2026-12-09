// The «Сіті» block over the farm list of land 2 (plan M5-17; SPEC §3.7 «Сіті й вода», §2.4 step 1), in its own lazy
// chunk. Over the cards: the catch toward the Bloom's goal, the water now and when it turns next (the forecast within
// the longest тоня), and what the next step of the mechanic brings. Then one card per net, as the raid squads' are:
//   idle    «Сіть N · Вільна» + «Обрати тоню» (a raised wood control: a choice, nothing set yet); open, the тоні with
//           their time, the catch and the ducats a net set now would bring — «≈»: the preview is read at the store's
//           clock and the set is the action's moment a tick later — and a compact «Поставити» in a 1-px gold rim on
//           each (several can be set at once: never solid gold, ui.md); the honest line under them: the catch and the
//           ducats are fixed at the set from the water over the whole тоня, a flood that comes mid-тоня adds nothing;
//   set     the тоня, the time left (two units; seconds in the last minute), the fixed catch and ducats, the bar;
//   ready   «Сіть повна», the fixed catch and ducats, «Витягти» — gold, as a returned squad's «Забрати» (a claim);
//   closed  a net the step has not opened: «Відкриється з уловом N».
// The catch is fractional in the core (∫ water over the тоня): the UI rounds it — a net's to a tenth, the total down to
// whole fish (a step never looks open before it is). Every number comes from the core's views (`netsView`,
// `netSlotView`, `toneRowView`, `tonePreview`); the actions go through the lazy nets group (`applyNets`, ADR 020).
// A card re-renders only when what it shows changes (the countdown text, as a raid card). A status line reads out a set,
// a net that is full and a haul — never the countdown.
import '../../i18n/areas/land.velykyi-luh.ts';
import { memo, useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { NETS, TONE_IDS, type ToneId } from '../../content/villages/velykyi-luh.ts';
import type { Big } from '../../core/big.ts';
import type { GameEvent } from '../../core/events.ts';
import {
  netSlotView,
  netsView,
  tonePreview,
  toneRowView,
  type NetSlotView,
  type NetsView,
  type ToneRowView,
} from '../../core/kray-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { applyNets } from '../../core/systems/village-mechanics/nets-actions.ts';
import { countdownShown, formatCountdown } from '../../i18n/index.ts';
import { sameView, useDispatchWith, useGame, useGameEvent } from '../hooks/useGame.ts';
import { useText, type Text } from '../hooks/useText.ts';
import skin from '../skin.module.css';
import { scrollerOf, scrollNearest } from '../scrollNearest.ts';
import { FrameArt } from './FrameArt.tsx';
import raids from './Raids.module.css';
import styles from './Nets.module.css';

const PERCENT = 100;
const MS_PER_SEC = 1000;
const TENTHS = 10;
/** The forecast's horizon: the longest тоня (`netsView` looks that far ahead). */
const LONGEST_TONE_SEC = Math.max(...NETS.tones.map((t) => t.durationSec));

/** A net's catch as shown: to a tenth (the core's catch is ∫ water over the тоня). */
const shownCatch = (c: number): number => Math.round(c * TENTHS) / TENTHS;
/** The catch hauled, as shown: whole fish, down — a step never reads as reached before it is. */
const shownTotal = (c: number): number => Math.floor(c);

/** The catch at which the step that opens `nets` nets (or the тоня of `fromStep`) comes; null if none does. */
const catchForNets = (nets: number): number | null => NETS.steps.find((s) => s.nets >= nets)?.fromCatch ?? null;
const catchForStep = (step: number): number | null => NETS.steps.find((s) => s.step === step)?.fromCatch ?? null;

const ducatsText = (text: Text, d: Big): string => text.t('ui.price.ducats', { value: text.short(d) });
const waterName = (text: Text, level: NetsView['water']): string => text.t(`water.${level}`);
const toneName = (text: Text, id: ToneId): string => text.t(`nets.tone.${id}`);

/** A slot as its card shows it: the core's view and the countdown and road share it reads (a set net), else null. */
interface SlotCard {
  readonly v: NetSlotView;
  readonly shown: number | null;
  readonly progress: number;
}

function slotCard(s: GameState, slot: number): SlotCard {
  const v = netSlotView(s, slot);
  if (v.kind !== 'set' || v.until === null || v.tone === null) return { v, shown: null, progress: 0 };
  const left = (v.until - s.time.lastSeen) / MS_PER_SEC;
  const duration = toneRowView(s, v.tone).durationSec;
  return { v, shown: countdownShown(left), progress: Math.min(1, Math.max(0, 1 - left / duration)) };
}

/** Whether a card would show the same: a set net by its countdown text, not by its every tick. */
const sameCard = (a: SlotCard, b: SlotCard): boolean => a.shown === b.shown && sameView(a.v, b.v);

/** The cards at the store's clock, reusing every card that shows the same (only a changed card's `memo` re-renders). */
function useSlotCards(): readonly SlotCard[] {
  const last = useRef<readonly SlotCard[]>([]);
  const select = useCallback((s: GameState): readonly SlotCard[] => {
    const prev = last.current;
    const next = Array.from({ length: NETS.maxNets }, (_, i): SlotCard => {
      const card = slotCard(s, i);
      const old = prev[i];
      return old && sameCard(old, card) ? old : card;
    });
    const out = next.length === prev.length && next.every((c, i) => c === prev[i]) ? prev : next;
    last.current = out;
    return out;
  }, []);
  return useGame(select, Object.is);
}

const selectView = (s: GameState): NetsView | null => netsView(s);
const sameNets = (a: NetsView | null, b: NetsView | null): boolean =>
  a === b || (a !== null && b !== null && sameView(a, b));
/** The forecast's «за 25 хвилин», at the countdown's steps (once a minute, then each second). */
const selectWaterIn = (s: GameState): number | null => {
  const at = netsView(s)?.waterNextAt ?? null;
  return at === null ? null : countdownShown((at - s.time.lastSeen) / MS_PER_SEC);
};

/** One тоня of a free net: its time, the preview of a set now («≈»), and «Поставити» (or why it is closed). */
function ToneRow({ slot, id, onOwnPress }: { slot: number; id: ToneId; onOwnPress: (b: HTMLElement) => void }) {
  const text = useText();
  const send = useDispatchWith();
  const noteId = useId();
  const row = useGame(
    useCallback((s: GameState): ToneRowView => toneRowView(s, id), [id]),
    sameView,
  );
  const preview = useGame(
    useCallback(
      (s: GameState) => {
        const p = tonePreview(s, id);
        return { catch: shownCatch(p.catch), ducats: p.ducats };
      },
      [id],
    ),
    sameView,
  );
  const name = toneName(text, id);
  const ducats = ducatsText(text, preview.ducats);
  const opensAt = row.open ? null : catchForStep(row.fromStep);
  return (
    <li className={styles.tone} data-tone={id}>
      <div className={styles.toneText}>
        <p className={raids.name}>{name}</p>
        {opensAt === null ? (
          <p className={raids.quiet}>{text.t('ui.nets.preview', { catch: text.num(preview.catch), ducats })}</p>
        ) : (
          <p id={noteId} className={raids.note}>
            {text.t('ui.nets.toneClosed', { value: text.num(opensAt) })}
          </p>
        )}
      </div>
      <button
        type="button"
        className={styles.set}
        disabled={opensAt !== null}
        aria-describedby={opensAt !== null ? noteId : undefined}
        aria-label={text.t('ui.nets.setLabel', { n: slot + 1, tone: name, catch: text.num(preview.catch), ducats })}
        onClick={(e) => {
          if (document.activeElement === e.currentTarget) onOwnPress(e.currentTarget);
          send((s, n) => applyNets(s, { type: 'setNets', slot, tone: id }, n));
        }}
      >
        {text.t('ui.nets.set')}
      </button>
    </li>
  );
}

interface CardProps {
  readonly card: SlotCard;
  readonly onOwnPress: (button: HTMLElement) => void;
  /** Lit for a moment after a nets quest (or the start beat's «До сітей») led here; `current` = aria-current. */
  readonly lit: boolean;
  readonly current: boolean;
}

const Card = memo(function Card({ card, onOwnPress, lit, current }: CardProps) {
  const { v } = card;
  const text = useText();
  const send = useDispatchWith();
  const titleId = useId();
  const tonesId = useId();
  const [choosing, setChoosing] = useState(false);
  // The choice belongs to a free net: once it is set, the тоні fold, so a net hauled back free starts closed again.
  if (choosing && v.kind !== 'idle') setChoosing(false);
  // The тоні open under the card: the whole card (with them) scrolls into the sheet's list — at half they fall below it.
  const cardRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = cardRef.current;
    const list = el && scrollerOf(el);
    if (choosing && el && list) scrollNearest(list, el);
  }, [choosing]);
  const n = v.slot + 1;
  const title = text.t('ui.nets.slot', { n });
  const fixed =
    v.catch !== null && v.ducats !== null
      ? text.t('ui.nets.fixed', { catch: text.num(shownCatch(v.catch)), ducats: ducatsText(text, v.ducats) })
      : '';

  let body;
  if (v.kind === 'idle' || v.kind === 'closed') {
    const opensAt = v.kind === 'closed' ? catchForNets(n) : null;
    body = (
      <>
        <div className={raids.text}>
          <p className={[raids.line, skin.dotList].join(' ')}>
            <span className={skin.dotRow}>
              <span id={titleId} className={[raids.name, skin.dotItem].join(' ')}>
                {title}
              </span>
              <span className={[raids.quiet, skin.dotItem].join(' ')}>
                <span className={skin.dotSep}> · </span>
                {opensAt !== null ? text.t('ui.nets.closed', { value: text.num(opensAt) }) : text.t('ui.nets.free')}
              </span>
            </span>
          </p>
        </div>
        {v.kind === 'idle' && (
          // A choice, nothing set yet: a raised wood control (ADR 014), as the squads' «Обрати похід».
          <button
            type="button"
            className={[raids.button, raids.second].join(' ')}
            aria-expanded={choosing}
            aria-controls={choosing ? tonesId : undefined}
            aria-label={choosing ? undefined : text.t('ui.nets.chooseLabel', { n })}
            onClick={() => {
              setChoosing((c) => !c);
            }}
          >
            {text.t(choosing ? 'ui.nets.hide' : 'ui.nets.choose')}
          </button>
        )}
        {v.kind === 'idle' && choosing && (
          <div className={styles.choice}>
            <ul id={tonesId} className={styles.tones} aria-label={text.t('ui.nets.tones', { n })}>
              {TONE_IDS.map((id) => (
                <ToneRow key={id} slot={v.slot} id={id} onOwnPress={onOwnPress} />
              ))}
            </ul>
            <p className={styles.honest}>{text.t('ui.nets.honest')}</p>
          </div>
        )}
      </>
    );
  } else if (v.kind === 'set') {
    const pct = Math.floor(card.progress * PERCENT);
    // A custom property is no CSSProperties key: React passes it through as is.
    const bar = { '--p': String(card.progress) } as CSSProperties;
    body = (
      <div className={raids.text}>
        <p className={raids.head}>
          <span id={titleId} className={raids.name}>
            {title}
          </span>
          <span className={raids.left}>
            {text.t('ui.nets.left', { time: formatCountdown(text.lang, card.shown ?? 0) })}
          </span>
        </p>
        {v.tone !== null && <p className={raids.where}>{toneName(text, v.tone)}</p>}
        <p className={raids.quiet}>{fixed}</p>
        <div
          className={raids.bar}
          role="progressbar"
          aria-label={text.t('ui.nets.water.bar')}
          aria-valuemin={0}
          aria-valuemax={PERCENT}
          aria-valuenow={pct}
          style={bar}
        >
          <span className={raids.fill} />
        </div>
      </div>
    );
  } else {
    body = (
      <>
        <div className={raids.text}>
          <p className={raids.head}>
            <span id={titleId} className={raids.name}>
              {title}
            </span>
          </p>
          {v.tone !== null && <p className={raids.where}>{toneName(text, v.tone)}</p>}
          <p className={raids.back}>{text.t('ui.nets.ready')}</p>
          <p className={raids.quiet}>{fixed}</p>
        </div>
        <div className={raids.actions}>
          <button
            type="button"
            className={raids.button}
            aria-label={text.t('ui.nets.haulLabel', {
              n,
              catch: text.num(shownCatch(v.catch ?? 0)),
              ducats: v.ducats === null ? '' : ducatsText(text, v.ducats),
            })}
            onClick={(e) => {
              if (document.activeElement === e.currentTarget) onOwnPress(e.currentTarget);
              send((s, now) => applyNets(s, { type: 'haulNets', slot: v.slot }, now));
            }}
          >
            {text.t('ui.nets.haul')}
          </button>
        </div>
      </>
    );
  }
  // The squads' card shapes (Raids.module.css): idle one line, a set net the running card, a full one the returned card.
  const shape = v.kind === 'set' ? 'running' : v.kind === 'ready' ? 'returned' : 'idle';
  return (
    <li
      ref={cardRef}
      className={[raids.card, styles.card, lit ? raids.lit : ''].join(' ')}
      data-slot={shape}
      data-net={v.kind}
      data-choosing={choosing && v.kind === 'idle' ? '' : undefined}
      data-target={`net.${String(v.slot)}`}
      tabIndex={-1}
      aria-labelledby={titleId}
      aria-current={current ? 'true' : undefined}
    >
      {v.kind === 'ready' ? <FrameArt id="card" key="card" /> : <FrameArt id="board" key="board" />}
      {body}
    </li>
  );
});

/** The read-out of a set, a net that came back full and a haul — each once, when it happens. */
function useNetsNews(): { readonly id: number; readonly text: string } | null {
  const text = useText();
  const [said, setSaid] = useState<{ readonly id: number; readonly text: string } | null>(null);
  useGameEvent(
    useCallback(
      (e: GameEvent) => {
        let line: string | null = null;
        if (e.type === 'NetsSet') line = text.t('ui.nets.saidSet', { n: e.slot + 1, tone: toneName(text, e.tone) });
        if (e.type === 'NetsReady') line = text.t('ui.nets.saidReady', { n: e.slot + 1 });
        if (e.type === 'NetsHauled')
          line = text.t('ui.nets.saidHauled', {
            catch: text.num(shownCatch(e.catch)),
            ducats: ducatsText(text, e.ducats),
          });
        if (line !== null) {
          const said = line;
          setSaid((p) => ({ id: (p?.id ?? 0) + 1, text: said }));
        }
      },
      [text],
    ),
  );
  return said;
}

export interface NetsBlockProps {
  /** The slot whose card a quest tap (or «До сітей») lit and the one that is current (aria-current); null: none. */
  readonly lit?: number | null;
  readonly current?: number | null;
}

export function NetsBlock({ lit = null, current = null }: NetsBlockProps) {
  const text = useText();
  const headingId = useId();
  const ref = useRef<HTMLElement>(null);
  const view = useGame(selectView, sameNets);
  const waterIn = useGame(selectWaterIn);
  const cards = useSlotCards();
  const said = useNetsNews();

  // The player's own press took its focused button away (a set, a haul): the focus stays in the block, no scroll.
  const refocus = useRef(false);
  const onOwnPress = useCallback(() => {
    refocus.current = true;
  }, []);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body || !active.isConnected) ref.current?.focus({ preventScroll: true });
  }, [cards]);

  // Not a land of the nets (a state replaced under a mounted slot): nothing to show.
  if (view === null) return null;
  const next = view.nextStepAt;
  return (
    <section
      ref={ref}
      className={[raids.block, styles.block].join(' ')}
      aria-labelledby={headingId}
      tabIndex={-1}
      data-nets=""
    >
      <div className={raids.top}>
        <h2 id={headingId} className={raids.heading}>
          {text.t('ui.nets.title')}
        </h2>
        <span className={styles.total}>
          {text.t('ui.nets.catch', { value: text.num(shownTotal(view.catchTotal)), goal: text.num(view.goal) })}
        </span>
      </div>
      <p className={[styles.water, skin.dotList].join(' ')} data-water={view.water}>
        <span className={skin.dotRow}>
          <span className={[styles.level, skin.dotItem].join(' ')}>
            {text.t('ui.nets.water', { level: waterName(text, view.water) })}
          </span>
          <span className={[styles.ahead, skin.dotItem].join(' ')}>
            <span className={skin.dotSep}> · </span>
            {view.waterNext !== null && waterIn !== null
              ? text.t('ui.nets.waterNext', {
                  time: formatCountdown(text.lang, waterIn),
                  level: waterName(text, view.waterNext),
                })
              : text.t('ui.nets.waterHolds', { time: text.dur(LONGEST_TONE_SEC) })}
          </span>
        </span>
      </p>
      {next !== null && (
        <p className={styles.next}>{text.t(`ui.nets.next.${String(view.step + 1)}`, { value: text.num(next) })}</p>
      )}
      <ul className={raids.cards} aria-label={text.t('ui.nets.title')}>
        {cards.map((c) => (
          <Card key={c.v.slot} card={c} onOwnPress={onOwnPress} lit={c.v.slot === lit} current={c.v.slot === current} />
        ))}
      </ul>
      <p className={raids.said} role="status">
        {said && <span key={said.id}>{said.text}</span>}
      </p>
    </section>
  );
}
