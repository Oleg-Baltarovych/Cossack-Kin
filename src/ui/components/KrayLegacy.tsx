// «Родове дерево» and «Землі роду» on the «Край» tab (plan M5-16; SPEC §3.6 «Модель M5»; Q5, Q7, Q8), in the tab's
// lazy chunk. The tree: four nodes, no prerequisites, all shown — each a card as a culture node's (UI-14): its rank,
// its effect «зараз → після» with the absolute number, the flavour line and «Вивчити» across the card for regalia, with
// the reason it is off on it; «Господар» carries its switch (`settings.autoBuy`, Q5) once learned. The lands: each
// bloomed land of the kin, their share of the income, and the glory tribute «≈ N слави · стеля через …» with one
// «Забрати» for the pool (a pool of all the lands, Q7). «Подивитися» (Q8) comes with M5-19. Every number is a core view's
// (`legacyRowView`, `landsView`, `tributeView`); the actions go through the lazy group's reducer (ADR 020).
import '../../i18n/areas/culture.ts';
import '../../i18n/areas/prestige.ts';
import { useCallback, useEffect, useId, useRef } from 'react';
import { LEGACY_NODE_IDS, type LegacyNodeId } from '../../content/legacy-tree.ts';
import {
  landRowView,
  landsView,
  legacyRowView,
  tributeView,
  type LandRowView,
  type LegacyRowView,
} from '../../core/kray-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { applyPrestige } from '../../core/systems/prestige.ts';
import { KRAY_TRIBUTE_BIT, tabMarks } from '../../core/tab-selectors.ts';
import { changeLineParts, type ChangeParts } from '../effectText.ts';
import { sameView, useAct, useDispatchWith, useGame } from '../hooks/useGame.ts';
import { useHop } from '../hooks/useHop.ts';
import { useText, type Text } from '../hooks/useText.ts';
import skin from '../skin.module.css';
import { AmountParts, EffectAmount, EffectLine, Reason } from './EffectLine.tsx';
import { Icon } from './Icon.tsx';
import { SectionHeading } from './Rushnyk.tsx';
import culture from './Culture.module.css';
import styles from './Kray.module.css';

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
      const every = (sec: number | null) => (sec === null ? t('kray.legacy.autoBuy.never') : text.dur(sec));
      return changeLineParts(
        text,
        'kray.legacy.amount.autoBuy',
        {},
        every(r.now),
        r.rank === r.maxRank ? null : every(r.after),
      );
    }
  }
}

/** «Слава роду»: the culture card's own two parts — the share line, its delta green, then the income per second. */
function GloryAmount({ text, r }: { readonly text: Text; readonly r: LegacyRowView }) {
  if (r.unit !== 'ducatsPerSec') return null;
  return (
    <>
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
      <EffectAmount text={text} amount={{ unit: 'ducatsPerSec', now: r.now, after: r.after }} />
    </>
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
      <p id={noteId} className={styles.desc}>
        {t('kray.legacy.switchNote')}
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
  // A press that turned the button off (the max, or the regalia spent) would drop focus to the page: to the card.
  useEffect(() => {
    if (disabled && pressed.current) card.current?.focus();
    pressed.current = false;
  }, [disabled]);
  const name = t(r.nameKey);
  const top = r.blocked === 'max';
  const price = r.price === null ? null : t('kray.legacy.price', { count: r.price });
  const own = ownAmount(text, r);
  return (
    <li ref={card} className={styles.node} tabIndex={-1} aria-labelledby={nameId} data-legacy={id}>
      <div className={culture.head}>
        <p id={nameId} className={culture.name}>
          {name}
        </p>
        <p className={culture.level}>{t('ui.node.rankLong', { rank: r.rank, max: r.maxRank })}</p>
      </div>
      <p className={styles.effect}>{own === null ? <GloryAmount text={text} r={r} /> : <AmountParts parts={own} />}</p>
      <p className={culture.fact}>{t(r.textKey)}</p>
      {id === 'steward' && r.rank > 0 && <StewardSwitch />}
      <button
        ref={hop}
        type="button"
        className={[culture.buy, culture.learn].join(' ')}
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
        <span className={culture.learnMain}>
          <span>{top ? t('ui.node.buttonTop') : t('ui.node.button')}</span>
          {price !== null && <span className={culture.price}>{price}</span>}
        </span>
        {r.blocked !== null && (
          <span id={noteId} className={culture.why}>
            {/* Regalia short is quiet, as glory on a culture node (M4-16a review); the top rank keeps its mark. */}
            <Reason
              icon={top ? 'milestone' : null}
              words={t(top ? 'ui.node.block.max' : 'kray.legacy.block.regalia')}
            />
          </span>
        )}
      </button>
    </li>
  );
}

export function LegacyTree() {
  const { t } = useText();
  const regalia = useGame((s) => s.currencies.regalia);
  return (
    <section className={styles.card} aria-labelledby="kray-legacy">
      <SectionHeading id="kray-legacy" className={styles.heading}>
        {t('kray.legacy.title')}
      </SectionHeading>
      <p className={styles.desc}>{t('kray.legacy.intro')}</p>
      <p className={styles.regalia} data-zero={regalia === 0 ? '' : undefined}>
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

const sameLand = (a: LandRowView | null, b: LandRowView | null): boolean =>
  a === null || b === null ? a === b : sameView(a, b);

function LandRow({ index }: { readonly index: number }) {
  const { t } = useText();
  const select = useCallback((s: GameState) => landRowView(s, index), [index]);
  const r = useGame(select, sameLand);
  if (r === null) return null;
  // «Подивитися» (Q8) joins the row with M5-19; until then the row only names the land.
  return (
    <li className={culture.name} data-land={r.id}>
      {t('kray.land.heading', { name: t(r.nameKey), n: r.number })}
    </li>
  );
}

/** The tribute pool now — per tick, so it subscribes alone (the block stays tick-stable). */
function Tribute({ blocked }: { readonly blocked: 'notReady' | null }) {
  const text = useText();
  const { t } = text;
  const glorySelect = useCallback((s: GameState) => text.num(tributeView(s).tribute), [text]);
  const glory = useGame(glorySelect);
  const capSelect = useCallback(
    (s: GameState): string => {
      const sec = tributeView(s).toCapSec;
      return sec === null || sec <= 0 ? t('kray.lands.atCap') : t('kray.lands.toCap', { time: text.dur(sec) });
    },
    [t, text],
  );
  const cap = useGame(capSelect);
  // The one hop when the pool has piled up for the tab's dot (an hour, `tabMarks`) — not on every tick after a claim.
  const piled = useGame((s) => (tabMarks(s, false).krayWhy & KRAY_TRIBUTE_BIT) !== 0);
  const hop = useHop<HTMLButtonElement>(piled && blocked === null, null);
  const send = useDispatchWith();
  const noteId = useId();
  const can = blocked === null;
  return (
    <div className={styles.group}>
      <h3 className={styles.sub}>{t('kray.lands.tribute')}</h3>
      <p className={[styles.flow, skin.dotList].join(' ')}>
        <span className={skin.dotRow}>
          <span className={[skin.dotItem, styles.item, styles.gain].join(' ')}>
            <Icon id="glory" />
            {t('kray.lands.glory', { value: glory })}
          </span>
          <span className={[skin.dotItem, styles.item, styles.meta].join(' ')}>
            <span className={skin.dotSep}> · </span>
            {cap}
          </span>
        </span>
      </p>
      <div className={styles.foot}>
        {!can && (
          <p id={noteId} className={styles.note}>
            <span>{t('kray.lands.notReady')}</span>
          </p>
        )}
        <button
          ref={hop}
          type="button"
          className={styles.move}
          disabled={!can}
          aria-label={t('kray.lands.claimLabel', { value: glory })}
          aria-describedby={can ? undefined : noteId}
          data-claim=""
          onClick={() => {
            send((s, now) => applyPrestige(s, { type: 'claimTribute' }, now));
          }}
        >
          {t('kray.lands.claim')}
        </button>
      </div>
    </div>
  );
}

export function LandsOfKin() {
  const text = useText();
  const { t } = text;
  const v = useGame(landsView, sameView);
  return (
    <section className={styles.card} aria-labelledby="kray-lands">
      <SectionHeading id="kray-lands" className={styles.heading}>
        {t('kray.lands.title')}
      </SectionHeading>
      {v.blocked === 'locked' ? (
        <p className={styles.desc}>{t('kray.lands.empty')}</p>
      ) : (
        <>
          <ul className={styles.lands}>
            {Array.from({ length: v.count }, (_, i) => (
              <LandRow key={i} index={i} />
            ))}
          </ul>
          <p className={styles.meta}>{t('kray.lands.income', { value: text.num(v.incomePercent) })}</p>
          <Tribute blocked={v.blocked} />
        </>
      )}
    </section>
  );
}
