// The guests of the world in the UI (plan M6-15; SPEC §2.6, §3.9, §4.3): the bird and the visitor are drawn and hit in
// the world (render/guests.ts), the actions go from here — `catchStork`, `tapVisitor` (the lazy `applyMeta` group) — and
// so does what comes of them, a chip under the HUD:
//   bird     what it brought, as the event has it, and — for an income catch — «▶ 10 хв» while core offers it;
//   visitor  the buff, its time left and «▶ Вдвічі довше», but not while the buff gives nothing (the day's fair or
//            holiday already gives the most: an ad would buy nothing); tapped again — the same chip, or that this visit
//            is heard.
// The chip goes by itself once read. Its time stands still while it cannot be read or is in use: an ad is on, the
// keyboard's focus is inside (a finger leaves its own behind), a window or the raised sheet covers it; what changes on it (a reward, a failure) starts the time anew.
// For everyone who does not see or aim: each guest is also a button (out of sight until focused) and a line in the live
// region, there exactly while he can be tapped. `DealLine` — «Товар дня» in the row of the day's building.
//
// A lazy chunk (`GUEST_PLACES`, ui/adsHost.ts), fetched once the world is up; the ads are behind it (GuestAds.tsx).
import '../../i18n/areas/guests.ts';
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type FocusEvent,
  type ReactNode,
  type SetStateAction,
} from 'react';
import type { BuildingId } from '../../content/lands.ts';
import { STORK, VISITOR_BUFFS } from '../../content/meta.ts';
import type { VisitorId } from '../../content/visitors.ts';
import type { GameEvent } from '../../core/events.ts';
import { dealPercent, visitorBuffView } from '../../core/guest-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { applyMeta } from '../../core/systems/meta-actions.ts';
import type { Granted } from '../../core/systems/reward.ts';
import { countdownShown, formatCountdown } from '../../i18n/index.ts';
import type { WorldApp } from '../../render/index.ts';
import { AdsContext, PlaceSlot } from '../adsHost.ts';
import { debugModules } from '../debug/loader.ts';
import { sameView, useDispatchWith, useGame, useGameEvent } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { grantedText } from '../rewards.ts';
import type { AdState, GuestAdProps } from './GuestAds.tsx';
import { FrameArt } from './FrameArt.tsx';
import { retryable } from './LazySlot.tsx';
import styles from './Guests.module.css';

const MS_PER_SEC = 1000;
/** How long a chip stands: `read` with nothing to press, `offer` with an ad to think about. */
const CHIP_MS = { read: 5000, offer: 20_000 } as const;

const GUEST_AD = retryable<GuestAdProps>(() => import('./GuestAds.tsx').then((m) => ({ default: m.GuestAd })));

export type GuestsWorld = Pick<WorldApp, 'guests' | 'onTap'>;

export type GuestPlacesProps =
  | {
      readonly place: 'guests';
      readonly world: GuestsWorld;
      /** A window is over the chip. */
      readonly paused: boolean;
      /** The sheet is up to the HUD, where the chip stands. */
      readonly covered: boolean;
    }
  | { readonly place: 'deal'; readonly id: BuildingId };

export function GuestPlaces(props: GuestPlacesProps) {
  return props.place === 'guests' ? <Guests {...props} /> : <DealLine id={props.id} />;
}

type Now = ReturnType<GuestsWorld['guests']['now']>;
type Bird = NonNullable<Now['bird']>;

/** `focus`: it was called from a control that is gone with its guest. */
type Chip = { readonly key: number; readonly focus: boolean } & (
  | { readonly kind: 'bird'; readonly bird: Bird['kind']; readonly slot: number; readonly granted: Granted }
  | { readonly kind: 'visitor'; readonly id: VisitorId; readonly slot: number; readonly granted: Granted | null }
);
type NewChip = Chip extends infer C ? (C extends Chip ? Omit<C, 'key'> : never) : never;

const eventOf = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T) =>
  events.find((e): e is Extract<GameEvent, { type: T }> => e.type === type);

export function Guests({
  world: { guests },
  paused = false,
  covered = false,
}: {
  readonly world: Pick<GuestsWorld, 'guests'>;
  readonly paused?: boolean;
  readonly covered?: boolean;
}) {
  const { t } = useText();
  const { bird, visitor } = useSyncExternalStore(guests.onChange, guests.now);
  const send = useDispatchWith();
  const [chip, setChip] = useState<Chip | null>(null);
  const [said, setSaid] = useState('');
  const region = useRef<HTMLDivElement>(null);
  const show = useCallback((next: NewChip) => {
    setChip((prev) => ({ ...next, key: (prev?.key ?? 0) + 1 }));
  }, []);

  const act = useCallback(
    (kind: 'bird' | 'visitor', focus: boolean) => {
      const now = guests.now();
      if (kind === 'bird' && now.bird) {
        const { slot, kind: which } = now.bird;
        const caught = eventOf(
          send((s, at) => applyMeta(s, { type: 'catchStork', slot }, at)),
          'StorkCaught',
        );
        if (caught) show({ focus, kind: 'bird', bird: which, slot, granted: caught.granted });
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
        if (heard || tapped) show({ focus, kind: 'visitor', id, slot, granted: heard?.granted ?? null });
      }
    },
    [guests, send, show],
  );
  useEffect(
    () =>
      guests.onTap((kind) => {
        act(kind, false);
      }),
    [guests, act],
  );

  const birdKind = bird?.kind;
  const caller = visitor?.id;
  // Who has come is said once; what a chip says is said by the chip.
  useEffect(() => {
    if (birdKind) setSaid(t(`ui.guests.seen.${birdKind}`));
  }, [birdKind, t]);
  useEffect(() => {
    if (caller) setSaid(t(`ui.guests.seen.${caller}`));
  }, [caller, t]);

  const press = (kind: 'bird' | 'visitor') => (): void => {
    act(kind, true);
  };
  const close = useCallback(() => {
    // The focus stays where the chip was: the next Tab goes on to the sheet, not to the top of the page.
    if (region.current?.contains(document.activeElement)) region.current.focus({ preventScroll: true });
    setChip(null);
    setSaid('');
  }, []);
  // Another game (an import, a reset): what the last one's guest brought is not its.
  useGameEvent(
    useCallback(
      (e: GameEvent) => {
        if (e.type === 'StateReplaced') close();
      },
      [close],
    ),
  );
  const host = { say: setSaid, onClose: close, paused, covered };

  return (
    <div
      ref={region}
      className={styles.region}
      data-guests=""
      role="group"
      aria-label={t('ui.guests.region')}
      tabIndex={-1}
    >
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
      {chip?.kind === 'bird' && <BirdChip {...chip} {...host} key={chip.key} />}
      {chip?.kind === 'visitor' && <VisitorChip {...chip} {...host} key={chip.key} />}
    </div>
  );
}

interface ChipProps {
  readonly say: Dispatch<SetStateAction<string>>;
  readonly onClose: () => void;
  readonly paused: boolean;
  readonly covered: boolean;
}

const NO_AD: AdState = { offer: null, busy: false, failed: false };

/**
 * Closes the chip once its time is over: `limit` ms of standing to be read, not counting while `held`. The time belongs
 * to the `stage`: another one starts at 0, so what has just been added is never closed by the time of what was.
 */
function useChipTime(stage: string, limit: number, held: boolean, onClose: () => void): void {
  const spent = useRef({ stage, ms: 0 });
  useEffect(() => {
    if (spent.current.stage !== stage) spent.current = { stage, ms: 0 };
    if (held) return undefined;
    const time = spent.current;
    const from = performance.now();
    const timer = setTimeout(onClose, Math.max(0, limit - time.ms));
    return () => {
      clearTimeout(timer);
      time.ms += performance.now() - from;
    };
  }, [stage, limit, held, onClose]);
}

/** A line with `whole` — an amount, its number and unit — never broken inside. */
function Line({ text, whole }: { readonly text: string; readonly whole?: string | undefined }) {
  const at = whole ? text.indexOf(whole) : -1;
  if (whole === undefined || at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <span className={styles.whole}>{whole}</span>
      {text.slice(at + whole.length)}
    </>
  );
}

interface Fact {
  readonly text: string;
  readonly whole?: string;
  /** It ticks: left out of the live region. */
  readonly ticks?: true;
}

/** What takes the focus of a chip: itself, or — hidden, it can hold none — the guests' region round it. */
const place = (chip: HTMLElement | null, hidden: boolean): HTMLElement | null =>
  hidden ? (chip?.closest<HTMLElement>('[data-guests]') ?? null) : chip;

/** The chip: its words, its «×», its ad; the focus and the time of it. */
function ChipBody({
  kind,
  head,
  whole,
  facts,
  ad,
  stage,
  focus,
  say,
  onClose,
  paused,
  covered,
  children,
}: ChipProps & {
  readonly kind: Chip['kind'];
  readonly head: string;
  readonly whole?: string | undefined;
  /** The lines under the head. */
  readonly facts: readonly Fact[];
  readonly ad: AdState;
  /** What the chip says now: another starts its time anew. */
  readonly stage: string;
  readonly focus: boolean;
  readonly children?: ReactNode;
}) {
  const { t } = useText();
  const headId = useId();
  const box = useRef<HTMLDivElement>(null);
  /** The keyboard's focus is in the chip. */
  const [inside, setInside] = useState(false);
  /** Whether the focus in the chip is a keyboard's (one sees it): only that one holds the chip and is brought back. */
  const keys = useRef(false);
  /** The raised sheet hid the chip from its first frame. */
  const [under] = useState(covered);
  // The control pressed goes with its guest: the focus goes on to the chip, not to the top of the page.
  useLayoutEffect(() => {
    if (focus) place(box.current, under)?.focus({ preventScroll: true });
  }, [focus, under]);
  const now = `${stage}:${String(ad.failed)}`;
  useEffect(() => {
    if (keys.current && document.activeElement === document.body)
      place(box.current, covered)?.focus({ preventScroll: true });
  }, [now, covered]);
  // A button that goes with the focus on it says nothing (no blur): asked after every change.
  useEffect(() => {
    setInside(keys.current && box.current?.contains(document.activeElement) === true);
  }, [now, ad]);
  useChipTime(
    now,
    ad.offer !== null || ad.failed ? CHIP_MS.offer : CHIP_MS.read,
    ad.busy || inside || paused || covered,
    onClose,
  );
  const words = [
    head,
    ...facts.filter((f) => !f.ticks).map((f) => f.text),
    ...(ad.offer === null ? [] : [t('ui.guests.offer', { offer: ad.offer })]),
  ]
    .map((w) => (w.endsWith('.') ? w : `${w}.`))
    .join(' ');
  useEffect(() => {
    say(words);
  }, [say, words]);
  return (
    <div
      ref={box}
      className={styles.chip}
      data-guest-chip={kind}
      data-covered={covered || undefined}
      role="group"
      aria-labelledby={headId}
      tabIndex={-1}
      onFocus={(e: FocusEvent<HTMLDivElement>) => {
        keys.current = e.target.matches(':focus-visible');
        setInside(keys.current);
      }}
      onBlur={(e: FocusEvent<HTMLDivElement>) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        if (e.relatedTarget !== null) keys.current = false;
        setInside(false);
      }}
    >
      <FrameArt id="panel" />
      <div className={styles.words}>
        <p id={headId}>
          <Line text={head} whole={whole} />
        </p>
        {facts.map((f) => (
          <p key={f.text} className={styles.fact}>
            <Line {...f} />
          </p>
        ))}
      </div>
      <button type="button" className={styles.close} aria-label={t('ui.guests.close')} onClick={onClose}>
        ×
      </button>
      <div className={styles.offer}>{children}</div>
    </div>
  );
}

/** Nothing without ads in the game (a view, a test): the ads' chunk is not even asked for. */
function AdPart(props: GuestAdProps) {
  return useContext(AdsContext) === null ? null : <PlaceSlot of={GUEST_AD} props={props} />;
}

function BirdChip({ bird, slot, granted, ...host }: ChipProps & Extract<Chip, { kind: 'bird' }>) {
  const text = useText();
  const [ad, setAd] = useState(NO_AD);
  const [more, setMore] = useState<{ readonly granted: Granted; readonly minutes: number } | null>(null);
  const onMore = useCallback((g: Granted, minutes: number) => {
    setMore({ granted: g, minutes });
  }, []);
  const income = granted.currency === 'pysanky' ? 0 : STORK.incomeSec;
  const amount = grantedText(text, more?.granted ?? granted);
  return (
    <ChipBody
      {...host}
      kind="bird"
      head={text.t(more ? 'ui.guests.more' : `ui.guests.${bird}`, { granted: amount })}
      whole={amount}
      facts={
        more
          ? [{ text: text.t('ui.guests.moreIncome', { count: more.minutes }) }]
          : income > 0
            ? [{ text: text.t('ui.guests.income', { count: income }) }]
            : []
      }
      ad={ad}
      stage={more ? 'more' : 'caught'}
    >
      {income > 0 && <AdPart guest="bird" slot={slot} report={setAd} onMore={onMore} />}
    </ChipBody>
  );
}

function VisitorChip({ id, slot, granted, ...host }: ChipProps & Extract<Chip, { kind: 'visitor' }>) {
  const text = useText();
  const [ad, setAd] = useState(NO_AD);
  const running = useGame(visitorBuffView, sameBuff);
  const buff = running?.id === id ? running : null;
  const until = buff?.until ?? 0;
  const left = useGame(
    useCallback((s: GameState) => countdownShown(Math.max(0, (until - s.time.lastSeen) / MS_PER_SEC)), [until]),
  );
  const pays = VISITOR_BUFFS.buffs.chumak.reward.minutes;
  const head = buff
    ? text.t(`visitor.${id}.buff`, { value: text.num(buff.percent) })
    : granted
      ? text.t(`visitor.${id}.buff`, { minutes: pays })
      : text.t('ui.guests.heard');
  const amount = granted && grantedText(text, granted);
  return (
    <ChipBody
      {...host}
      kind="visitor"
      head={head}
      facts={[
        ...(amount ? [{ text: amount, whole: amount }] : []),
        ...(buff?.idle ? [{ text: text.t('ui.guests.idle') }] : []),
        ...(buff
          ? [{ text: text.t('ui.guests.left', { time: formatCountdown(text.lang, left) }), ticks: true as const }]
          : []),
      ]}
      ad={ad}
      // Doubled, it runs till another time.
      stage={String(until)}
    >
      {buff && !buff.idle && <AdPart guest="visitor" slot={slot} report={setAd} />}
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
    <p className={styles.deal} data-deal="">
      <span className={styles.flag} aria-hidden="true" />
      {text.t('ui.guests.deal', { value: text.num(value) })}
    </p>
  );
}
