// The native ads service (plan M8-07): the AdMob plugin, its ids from the build config and the offer watcher. A lazy
// chunk — `ui/game.ts` imports it only when the Capacitor bridge says native (ADR 021); the web never loads it.
// Ids (`.env.example`; never commit real ones): the debug shell opts in to Google's test unit with `VITE_ADMOB_TEST=1`
// (a dev/test build always does); any other build needs `VITE_ADMOB_REWARDED_ID`, else it shows no ads at all. The
// app id is the Android build's (`android/app/build.gradle`, `-PadmobAppId`).
import { AdMob } from '@capacitor-community/admob';
import type { GameStore } from '../core/store.ts';
import type { AdRights } from '../core/systems/ads.ts';
import { adMobAds, adUnitConfig, watchOffers, type AdMobLike } from './admob.ts';
import { mockAds, type AdsService } from './ads.ts';

// The installed 8.5.x typings are the check that the adapter's subset matches the plugin.
const plugin: AdMobLike = AdMob;

/**
 * `rights`: the entitlement (`playRights`: Play's live answer, the save's cache until it comes, M8-11). Consent only past the first session —
 * once a return window has been seen (Q13).
 */
export function nativeAds(
  store: Pick<GameStore, 'getState' | 'subscribe'>,
  now: () => number,
  rights: () => AdRights,
): AdsService {
  // The opt-in leaves a marker in this chunk, and only then (the branch is compiled out without it): the Android
  // release tasks and `check:dist --release` refuse a build that carries it (tools/lib/dist-leaks `TEST_ADS_MARKER`).
  if (import.meta.env.VITE_ADMOB_TEST === '1') console.warn('__CK_ADS_TEST__: Google test ads (debug shell)');
  const test = __CK_DEBUG__ || import.meta.env.VITE_ADMOB_TEST === '1';
  // Without the opt-in `geo` is the constant `undefined`: the debug geography is compiled out.
  const config = adUnitConfig({
    test,
    unit: import.meta.env.VITE_ADMOB_REWARDED_ID,
    geo: test ? import.meta.env.VITE_UMP_DEBUG_GEOGRAPHY : undefined,
  });
  if (config.kind === 'off') {
    console.error('ads off:', config.reason);
    return mockAds('off', rights);
  }
  // Latched on every store change: a return window claimed between two offer reads still counts.
  let returned = false;
  const ads = adMobAds(plugin, {
    unitId: config.unitId,
    testing: config.testing,
    ...(config.debugGeography === undefined ? {} : { debugGeography: config.debugGeography }),
    rights,
    consentAllowed: () => returned,
    now,
  });
  // UMP's consent info once a session, as soon as consent is allowed (M8-17b): the Settings privacy entry needs it
  // before the first ad; the adapter keeps it to one request and skips «Без реклами».
  const seen = (): void => {
    returned ||= store.getState().returnReport !== null;
    if (returned) ads.refreshConsent();
  };
  seen();
  store.subscribe(seen);
  watchOffers(store, now, ads);
  return ads;
}
