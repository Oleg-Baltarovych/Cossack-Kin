// «Родове дерево» and «Землі роду» on the «Край» tab (plan M5-16; SPEC §3.6 «Модель M5»; Q5, Q7, Q8), in the tab's
// lazy chunk. The tree: four nodes, no prerequisites, all shown — each a card as a culture node's (UI-14): its rank,
// its effect «зараз → після» with the absolute number, the flavour line and a compact «Вивчити» for regalia on the
// right, the reason it is off on its left. Not solid gold (M5-16 review): several nodes can be bought at once, so an
// affordable one is a wood control in a gold rim — solid gold stays for the one claim of a view. «Господар» carries its
// switch (`settings.autoBuy`, Q5) once learned. The lands: each bloomed land of the kin, their share of the income, and
// the glory tribute «≈ N слави», «стеля через …» under it, «Забрати» beside it (one for the pool of all the lands, Q7);
// with no land the land card says what one is (Kray.tsx); «Подивитися» (Q8, M5-19) opens a land's view. Every number is a core view's
// (`legacyRowView`, `landsView`, `tributeView`); the actions go through the lazy group's reducer (ADR 020).
import '../../i18n/areas/culture.ts';
import '../../i18n/areas/prestige.ts';
import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import type { VillageId } from '../../content/lands.ts';
import { LEGACY_NODE_IDS, type LegacyNodeId } from '../../content/legacy-tree.ts';
import {
  landRowView,
  landsView,
  legacyAffordable,
  legacyRowView,
  tributeView,
  type LandRowView,
  type LegacyRowView,
} from '../../core/kray-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { applyPrestige } from '../../core/systems/prestige.ts';
import { KRAY_TRIBUTE_BIT, tabMarks } from '../../core/tab-selectors.ts';
import { amountLineParts, changeLineParts, type ChangeParts } from '../effectText.ts';
import { formatCountdown } from '../../i18n/index.ts';
import { sameView, useAct, useDispatchWith, useGame } from '../hooks/useGame.ts';
import { useHop } from '../hooks/useHop.ts';
import { LandViewContext } from '../landView.ts';
import { useText, type Text } from '../hooks/useText.ts';
import skin from '../skin.module.css';
import { AmountParts, EffectLine } from './EffectLine.tsx';
import { Icon } from './Icon.tsx';
import { SectionHeading } from './Rushnyk.tsx';
import culture from './Culture.module.css';
import styles from './Kray.module.css';

const MIN_SEC = 60;

/** A row's absolute «now → after» for the nodes whose amount has no shared `ui.amount` line. */
function ownAmount(text: Text, r: LegacyRowView): ChangeParts | null {
  const { t } = text;
  switch (r.unit) {
    case 'ducatsPerSec':
      return null;
    case 'offlineCapSec':
      return changeLineParts(
        text,
        'kray.legacy.amount.offlineCap',
        {},
        text.dur(r.now),
        r.after === null ? null : text.dur(r.after),
      );
    case 'startDucats': {
      const money = (v: NonNullable<typeof r.after>) => t('ui.price.ducats', { value: text.short(v) });
      return changeLineParts(
        text,
        'kray.legacy.amount.startDucats',
        { land: t(`village.${r.land}.name`) },
        money(r.now),
        r.after === null ? null : money(r.after),
      );
    }
    case 'autoBuySec': {
      // Under a minute in seconds («30 секунд»): `dur` drops seconds and read «0 хвилин» (M5-16 review).
      const every = (sec: number | null) =>
        sec === null ? t('kray.legacy.autoBuy.never') : sec < MIN_SEC ? formatCountdown(text.lang, sec) : text.dur(sec);
      return changeLineParts(
        text,
        'kray.legacy.amount.autoBuy',
        {},
        every(r.now),
        r.after === null ? null : every(r.after),
      );
    }
  }
}

/**
 * «Слава роду»: the culture card's two parts — the share line, its delta green, then the income per second — joined by
 * the skin's dot list (no lone « · » at a line end); the income only while the land earns (the view's null).
 */
function GloryAmount({ text, r }: { readonly text: Text; readonly r: LegacyRowView }) {
  if (r.unit !== 'ducatsPerSec') return null;
  const item = [skin.dotItem, styles.item].join(' ');
  return (
    <span className={skin.dotRow}>
      <span className={item}>
        <EffectLine
          text={text}
          effect={{
            kind: 'income',
            key: 'effect.income',
            unit: 'percent',
            now: r.percentNow,
            after: r.percentAfter,
            amount: null,
          }}
        />
      </span>
      {r.now !== null && (
        <span className={item}>
          <span className={skin.dotSep}> · </span>
          <AmountParts parts={amountLineParts(text, { unit: 'ducatsPerSec', now: r.now, after: r.after })} />
        </span>
      )}
    </span>
  );
}

/** «Господар» on or off (`settings.autoBuy`, Q5): a switch with its state in words, never colour alone. */
function StewardSwitch() {
  const { t } = useText();
  const act = useAct();
  const on = useGame((s) => s.settings.autoBuy);
  const labelId = useId();
  const noteId = useId();
  return (
    <div className={styles.switchRow}>
      <div className={styles.switchLine}>
        <span id={labelId} className={culture.name}>
          {t('kray.legacy.switch')}
        </span>
        <button
          type="button"
          role="switch"
          className={styles.switch}
          aria-checked={on}
          aria-labelledby={labelId}
          aria-describedby={noteId}
          onClick={() => {
            act({ type: 'setSettings', autoBuy: !on });
          }}
        >
          {t(on ? 'kray.legacy.on' : 'kray.legacy.off')}
        </button>
      </div>
      {/* The hint follows the switch: off, how it comes back (M5-16 review). */}
      <p id={noteId} className={styles.desc}>
        {t(on ? 'kray.legacy.switchNote' : 'kray.legacy.switchNoteOff')}
      </p>
    </div>
  );
}

function LegacyNode({ id }: { readonly id: LegacyNodeId }) {
  const text = useText();
  const { t } = text;
  const select = useCallback((s: GameState) => legacyRowView(s, id), [id]);
  const r = useGame(select, sameView);
  const send = useDispatchWith();
  const nameId = useId();
  const noteId = useId();
  const disabled = r.blocked !== null;
  const hop = useHop<HTMLButtonElement>(!disabled, id);
  const card = useRef<HTMLLIElement>(null);
  const pressed = useRef(false);
  // A press that turned this button off (the max, or the regalia spent) would drop focus to the page: to the card —
  // only when the focus was here (a press elsewhere that made this node too dear keeps its own focus). The flag lives
  // for the one render the press brings (the rank moves the view).
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    const at = document.activeElement;
    if (disabled && (at === null || at === document.body || card.current?.contains(at))) card.current?.focus();
  }, [r, disabled]);
  const name = t(r.nameKey);
  const top = r.blocked === 'max';
  const price = r.price === null ? null : t('kray.legacy.price', { count: r.price });
  const own = ownAmount(text, r);
  return (
    <li ref={card} className={styles.node} tabIndex={-1} aria-labelledby={nameId} data-legacy={id}>
      {/* The rank keeps the title's line; the title wraps (M5-16 review). */}
      <div className={styles.nodeHead}>
        <p id={nameId} className={[culture.name, styles.nodeName].join(' ')}>
          {name}
        </p>
        <p className={culture.level}>{t('ui.node.rankLong', { rank: r.rank, max: r.maxRank })}</p>
      </div>
      <p className={[styles.effect, styles.flow, skin.dotList].join(' ')}>
        {own === null ? <GloryAmount text={text} r={r} /> : <AmountParts parts={own} />}
      </p>
      <p className={culture.fact}>{t(r.textKey)}</p>
      {id === 'steward' && r.rank > 0 && <StewardSwitch />}
      <div className={styles.foot}>
        {disabled && (
          <p id={noteId} className={styles.note}>
            {/* Regalia short is quiet, as glory on a culture node (M4-16a review); the top rank keeps its mark. */}
            {top && <Icon id="milestone" />}
            <span>{t(top ? 'ui.node.block.max' : 'kray.legacy.block.regalia')}</span>
          </p>
        )}
        <button
          ref={hop}
          type="button"
          className={styles.learn}
          disabled={disabled}
          aria-label={
            top || price === null
              ? t('ui.node.buyTop', { name })
              : t('kray.legacy.buy', { name, rank: r.rank + 1, price })
          }
          aria-describedby={disabled ? noteId : undefined}
          onClick={() => {
            pressed.current = true;
            send((s, now) => applyPrestige(s, { type: 'buyLegacy', id }, now));
          }}
        >
          <span>{top ? t('ui.node.buttonTop') : t('ui.node.button')}</span>
          {price !== null && <span>{price}</span>}
        </button>
      </div>
    </li>
  );
}

export function LegacyTree() {
  const { t } = useText();
  const regalia = useGame((s) => s.currencies.regalia);
  // The gain tone only while a rank can be bought now (M5-16 review): regalia that buy nothing read muted.
  const can = useGame(legacyAffordable);
  return (
    <section className={styles.card} aria-labelledby="kray-legacy">
      <SectionHeading id="kray-legacy" className={styles.heading}>
        {t('kray.legacy.title')}
      </SectionHeading>
      <p className={styles.desc}>{t('kray.legacy.intro')}</p>
      <p className={[styles.regalia, styles.regaliaLine].join(' ')} data-zero={can ? undefined : ''}>
        {t('kray.legacy.regalia', { count: regalia })}
      </p>
      <ul className={styles.nodes}>
        {LEGACY_NODE_IDS.map((id) => (
          <LegacyNode key={id} id={id} />
        ))}
      </ul>
    </section>
  );
}

const selectLand = (s: GameState): VillageId => s.village.id;

const sameLand = (a: LandRowView | null, b: LandRowView | null): boolean =>
  a === null || b === null ? a === b : sameView(a, b);

function LandRow({ index }: { readonly index: number }) {
  const { t } = useText();
  const view = useContext(LandViewContext);
  const from = useGame(selectLand);
  const select = useCallback((s: GameState) => landRowView(s, index), [index]);
  const r = useGame(select, sameLand);
  if (r === null) return null;
  const name = t('kray.land.heading', { name: t(r.nameKey), n: r.number });
  // «Подивитися» (Q8, M5-19): the land's world as it stood at its Bloom — a lead, so a raised wood control, not gold.
  return (
    <li className={styles.landRow} data-land={r.id}>
      <span className={culture.name}>{name}</span>
      <button
        type="button"
        className={styles.lead}
        aria-label={t('kray.lands.viewLabel', { name })}
        onClick={(e) => {
          view?.({ land: r.id, opener: e.currentTarget, from });
        }}
      >
        {t('kray.lands.view')}
      </button>
    </li>
  );
}

interface TributeLine {
  readonly glory: string;
  readonly zero: boolean;
  readonly cap: string;
}

/** The tribute pool now — per tick, so it subscribes alone (the block stays tick-stable); one `tributeView` a tick. */
function Tribute({ blocked }: { readonly blocked: 'notReady' | null }) {
  const text = useText();
  const { t } = text;
  const select = useCallback(
    (s: GameState): TributeLine => {
      const v = tributeView(s);
      const sec = v.toCapSec;
      return {
        glory: text.num(v.tribute),
        zero: v.tribute.isZero(),
        cap: sec === null || sec <= 0 ? t('kray.lands.atCap') : t('kray.lands.toCap', { time: text.dur(sec) }),
      };
    },
    [t, text],
  );
  const line = useGame(select, sameView);
  // The one hop when the pool has piled up for the tab's dot (an hour, `tabMarks`) — not on every tick after a claim.
  const piled = useGame((s) => (tabMarks(s, false).krayWhy & KRAY_TRIBUTE_BIT) !== 0);
  const hop = useHop<HTMLButtonElement>(piled && blocked === null, null);
  const send = useDispatchWith();
  const noteId = useId();
  const [news, setNews] = useState('');
  const can = blocked === null;
  return (
    <div className={styles.group}>
      <h3 className={styles.sub}>{t('kray.lands.tribute')}</h3>
      {/* The amount on the left, «Забрати» beside it (the quest bar's shape); the cap — or, while the pool is gathering,
          the reason the button is off — muted under the amount, in the same row (M5-16 review). */}
      <div className={styles.claimRow}>
        <div className={styles.claimText}>
          <p className={styles.gain}>
            <Icon id="glory" />
            {t(line.zero ? 'kray.lands.gloryZero' : 'kray.lands.glory', { value: line.glory })}
          </p>
          <p id={noteId} className={styles.meta}>
            {can ? line.cap : t('kray.lands.notReady')}
          </p>
        </div>
        <button
          ref={hop}
          type="button"
          className={styles.move}
          disabled={!can}
          aria-label={t('kray.lands.claimLabel', { value: line.glory })}
          aria-describedby={can ? undefined : noteId}
          data-claim=""
          onClick={() => {
            const events = send((s, now) => applyPrestige(s, { type: 'claimTribute' }, now));
            const paid = events.find((e) => e.type === 'TributeClaimed');
            if (paid?.type === 'TributeClaimed') setNews(t('kray.lands.claimed', { value: text.num(paid.glory) }));
          }}
        >
          {t('kray.lands.claim')}
        </button>
      </div>
      <p role="status" className={styles.status}>
        {news}
      </p>
    </div>
  );
}

/** The lands of the kin; nothing with none (the land card then says what a land of the kin is, M5-16 review). */
export function LandsOfKin() {
  const text = useText();
  const { t } = text;
  const v = useGame(landsView, sameView);
  if (v.blocked === 'locked') return null;
  return (
    <section className={styles.card} aria-labelledby="kray-lands">
      <SectionHeading id="kray-lands" className={styles.heading}>
        {t('kray.lands.title')}
      </SectionHeading>
      <ul className={styles.lands}>
        {Array.from({ length: v.count }, (_, i) => (
          <LandRow key={i} index={i} />
        ))}
      </ul>
      <p className={styles.meta}>{t('kray.lands.income', { value: text.num(v.incomePercent) })}</p>
      <Tribute blocked={v.blocked} />
    </section>
  );
}
