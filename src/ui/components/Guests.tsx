// The guests of the world in the UI (plan M6-15; SPEC §2.6, §3.9, §4.3): the bird and the visitor are drawn and hit in
// the world (render/guests.ts), the actions go from here — `catchStork`, `tapVisitor` (the lazy `applyMeta` group) — and
// so does what comes of them, a chip under the HUD:
//   bird     what it brought, as the event has it, and — for an income catch — «▶ 10 хв» while core offers it;
//   visitor  the buff, its time left and «▶ ×2 тривалість», but not while the buff gives nothing (the day's fair or
//            holiday already gives the most: an ad would buy nothing); tapped again — the same chip, or that this visit
//            is heard.
// For everyone who does not see or aim: each guest is also a button (out of sight until focused) and a line in the live
// region, there exactly while he can be tapped. `DealLine` — «Товар дня» in the row of the day's building.
//
// A part of the ad places' lazy chunk (AdButton.tsx `AdPlaces`).
import '../../i18n/areas/guests.ts';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import type { BuildingId } from '../../content/lands.ts';
import { STORK, VISITOR_BUFFS } from '../../content/meta.ts';
import { ADS } from '../../content/monetization.ts';
import type { VisitorId } from '../../content/visitors.ts';
import type { GameEvent } from '../../core/events.ts';
import { dealPercent, visitorBuffView } from '../../core/guest-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { applyMeta } from '../../core/systems/meta-actions.ts';
import type { Granted } from '../../core/systems/reward.ts';
import { countdownShown, formatCountdown } from '../../i18n/index.ts';
import type { WorldApp } from '../../render/index.ts';
import { usePlace } from '../adPlace.ts';
import { debugModules } from '../debug/loader.ts';
import { sameView, useDispatchWith, useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { grantedText } from '../rewards.ts';
import { AdButton, AdNote, AdScope } from './AdButton.tsx';
import { FrameArt } from './FrameArt.tsx';
import raids from './Raids.module.css';
import rows from './Rows.module.css';
import styles from './Guests.module.css';

const MS_PER_SEC = 1000;
const SEC_PER_MIN = 60;
/** How long a chip stands: `read` with nothing to press, at most `offer` with an ad to think about. */
const CHIP_MS = { read: 5000, offer: 20_000 } as const;

export type GuestsWorld = Pick<WorldApp, 'guests'>;
type Now = ReturnType<GuestsWorld['guests']['now']>;
type Bird = NonNullable<Now['bird']>;

type Chip = { readonly key: number } & (
  | { readonly kind: 'bird'; readonly bird: Bird['kind']; readonly slot: number; readonly granted: Granted }
  | { readonly kind: 'visitor'; readonly id: VisitorId; readonly slot: number; readonly granted: Granted | null }
);
type NewChip = Chip extends infer C ? (C extends Chip ? Omit<C, 'key'> : never) : never;

const eventOf = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T) =>
  events.find((e): e is Extract<GameEvent, { type: T }> => e.type === type);

export function Guests({ world: { guests } }: { readonly world: GuestsWorld }) {
  const { t } = useText();
  const { bird, visitor } = useSyncExternalStore(guests.onChange, guests.now);
  const send = useDispatchWith();
  const [chip, setChip] = useState<Chip | null>(null);
  const [said, setSaid] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const show = useCallback((next: NewChip) => {
    setChip((prev) => ({ ...next, key: (prev?.key ?? 0) + 1 }));
  }, []);

  const act = useCallback(
    (kind: 'bird' | 'visitor') => {
      const now = guests.now();
      if (kind === 'bird' && now.bird) {
        const { slot, kind: which } = now.bird;
        const caught = eventOf(
          send((s, at) => applyMeta(s, { type: 'catchStork', slot }, at)),
          'StorkCaught',
        );
        if (caught) show({ kind: 'bird', bird: which, slot, granted: caught.granted });
      }
      if (kind === 'visitor' && now.visitor) {
        const { slot, id, tapped } = now.visitor;
        const heard = tapped
          ? undefined
          : eventOf(
              send((s, at) => applyMeta(s, { type: 'tapVisitor', slot }, at)),
              'VisitorTapped',
            );
        // A visit that has just left the hours or the road takes no tap: nothing to say.
        if (heard || tapped) show({ kind: 'visitor', id, slot, granted: heard?.granted ?? null });
      }
    },
    [guests, send, show],
  );
  useEffect(() => guests.onTap(act), [guests, act]);

  const birdKind = bird?.kind;
  const caller = visitor?.id;
  // Who has come is said once; what a chip says is said by the chip.
  useEffect(() => {
    if (birdKind) setSaid(t(`ui.guests.seen.${birdKind}`));
  }, [birdKind, t]);
  useEffect(() => {
    if (caller) setSaid(t(`ui.guests.seen.${caller}`));
  }, [caller, t]);

  /** A control goes with its guest: the focus goes on to the chip, not to the top of the page. */
  const press = (kind: 'bird' | 'visitor') => (): void => {
    act(kind);
    requestAnimationFrame(() => box.current?.focus());
  };
  const close = useCallback(() => {
    setChip(null);
    setSaid('');
  }, []);

  return (
    <div className={styles.region} data-guests="">
      {bird && (
        <button type="button" className={styles.control} data-guest="bird" onClick={press('bird')}>
          {t(`ui.guests.catch.${bird.kind}`)}
        </button>
      )}
      {visitor && !visitor.tapped && (
        <button type="button" className={styles.control} data-guest="visitor" onClick={press('visitor')}>
          {t(`ui.guests.greet.${visitor.id}`)}
        </button>
      )}
      <p className={styles.said} role="status">
        {said}
      </p>
      {chip && (
        <div ref={box} key={chip.key} className={styles.chip} data-guest-chip={chip.kind} tabIndex={-1}>
          <FrameArt id="panel" />
          {chip.kind === 'bird' ? (
            <BirdChip {...chip} say={setSaid} onClose={close} />
          ) : (
            <VisitorChip {...chip} say={setSaid} onClose={close} />
          )}
        </div>
      )}
    </div>
  );
}

interface ChipProps {
  readonly say: Dispatch<SetStateAction<string>>;
  readonly onClose: () => void;
}

/** The chip's words, its «×» and its offer; it goes by itself once read, later while an ad is on offer. */
function ChipBody({
  head,
  facts,
  open,
  stage,
  say,
  onClose,
  children,
}: ChipProps & {
  readonly head: string;
  /** The lines under it; the ones that tick are left out of the live region. */
  readonly facts: readonly { readonly text: string; readonly ticks?: true }[];
  /** An ad is on offer (or on screen, or has just failed). */
  readonly open: boolean;
  /** Another stage starts the time anew (a reward added). */
  readonly stage: number;
  readonly children?: ReactNode;
}) {
  const { t } = useText();
  const [time, setTime] = useState<'read' | 'offer' | 'over'>('read');
  useEffect(() => {
    setTime('read');
    const read = setTimeout(() => {
      setTime('offer');
    }, CHIP_MS.read);
    const offer = setTimeout(() => {
      setTime('over');
    }, CHIP_MS.offer);
    return () => {
      clearTimeout(read);
      clearTimeout(offer);
    };
  }, [stage]);
  const done = time === 'over' || (time === 'offer' && !open);
  useEffect(() => {
    if (done) onClose();
  }, [done, onClose]);
  const words = [head, ...facts.filter((f) => !f.ticks).map((f) => f.text)]
    .map((w) => (w.endsWith('.') ? w : `${w}.`))
    .join(' ');
  useEffect(() => {
    say(words);
  }, [say, words]);
  return (
    <>
      <div className={styles.words}>
        <p>{head}</p>
        {facts.map((f) => (
          <p key={f.text} className={styles.fact}>
            {f.text}
          </p>
        ))}
      </div>
      <button type="button" className={styles.close} aria-label={t('ui.guests.close')} onClick={onClose}>
        ×
      </button>
      <div className={styles.offer}>{children}</div>
    </>
  );
}

const offered = (p: ReturnType<typeof usePlace>): boolean => p.state.kind === 'ready' || p.busy || p.failed;

function BirdChip({ bird, slot, granted, say, onClose }: ChipProps & Extract<Chip, { kind: 'bird' }>) {
  const text = useText();
  const place = usePlace('stork', slot);
  const [more, setMore] = useState<Granted | null>(null);
  const income = granted.currency === 'pysanky' ? 0 : STORK.incomeSec;
  const adMin = ADS.placements.stork.reward.incomeSec / SEC_PER_MIN;
  return (
    <ChipBody
      head={text.t(more ? 'ui.guests.more' : `ui.guests.${bird}`, { granted: grantedText(text, more ?? granted) })}
      facts={
        more
          ? [{ text: text.t('ui.guests.moreIncome', { count: adMin }) }]
          : income > 0
            ? [{ text: text.t('ui.guests.income', { count: income }) }]
            : []
      }
      open={offered(place)}
      stage={more ? 1 : 0}
      say={say}
      onClose={onClose}
    >
      {!more && (
        <AdScope>
          <AdButton
            place={place}
            words={text.t('ui.guests.adIncome', { count: adMin })}
            what={text.t('ui.guests.adIncome.what', { count: adMin })}
            className={[raids.button, raids.second].join(' ')}
            noteClass={styles.note}
            hideCapped
            onGranted={(_from, events) => {
              const top = eventOf(events, 'StorkToppedUp');
              if (top) setMore(top.granted);
            }}
          />
          <AdNote className={styles.note} />
        </AdScope>
      )}
    </ChipBody>
  );
}

function VisitorChip({ id, slot, granted, say, onClose }: ChipProps & Extract<Chip, { kind: 'visitor' }>) {
  const text = useText();
  const running = useGame(visitorBuffView, sameBuff);
  const buff = running?.id === id ? running : null;
  const until = buff?.until ?? 0;
  const left = useGame(
    useCallback((s: GameState) => countdownShown(Math.max(0, (until - s.time.lastSeen) / MS_PER_SEC)), [until]),
  );
  const place = usePlace('visitor', slot);
  const longer = useGame(useCallback((s: GameState) => (s.boosts.visitor?.doubled === true ? 1 : 0), []));
  const { mult } = ADS.placements.visitor.reward;
  const offer = buff !== null && !buff.idle;
  const pays = VISITOR_BUFFS.buffs.chumak.reward.minutes;
  const head = buff
    ? text.t(`visitor.${id}.buff`, { value: text.num(buff.percent) })
    : granted
      ? text.t(`visitor.${id}.buff`, { minutes: pays })
      : text.t('ui.guests.heard');
  return (
    <ChipBody
      head={head}
      facts={[
        ...(granted ? [{ text: grantedText(text, granted) }] : []),
        ...(buff?.idle ? [{ text: text.t('ui.guests.idle') }] : []),
        ...(buff
          ? [{ text: text.t('ui.guests.left', { time: formatCountdown(text.lang, left) }), ticks: true as const }]
          : []),
      ]}
      open={offer && offered(place)}
      stage={longer}
      say={say}
      onClose={onClose}
    >
      {offer && (
        <AdScope>
          <AdButton
            place={place}
            words={text.t('ui.guests.adLonger', { mult })}
            what={text.t('ui.guests.adLonger.what', {
              time: text.dur(left + (mult - 1) * VISITOR_BUFFS.durationSec),
            })}
            className={[raids.button, raids.second].join(' ')}
            noteClass={styles.note}
            hideCapped
          />
          <AdNote className={styles.note} />
        </AdScope>
      )}
    </ChipBody>
  );
}

const sameBuff = (a: ReturnType<typeof visitorBuffView>, b: ReturnType<typeof visitorBuffView>): boolean =>
  a === b || (a !== null && b !== null && sameView(a, b));

/** Dev/test: `?guests=off` (the test build's own) hides the mark with the pennant. */
const dealShown = (): boolean =>
  !__CK_DEBUG__ ||
  (debugModules()?.params.parseDebugParams(window.location.search, import.meta.env.MODE).guests ?? true);

export function DealLine({ id }: { readonly id: BuildingId }) {
  const text = useText();
  const value = useGame(useCallback((s: GameState) => dealPercent(s, id), [id]));
  if (value === 0 || !dealShown()) return null;
  return (
    <p className={[rows.tail, styles.deal].join(' ')} data-deal="">
      <span className={styles.flag} aria-hidden="true" />
      {text.t('ui.guests.deal', { value: text.num(value) })}
    </p>
  );
}
