// Rewarded ads (SPEC §4.3, §9.4, ADR 006/010/021). The UI asks `isReady` before it shows «▶» and sends `adReward
// { proof: 'rewarded' }` only on a `rewarded` result; `dismissed`/`failed` grant nothing. `rights()` is the only source
// of `AdRights` (core checks `proof: 'noAds'` against it). Web: `MockAds` — `off` in production (Q4: no placements),
// scripted in dev/test (`?ads=`). Native (Capacitor): the AdMob adapter is a lazy chunk (`admobNative.ts`), never in
// the start; until it is in, nothing is ready.
import type { AdPlacement } from '../content/monetization.ts';
import type { AdRights } from '../core/systems/ads.ts';

export type AdResult = 'rewarded' | 'dismissed' | 'failed';

export interface AdsService {
  /** An ad for this placement can show now («▶» only then). */
  isReady(p: AdPlacement): boolean;
  showRewarded(p: AdPlacement): Promise<AdResult>;
  /** «Без реклами» as the platform knows it (ADR 021): the proof `noAds` is checked against this. */
  rights(): AdRights;
  /** UMP asks for a «Конфіденційність реклами» entry in Settings (M8-08 shows the row). */
  privacyOptionsRequired(): boolean;
  showPrivacyOptions(): Promise<void>;
  /** Readiness or rights changed: re-read. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

/** `?ads=` (dev/test): `off` — the web production behaviour and the test-build default (baselines stay put). */
export type AdsMode = 'off' | 'ready' | 'fail' | 'noads';

const NO_ADS: AdRights = { noAds: true };

/**
 * The web service. `cache`: the save's entitlement cache — the rights while Play is out of reach (ADR 021). The
 * scripted modes exist only in dev/test (`__CK_DEBUG__`): a production build is `off` whatever it is given (Q4).
 */
export function mockAds(mode: AdsMode, cache: () => AdRights): AdsService {
  const ready = __CK_DEBUG__ && (mode === 'ready' || mode === 'fail');
  return {
    isReady: () => ready,
    showRewarded: () => Promise.resolve(__CK_DEBUG__ && mode === 'ready' ? 'rewarded' : 'failed'),
    rights: __CK_DEBUG__ && mode === 'noads' ? () => NO_ADS : cache,
    privacyOptionsRequired: () => false,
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

/**
 * `AdRights` from the save's entitlement cache (ADR 021: the rights while Play is out of reach). Until the Play check
 * (M8-11) this is the only source; it is built here, never in UI or core.
 */
export const rightsFromCache =
  (store: { getState(): { readonly purchases: { readonly cache: { readonly noAds: boolean } } } }) => (): AdRights => ({
    noAds: store.getState().purchases.cache.noAds,
  });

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
