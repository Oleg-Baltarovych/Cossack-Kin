// Rewarded ads (SPEC §4.3, §9.4, ADR 006/010/021). The UI asks `isReady` before it shows «▶» and sends `adReward
// { proof: 'rewarded' }` only on a `rewarded` result; `dismissed`/`failed` grant nothing. `rights()` is the only source
// of `AdRights` (core checks `proof: 'noAds'` against it). Web: `MockAds` — `off` in production (Q4: no placements),
// scripted in dev/test (`?ads=`). Native (Capacitor): the AdMob adapter is a lazy chunk (`admobNative.ts`), never in
// the start; until it is in, nothing is ready.
import type { AdPlacement } from '../content/monetization.ts';
import type { AdRights } from '../core/systems/ads.ts';

export type AdResult = 'rewarded' | 'dismissed' | 'failed';

/**
 * A show: its result, and — when the ad may outlive it — `closed`, settled once no ad is on screen (AdMob 8.5.x resolves
 * at the reward while the ad's end card is still up; M7-11: the sound's hush waits for it). Absent: nothing to wait for.
 * On the promise, not a method of the service: the start's forwarding wrapper (`deferredAds`) passes it through as is.
 * Read it from the show itself: a chained `.then(…)` (or `await`) is a new promise without it.
 */
export type AdShow = Promise<AdResult> & { readonly closed?: Promise<void> };

export interface AdsService {
  /** An ad for this placement can show now («▶» only then). */
  isReady(p: AdPlacement): boolean;
  showRewarded(p: AdPlacement): AdShow;
  /** «Без реклами» as the platform knows it (ADR 021): the proof `noAds` is checked against this. */
  rights(): AdRights;
  /**
   * UMP's consent info alone, at most once a session (M8-17b): no form, no SDK start, no load — never in the first
   * session nor for «Без реклами» (Q13). Lets `privacyOptionsRequired` answer before the first ad; failures are quiet.
   */
  refreshConsent(): void;
  /** UMP asks for a «Конфіденційність реклами» entry in Settings (M8-17b shows the row). */
  privacyOptionsRequired(): boolean;
  showPrivacyOptions(): Promise<void>;
  /** Readiness or rights changed: re-read. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

/**
 * `?ads=` (dev/test): `off` — the web production behaviour and the test-build default (baselines stay put); `privacy` —
 * UMP requires the privacy entry (the Settings row shows; its form does nothing); `dismiss` — an ad that is on screen
 * for `DISMISS_MS`, then closed before its reward.
 */
export type AdsMode = 'off' | 'ready' | 'fail' | 'dismiss' | 'noads' | 'privacy';

const DISMISS_MS = 400;

const NO_ADS: AdRights = { noAds: true };

/**
 * The web service. `cache`: the save's entitlement cache — the rights while Play is out of reach (ADR 021). The
 * scripted modes exist only in dev/test (`__CK_DEBUG__`): a production build is `off` whatever it is given (Q4).
 */
export function mockAds(mode: AdsMode, cache: () => AdRights): AdsService {
  const ready = __CK_DEBUG__ && (mode === 'ready' || mode === 'fail' || mode === 'dismiss');
  return {
    isReady: () => ready,
    showRewarded: () =>
      __CK_DEBUG__ && mode === 'dismiss'
        ? new Promise((settle) => setTimeout(settle, DISMISS_MS, 'dismissed'))
        : Promise.resolve(__CK_DEBUG__ && mode === 'ready' ? 'rewarded' : 'failed'),
    rights: __CK_DEBUG__ && mode === 'noads' ? () => NO_ADS : cache,
    refreshConsent: () => undefined,
    privacyOptionsRequired: () => __CK_DEBUG__ && mode === 'privacy',
    showPrivacyOptions: () => Promise.resolve(),
    subscribe: () => () => undefined,
  };
}

/** The Capacitor bridge, if this page runs in the native shell (no static import of `@capacitor/core`). */
export interface NativeBridge {
  isNativePlatform?: () => boolean;
}

// The cast: `Capacitor` is a global only the native shell injects (no typings without importing @capacitor/core,
// which must stay out of the start); every member is optional and read through `?.`.
export const nativeBridge = (): NativeBridge | undefined => (globalThis as { Capacitor?: NativeBridge }).Capacitor;

/** «Без реклами» for the ads (ADR 021, M8-11): `rights` reads it, the Play check (`platform/store.ts`) tells it. */
export interface PlayRights {
  readonly rights: () => AdRights;
  /** Play answered: `noAds` held or not (a refund takes it away). */
  readonly heard: (noAds: boolean) => void;
}

/**
 * `AdRights` from Play's live answer; the save's entitlement cache only while Play has not answered at start (offline,
 * billing unavailable, the web build). Built here, never in UI or core.
 */
export function playRights(store: {
  getState(): { readonly purchases: { readonly cache: { readonly noAds: boolean } } };
}): PlayRights {
  let play: boolean | null = null;
  return {
    rights: () => ({ noAds: play ?? store.getState().purchases.cache.noAds }),
    heard: (noAds) => {
      play = noAds;
    },
  };
}

export const isNative = (bridge: NativeBridge | undefined): boolean => bridge?.isNativePlatform?.() === true;

/** `idle` until `load` brings the real service, then that one; a failed load keeps `idle` (no ads, never a throw). */
export function deferredAds(idle: AdsService, load: Promise<AdsService>): AdsService {
  let cur = idle;
  const listeners = new Set<() => void>();
  const ping = (): void => {
    for (const l of listeners) l();
  };
  load.then(
    (s) => {
      cur = s;
      s.subscribe(ping);
      ping();
    },
    (error: unknown) => {
      console.error(error);
    },
  );
  return {
    isReady: (p) => cur.isReady(p),
    showRewarded: (p) => cur.showRewarded(p),
    rights: () => cur.rights(),
    refreshConsent: () => {
      cur.refreshConsent();
    },
    privacyOptionsRequired: () => cur.privacyOptionsRequired(),
    showPrivacyOptions: () => cur.showPrivacyOptions(),
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

/** Web: the mock in `mode`. Native: the AdMob adapter from its lazy chunk (`load`), the `off` mock until then. */
export function appAds(
  mode: AdsMode,
  cache: () => AdRights,
  bridge: NativeBridge | undefined,
  load: () => Promise<AdsService>,
): AdsService {
  return isNative(bridge) ? deferredAds(mockAds('off', cache), load()) : mockAds(mode, cache);
}
