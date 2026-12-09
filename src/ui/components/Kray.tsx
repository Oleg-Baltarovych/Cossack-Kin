// The «Край» tab (plan M5-15; SPEC §6.1 «Край у M5», §3.6; plan §0.1 П1–П3): a lazy chunk, like «Культура». Top
// down: the land card (name, era, passive, mechanic), the Bloom's three conditions as progress bars (the lowest
// building and a way to its row — no dead wall, П3), the resettle card — «+N клейнодів зараз · наступний за X · ≈ час»
// (П1), the formula in words, the start purse («Скриня предків»), «Залишиться / Почнеться заново» from `RESETTLE` (П2)
// and «Переселитися», gold only when it can be pressed — and one confirmation window with the same summary. Every
// number is a core view's (`core/kray-selectors.ts`, lazy); the move is the lazy group's own reducer (ADR 020). Under
// the move: the legacy tree and the lands of the kin (M5-16, `KrayLegacy.tsx`).
import '../../i18n/areas/prestige.ts';
import { useCallback, useEffect, useId, useState, type CSSProperties } from 'react';
import {
  krayTarget,
  krayView,
  legacyRowView,
  resettleNext,
  resettleView,
  RESETTLE_LINES,
  type KrayView,
  type ResettleSide,
} from '../../core/kray-selectors.ts';
import { AFFORD } from '../../content/hints.ts';
import type { QuestTarget } from '../../core/selectors.ts';
import type { GameState } from '../../core/state.ts';
import { applyPrestige } from '../../core/systems/prestige.ts';
import { formatShortDuration } from '../../i18n/index.ts';
import { loadLandStrings } from '../../i18n/lands.ts';
import { sameView, useDispatchWith, useGame, useGameReader } from '../hooks/useGame.ts';
import { useHop } from '../hooks/useHop.ts';
import { useText, type Text } from '../hooks/useText.ts';
import skin from '../skin.module.css';
import { INTERNAL, RESETTLE_ROW_KEYS } from '../resettleRows.ts';
import { ConfirmWindow } from './ConfirmWindow.tsx';
import { Icon } from './Icon.tsx';
import { LandsOfKin, LegacyTree } from './KrayLegacy.tsx';
import { SectionHeading } from './Rushnyk.tsx';
import styles from './Kray.module.css';

export interface KrayTabProps {
  /** The Bloom's way to its lowest building: the sheet lights its row (Panel, as a quest's target). */
  readonly onTarget: (target: QuestTarget) => void;
}

const landName = (text: Text, id: string): string => text.t(`village.${id}.name`);

function LandCard({ v }: { readonly v: KrayView }) {
  const text = useText();
  const { t } = text;
  const p = v.passive;
  // No land of the kin yet: what one is, under the heading — no card of its own (M5-16 review).
  const noLands = useGame((s) => s.completedVillages.length === 0);
  const passive =
    p.kind === 'buildingMult'
      ? t('kray.land.passive.buildingMult', { building: t(`building.${p.building}.name`), mult: text.num(p.mult) })
      : t('kray.land.passive.offline', { mult: text.num(p.offlineMult), time: text.dur(p.offlineCapSec) });
  return (
    // Last and compact (art-director A3/A5): the name and the number on one line, the two facts, the era's prose.
    <section className={styles.card} aria-labelledby="kray-land">
      <SectionHeading id="kray-land" className={styles.heading}>
        {t('kray.land.heading', { name: t(v.nameKey), n: v.number })}
      </SectionHeading>
      {noLands && <p className={styles.desc}>{t('kray.lands.empty')}</p>}
      <dl className={styles.facts}>
        <div>
          <dt>{t('kray.land.passive')}</dt>
          <dd>{passive}</dd>
        </div>
        <div>
          <dt>{t('kray.land.mechanic')}</dt>
          <dd>{t(`kray.land.mechanic.${v.mechanic}`)}</dd>
        </div>
      </dl>
      <p className={styles.desc}>{t(`kray.land.era.${v.land}`)}</p>
    </section>
  );
}

/** One Bloom condition: its words, a bar (`role=progressbar`, the numbers as its value) and what is still short. */
function Condition({
  label,
  have,
  need,
  met,
  detail,
  hint,
}: {
  readonly label: string;
  readonly have: number;
  readonly need: number;
  readonly met: boolean;
  /** The lowest building and its level, or the count (null once met). */
  readonly detail: string;
  /** How the condition moves, when no lead goes to it (the land's own goal: storms, catch). */
  readonly hint?: string;
}) {
  const { t } = useText();
  const now = Math.min(have, need);
  return (
    <li className={styles.condition} data-met={met || undefined}>
      <p className={styles.label}>{label}</p>
      <div
        className={styles.bar}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={need}
        aria-valuenow={now}
        aria-valuetext={met ? t('kray.bloom.done') : detail}
        // A custom property: React's style type has no `--*` keys, so the object is cast (the value is a plain string).
        style={{ '--p': String(need > 0 ? now / need : 1) } as CSSProperties}
      >
        <span className={styles.fill} />
      </div>
      {met ? (
        <p className={styles.done}>
          <Icon id="milestone" />
          <span>{t('kray.bloom.done')}</span>
        </p>
      ) : (
        <>
          <p className={styles.meta}>{detail}</p>
          {hint !== undefined && <p className={styles.desc}>{hint}</p>}
        </>
      )}
    </li>
  );
}

function Bloom({ v, onTarget }: { readonly v: KrayView; readonly onTarget: KrayTabProps['onTarget'] }) {
  const { t } = useText();
  const read = useGameReader();
  const g = v.goal;
  const goalHave = Math.floor(v.goalHave);
  const goalNeed = g.kind === 'storms' ? g.storms : g.n;
  const lowest = (nameKey: string, level: number, need: number): string =>
    t('kray.bloom.lowest', { name: t(nameKey), level, need });
  return (
    <section className={styles.card} aria-labelledby="kray-bloom">
      <SectionHeading as="h2" id="kray-bloom" className={styles.heading} first>
        {t('kray.bloom.title')}
      </SectionHeading>
      <p className={styles.desc}>{t(v.reached ? 'kray.bloom.reached' : 'kray.bloom.intro')}</p>
      <ul className={styles.conditions}>
        <Condition
          label={t('kray.bloom.farm', { need: v.farmNeed })}
          have={v.farmLowestLevel}
          need={v.farmNeed}
          met={v.farmMet}
          detail={lowest(v.farmLowestNameKey, v.farmLowestLevel, v.farmNeed)}
        />
        <Condition
          label={t('kray.bloom.sich', { need: v.sichNeed })}
          have={v.sichLowestLevel}
          need={v.sichNeed}
          met={v.sichMet}
          detail={lowest(v.sichLowestNameKey, v.sichLowestLevel, v.sichNeed)}
        />
        <Condition
          label={g.kind === 'storms' ? t('kray.bloom.storms', { level: g.windmillLevel }) : t('kray.bloom.catch')}
          have={goalHave}
          need={goalNeed}
          met={v.goalMet}
          detail={t('kray.bloom.of', { have: goalHave, need: goalNeed })}
          hint={
            g.kind === 'storms' ? t('kray.bloom.hint.storms', { level: g.windmillLevel }) : t('kray.bloom.hint.catch')
          }
        />
      </ul>
      {!(v.farmMet && v.sichMet) && (
        <button
          type="button"
          className={styles.lead}
          onClick={() => {
            const target = krayTarget(read());
            if (target) onTarget(target);
          }}
        >
          {t('kray.bloom.go')}
        </button>
      )}
    </section>
  );
}

/** «Наступний клейнод — ще за X · ≈ час» (П1): per tick, so it subscribes alone and the card stays tick-stable. */
function NextRegalia() {
  const text = useText();
  const { t, short, lang } = text;
  const select = useCallback(
    (s: GameState): string | null => {
      const n = resettleNext(s);
      if (n.nextShort === null) return null;
      const value = t('ui.price.ducats', { value: short(n.nextShort) });
      return n.nextInSec === null
        ? t('kray.move.next', { value })
        : t('kray.move.nextIn', {
            value,
            time:
              n.nextInSec < AFFORD.roundSec
                ? t('ui.hint.affordUnder')
                : t('ui.hint.affordApprox', { duration: formatShortDuration(lang, n.nextInSec) }),
          });
    },
    [t, short, lang],
  );
  const line = useGame(select);
  return line === null ? null : <p className={styles.meta}>{line}</p>;
}

/** The start purse a move gives (the «Скриня предків» line; with no next land, this land's — M5-09 input (c)). */
function chestLine(text: Text, s: GameState): string {
  const row = legacyRowView(s, 'chest');
  if (row.unit !== 'startDucats') return '';
  const value = text.t('ui.price.ducats', { value: text.short(row.now) });
  const here = row.land === s.village.id;
  return text.t(here ? 'legacy.chest.here' : 'legacy.chest.next', { land: landName(text, row.land), value });
}

interface Lines {
  readonly side: ResettleSide;
  readonly key: string;
}

const LINES: readonly Lines[] = RESETTLE_LINES.flatMap((l) => {
  const key = RESETTLE_ROW_KEYS[l.field];
  return key === INTERNAL ? [] : [{ side: l.side, key }];
});

const STAYS = LINES.filter((l) => l.side !== 'resets');
const RESETS = LINES.filter((l) => l.side === 'resets');

const CREDITED = LINES.filter((l) => l.side === 'credited');

/**
 * «Почнеться заново / Залишиться» (П2), on the card and in the window alike (art-director M5-15): what starts anew first
 * — the loss the player confirms — then what stays, each a flow of names joined by dots (skin `dotList`: a wrapped line
 * never starts or ends with a dot); the rows paid out before the move («credited») in one quiet line under them.
 */
function Summary() {
  const { t, lang } = useText();
  const group = (title: string, side: string, lines: readonly Lines[]) => (
    <div className={styles.group}>
      <h3 className={styles.sub}>{title}</h3>
      <p className={[styles.flow, skin.dotList].join(' ')} data-side={side}>
        <span className={skin.dotRow}>
          {lines.map((l, i) => (
            <span key={l.key} className={[skin.dotItem, styles.item].join(' ')}>
              {i > 0 && <span className={skin.dotSep}> · </span>}
              {t(l.key)}
            </span>
          ))}
        </span>
      </p>
    </div>
  );
  const credited = new Intl.ListFormat(lang, { type: 'conjunction' }).format(CREDITED.map((l) => t(l.key)));
  return (
    <div className={styles.summary}>
      {group(t('kray.move.resets'), 'resets', RESETS)}
      {group(t('kray.move.stays'), 'stays', STAYS)}
      {/* `desc`, not `meta`: the window's panel (wood 1) fails AA for `meta` (ui.md). */}
      {CREDITED.length > 0 && <p className={styles.desc}>{t('kray.move.creditedNote', { names: credited })}</p>}
    </div>
  );
}

function Resettle() {
  const text = useText();
  const { t } = text;
  const v = useGame(resettleView, sameView);
  const here = useGame((s) => s.village.id);
  const chestSelect = useCallback((s: GameState) => chestLine(text, s), [text]);
  const chest = useGame(chestSelect);
  const send = useDispatchWith();
  const [open, setOpen] = useState(false);
  const noteId = useId();
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  const can = v.blocked === null;
  const to = v.to;
  // Turned pressable (the Bloom came while the tab is open): one hop, as a buy button (SPEC §6.7; none under less motion).
  const hop = useHop<HTMLButtonElement>(can, null);
  // The next land's strings from the Bloom on (M5-15): the move then shows its land at once, never raw keys.
  useEffect(() => {
    if (can && to !== null) loadLandStrings(to).catch(logLandStrings);
  }, [can, to]);
  return (
    <section className={styles.card} aria-labelledby="kray-move">
      <SectionHeading id="kray-move" className={styles.heading}>
        {t('kray.move.title')}
      </SectionHeading>
      {v.to !== null && <p className={styles.meta}>{t('kray.move.to', { land: landName(text, v.to) })}</p>}
      {/* Zero is not a gain: muted, not the reward green (art-director M5-15). */}
      <p className={styles.regalia} data-zero={v.regalia === 0 ? '' : undefined}>
        {t(v.to === null ? 'kray.move.waiting' : 'kray.move.regalia', { count: v.regalia })}
      </p>
      <NextRegalia />
      <p className={styles.desc}>{t('kray.move.formula')}</p>
      {chest !== '' && <p className={styles.desc}>{chest}</p>}
      <Summary />
      <div className={styles.foot}>
        {!can && (
          <p id={noteId} className={styles.note}>
            <Icon id="lock" />
            {/* No next land in the build (Q9): said before the Bloom too — the Bloom would not open the road. */}
            <span>{t(v.to === null ? 'kray.move.noNextLand' : 'kray.move.notBloomed')}</span>
          </p>
        )}
        <button
          ref={hop}
          type="button"
          className={styles.move}
          disabled={!can}
          aria-describedby={can ? undefined : noteId}
          onClick={() => {
            setOpen(true);
          }}
        >
          {t('kray.move.button')}
        </button>
      </div>
      {open && can && to !== null && (
        <ConfirmWindow
          title={t('kray.confirm.title')}
          description={t('kray.confirm.text', { from: landName(text, here), land: landName(text, to) })}
          confirm={t('kray.move.button')}
          tone="claim"
          onCancel={close}
          onConfirm={() => {
            // Shared with the Bloom's fetch (one request); a failure still moves: the world's start retries it.
            void loadLandStrings(to)
              .catch(logLandStrings)
              .finally(() => send((s, now) => applyPrestige(s, { type: 'resettle' }, now)));
            close();
          }}
        >
          {/* The gain on a parchment inset, as the return window's account (art-director A6). */}
          <div className={styles.inset}>
            <p className={styles.gainBig}>{t('kray.confirm.regalia', { count: v.regalia })}</p>
            {chest !== '' && <p>{chest}</p>}
          </div>
          <Summary />
        </ConfirmWindow>
      )}
    </section>
  );
}

const logLandStrings = (error: unknown): void => {
  console.error('land strings failed to load', error);
};

export function KrayTab({ onTarget }: KrayTabProps) {
  const v = useGame(krayView, sameView);
  return (
    // `data-kray`: the tab's chunk has come.
    <div className={styles.tab} data-kray="">
      {/* What to do first (art-director A3): the Bloom and the move above the fold of a half sheet, the land's lore last. */}
      <Bloom v={v} onTarget={onTarget} />
      <Resettle />
      <LegacyTree />
      <LandsOfKin />
      <LandCard v={v} />
    </div>
  );
}
