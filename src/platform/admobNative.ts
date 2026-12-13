// The native ads service (plan M8-07): the AdMob plugin, its ids from the build config and the offer watcher. A lazy
// chunk — `ui/game.ts` imports it only when the Capacitor bridge says native (ADR 021); the web never loads it.
// Ids (never commit real ones; `.env.example`): `VITE_ADMOB_REWARDED_ID` — unset → Google's published test unit,
// marked as testing. The app id is the Android build's (`android/app/build.gradle`, `-PadmobAppId`).
import { AdMob } from '@capacitor-community/admob';
import type { GameStore } from '../core/store.ts';
import type { AdRights } from '../core/systems/ads.ts';
import { adMobAds, watchOffers, type AdMobLike } from './admob.ts';
import type { AdsService } from './ads.ts';

/** Google's sample rewarded unit (developers.google.com/admob/android/test-ads): always test ads. */
const TEST_REWARDED_ID = 'ca-app-pub-3940256099942544/5224354917';
/** `VITE_UMP_DEBUG_GEOGRAPHY=EEA`: UMP treats the (test) device as in the EEA — the consent-form device check. */
const EEA = 1;

// The installed 8.5.x typings are the check that the adapter's subset matches the plugin.
const plugin: AdMobLike = AdMob;

/**
 * `rights`: the entitlement (ADR 021; the save's cache until the Play check comes in M8-11). `consentAllowed`: past
 * the first session — a return window has been seen (Q13).
 */
export function nativeAds(
  store: Pick<GameStore, 'getState' | 'subscribe'>,
  now: () => number,
  rights: () => AdRights,
): AdsService {
  const raw = import.meta.env.VITE_ADMOB_REWARDED_ID;
  const unit = raw !== undefined && raw !== '' ? raw : undefined;
  // Latched on every store change: a return window claimed between two offer reads still counts.
  let returned = false;
  const seen = (): void => {
    returned ||= store.getState().returnReport !== null;
  };
  seen();
  store.subscribe(seen);
  const ads = adMobAds(plugin, {
    unitId: unit ?? TEST_REWARDED_ID,
    testing: unit === undefined || unit === TEST_REWARDED_ID,
    ...(import.meta.env.VITE_UMP_DEBUG_GEOGRAPHY === 'EEA' ? { debugGeography: EEA } : {}),
    rights,
    consentAllowed: () => returned,
    now,
  });
  watchOffers(store, now, ads);
  return ads;
}
