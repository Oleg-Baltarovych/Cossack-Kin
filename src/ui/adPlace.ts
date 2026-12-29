// One rewarded placement in the UI (plan M8-08; SPEC §4.3, §4.5; ADR 021) — lazy, with the pages and blocks that show
// one. What it offers is core's `adOffer` (preview = grant); whether an ad can show is the platform's (`AdsService`):
//   hidden    no ad loaded and no «Без реклами», the placement has nothing to act on (`locked`), or — for a watched ad —
//             the game's first day (§4.5 «перша пропозиція — не раніше другого вікна повернення»: the persisted fact
//             the game has is its day — the calendar's own Q11 gate; on native the SDK waits for a return window too);
//   ready     «▶ …» (or the instant «… ×2» with «Без реклами»);
//   capped    the placement's or the day's cap is used up; cooldown — ready again at `until`.
// The reward is granted only after `showRewarded` resolves `rewarded` (`adReward { proof: 'rewarded' }`), or at once
// with «Без реклами» (`proof: 'noAds'`, checked by core against the platform's live rights). `dismissed` gives nothing
// and says nothing (a host that must, the news, reads `Place.dismissed`); `failed` (or an SDK that throws) says «Реклама недоступна». One ad at a time: every placement is off
// while one shows, and the sound is hushed until the ad is off the screen (`AD_HUSH`; not for «Без реклами» — no ad
// shows). A show that never settles frees everything after `AD_SHOW_LIMIT_MS`.
import { useCallback, useContext, useState, useSyncExternalStore } from 'react';
import { ADS, type AdPlacement } from '../content/monetization.ts';
import type { GameEvent } from '../core/events.ts';
import type { GameState } from '../core/state.ts';
import { adOffer, applyAds } from '../core/systems/ads.ts';
import { calendarDay } from '../core/systems/daily.ts';
import type { AdResult, AdsService } from '../platform/ads.ts';
import { AdsContext } from './adsHost.ts';
import { useFlightOrigin } from './components/CoinFlight.tsx';
import { sameView, useDispatchWith, useGame, useGameClock } from './hooks/useGame.ts';

export type PlaceState =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'capped' }
  | { readonly kind: 'cooldown'; readonly until: number };

export interface Place {
  readonly placement: AdPlacement;
  readonly state: PlaceState;
  /** «Без реклами»: the reward at once, no «▶». */
  readonly noAds: boolean;
  /** An ad shows now (this placement or another): every placement waits. */
  readonly busy: boolean;
  /** The last show of this placement failed: «Реклама недоступна, спробуй пізніше». */
  readonly failed: boolean;
  /** The last show was closed before its reward (silent here: a host may say what it left as it was — M6-15). */
  readonly dismissed: boolean;
  /**
   * Shows the ad (or grants at once with «Без реклами»); `from`: where the coins of the grant take off; `then` gets
   * the grant's events (a page launches the coins of what it credited).
   */
  readonly run: (from: Element | null, then?: (events: readonly GameEvent[]) => void) => void;
}

/**
 * The sound hushes while an ad is on screen (M7-11, SPEC §7.4): an attribute on `<html>` (the state — an audio chunk
 * that starts mid-ad, the ad's tap being the first gesture, reads it) and an event on `document` (the change). Not an
 * import of the chunk: a game whose sound never started loads nothing. The audio side keeps copies of both names
 * (`audio/config.ts` `AD_HUSH_EVENT`/`AD_HUSH_ATTR`, a test keeps them equal).
 */
export const AD_HUSH = 'ck:ad-hush';
export const AD_HUSH_ATTR = 'data-ck-ad-hush';
const hush = (on: boolean): void => {
  document.documentElement.toggleAttribute(AD_HUSH_ATTR, on);
  document.dispatchEvent(new Event(AD_HUSH));
};

/**
 * A show that never settles (an SDK bug) frees the placements and the sound after this long (ms) and says «Реклама
 * недоступна»; its late `rewarded` still grants. Content's `ADS.showLimitSec` (core judges an offer at the show's start
 * within it): a long ad plus the adapter's own close wait (`CLOSE_WAIT_MS`).
 */
export const AD_SHOW_LIMIT_MS = ADS.showLimitSec * 1000;

// One show at a time, across every placement on screen.
let showing = false;
const listeners = new Set<() => void>();
const setShowing = (on: boolean): void => {
  showing = on;
  for (const l of listeners) l();
};
const onShowing = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

type Avail = 'off' | 'ads' | 'noAds';

export const useAds = (): AdsService | null => useContext(AdsContext);

/** A value read from the ads service, re-read when its readiness or rights change; `none` without a service. */
export function useAdsValue<T extends string | boolean>(read: (ads: AdsService) => T, none: T): T {
  const ads = useAds();
  const subscribe = useCallback((l: () => void) => (ads === null ? () => undefined : ads.subscribe(l)), [ads]);
  return useSyncExternalStore(subscribe, () => (ads === null ? none : read(ads)));
}

function availOf(ads: AdsService, p: AdPlacement): Avail {
  if (ads.rights().noAds) return 'noAds';
  return ads.isReady(p) ? 'ads' : 'off';
}

const HIDDEN: PlaceState = { kind: 'hidden' };
const READY: PlaceState = { kind: 'ready' };
const CAPPED: PlaceState = { kind: 'capped' };

/** Core's offer as the button's state (`locked` — nothing to act on — is hidden); compared by `sameView`. */
function offerState(s: GameState, p: AdPlacement, ref: number | undefined, ads: AdsService): PlaceState {
  const o = adOffer(s, p, ref, s.time.lastSeen, ads.rights());
  if (o.kind === 'cooldown') return { kind: 'cooldown', until: o.until };
  return o.kind === 'ready' ? READY : o.kind === 'capped' ? CAPPED : HIDDEN;
}

/** The game's second day or later (the calendar's gate, Q11): watched ads are offered from then (§4.5). */
const pastFirstDay = (s: GameState): boolean => calendarDay(s)[1];

export function usePlace(placement: AdPlacement, ref?: number): Place {
  const ads = useAds();
  const avail = useAdsValue<Avail>((a) => availOf(a, placement), 'off');
  const busy = useSyncExternalStore(onShowing, () => showing);
  const open = useGame(pastFirstDay);
  const select = useCallback(
    (s: GameState) => (ads === null || avail === 'off' ? HIDDEN : offerState(s, placement, ref, ads)),
    [ads, avail, placement, ref],
  );
  const offer = useGame(select, sameView);
  const [failed, setFailed] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const send = useDispatchWith();
  const clock = useGameClock();
  const withOrigin = useFlightOrigin();
  const shown = avail === 'noAds' || (avail === 'ads' && open);
  const state = shown ? offer : HIDDEN;
  const run = (from: Element | null, then?: (events: readonly GameEvent[]) => void): void => {
    if (ads === null || showing) return;
    // The offer is judged when the show begins (an ad offered inside a window and finished after it still pays).
    const shownAt = clock();
    const grant = (proof: 'rewarded' | 'noAds'): void => {
      let out: readonly GameEvent[] = [];
      const dispatch = (): void => {
        out = send((s, at) =>
          applyAds(
            s,
            { type: 'adReward', placement, ...(ref === undefined ? {} : { ref }), proof, shownAt },
            at,
            ads.rights(),
          ),
        );
      };
      if (from) withOrigin(from, dispatch);
      else dispatch();
      then?.(out);
    };
    setFailed(false);
    setDismissed(false);
    if (ads.rights().noAds) {
      grant('noAds');
      return;
    }
    // Hushed only for an ad that can show: a stale placement fails at once — no dip in the sound.
    let hushed = ads.isReady(placement);
    const unhush = (): void => {
      if (hushed) {
        hushed = false;
        hush(false);
      }
    };
    /** The show has not settled yet (nor run out of time). */
    let open = true;
    /** This show holds the placements busy: until its ad is off the screen, or the limit. Freed once — a timed-out
     * show's late close never frees a newer show. */
    let held = true;
    const free = (): void => {
      unhush();
      if (held) {
        held = false;
        setShowing(false);
      }
    };
    const limit = setTimeout(() => {
      if (open) {
        open = false;
        setFailed(true);
      }
      free();
    }, AD_SHOW_LIMIT_MS);
    let closed: Promise<void> | undefined;
    const done = (r: AdResult): void => {
      // The placements and the sound come back once the ad is off the screen (its end card may outlive the reward).
      const back = (): void => {
        clearTimeout(limit);
        free();
      };
      void (closed ?? Promise.resolve()).then(back, back);
      if (open) {
        open = false;
        if (r === 'failed') setFailed(true);
        if (r === 'dismissed') setDismissed(true);
      } else if (r === 'rewarded') setFailed(false); // Timed out, then paid: the reward after all.
      // Late or not, a `rewarded` show grants once: its promise settles once.
      if (r === 'rewarded') grant('rewarded');
    };
    if (hushed) hush(true);
    setShowing(true);
    // An SDK that throws at once is a failed show too (the executor turns the throw into a rejection).
    new Promise<AdResult>((settle) => {
      const shown = ads.showRewarded(placement);
      closed = shown.closed;
      settle(shown);
    }).then(done, () => {
      done('failed');
    });
  };
  return { placement, state, noAds: avail === 'noAds', busy, failed, dismissed, run };
}

/**
 * What `placement` (on `ref`) would grant now, read by `read` from the offer's events (preview = grant: the doubled
 * amount a «×2» shows; `state` — what it grants on); null while it offers nothing or without ads. `read` must be stable
 * and return a primitive.
 */
export function useAdPreview<T extends string | number>(
  placement: AdPlacement,
  ref: number | undefined,
  read: (events: readonly GameEvent[], state: GameState) => T | null,
): T | null {
  const ads = useAds();
  const select = useCallback(
    (s: GameState): T | null => {
      if (ads === null) return null;
      const o = adOffer(s, placement, ref, s.time.lastSeen, ads.rights());
      return o.kind === 'ready' ? read(o.events, s) : null;
    },
    [ads, placement, ref, read],
  );
  return useGame(select);
}
