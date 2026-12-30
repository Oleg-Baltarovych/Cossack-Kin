# Google Play — Data safety form (draft)

- Status: **Draft for M8-17** (architect, 2026-12-15) · applies to the Android build `com.cossackkin.game` as of main 36b69ee (M8-16).
- Sources checked: `android/app/src/main/AndroidManifest.xml`, `android/app/build.gradle`, `android/variables.gradle` (`playServicesAdsVersion = '25.4.0'`), `src/platform/{ads,admob,admobNative,store,playStore,playBilling,analytics,notifications,storage,prefs}.ts`, SPEC §4, §9.5, §13, §15, ADR 010, 021, 022; Google: [Mobile Ads SDK data disclosure](https://developers.google.com/admob/android/privacy/play-data-disclosure), [Data safety help](https://support.google.com/googleplay/android-developer/answer/10787469).
- Markers: `TODO(owner)` — needs the owner's decision; `Later` — changes if an analytics SDK ever ships (v1 has none, ADR 033); `GAP` — the code does not yet do what the answer assumes.
- Re-check this file whenever a dependency, permission or SDK is added. Google's SDK disclosure page is per SDK version — re-read it at release.

## 0. Facts the answers rest on
| Fact | Where verified |
|---|---|
| No backend, no account, no login. The game itself sends nothing over the network: the only `fetch` calls load the game's own atlases/LUTs from the app bundle (CSP `connect-src 'self'`). | `src/render/atlases.ts`, `src/render/atmosphere/grading.ts`, `src/ui/atlasSource.ts` |
| Saves live on the device only (WebView `localStorage`: `ck.save_a/b`, kept copies `ck.save_damaged_*`/`ck.save_refused_*`, device prefs `ck.prefs`). | `src/platform/storage.ts`, `prefs.ts` |
| Export/import of a save is user-initiated (copy to clipboard or a `.txt` file the player keeps). The export contains the game state incl. the device time-zone offset (`settings.tzOffsetMin`) and SHA-256 hashes of purchase tokens (`purchases.granted`). | SPEC §9.5, §15; plan M8-11 note |
| The game's own analytics in v1 is a **debug-only mock** loaded only by the debug hook; production contains none of it (`check:dist` fails if event names leak) and nothing is ever sent. | `src/platform/analytics.ts`, SPEC §13 |
| Notifications (M6-12): local only, `@capacitor/local-notifications`, off until the player says yes; `POST_NOTIFICATIONS` + `RECEIVE_BOOT_COMPLETED` + `WAKE_LOCK` from the plugin, exact alarms removed. Consent (`ck.prefs`) a 2-day log of planned alerts (`ck.notify`) and the plugin's own copy of the pending ones (its SharedPreferences, outside the backup rules) stay on the device; nothing is sent. | `src/platform/{notifications,notifyAdapter,localNotifications}.ts`, manifest |
| Manifest permissions: `INTERNET` only, declared by the app. The Google Mobile Ads SDK (play-services-ads 25.4.0, ≥ 20.4.0) **merges `com.google.android.gms.permission.AD_ID`** into the final manifest. | manifest, `variables.gradle`; [AdMob release notes](https://developers.google.com/admob/android/rel-notes) |
| AdMob rewarded ads via `@capacitor-community/admob` 8.5.1: UMP consent info is requested (and the form shown when required) **before** `initialize()` and the first ad load; the SDK starts only after the first session (first return window) and **never for «No ads» owners**. `initialize()` is called with no options: no child-directed / under-age tags, no `maxAdContentRating`. | `src/platform/admob.ts` `start()`, `admobNative.ts` |
| Play Billing via `capacitor-plugin-cdv-purchase` 13.20.0 (PBL 9): payment is handled entirely by Google Play. The app receives purchase tokens, stores only their SHA-256 hash locally, sends nothing anywhere (no receipt validator configured). | `src/platform/playStore.ts`, `playBilling.ts`, `store.ts`, ADR 021 |
| `android:allowBackup="true"` with `dataExtractionRules` (Android 12+) + `fullBackupContent` (≤ 11) that include only the WebView's localStorage (`app_webview/Default/Local Storage/`: the saves + device prefs; this may include entries the ad SDK keeps there): Auto Backup and device-to-device transfer copy just that to the user's own Google account backup; AdMob/UMP files and caches stay out (M8-17b). | manifest, `res/xml/{data_extraction_rules,backup_rules}.xml` |

## 1. Data collection and security (overview page)
| Question | Answer | Why |
|---|---|---|
| Does your app collect or share any of the required user data types? | **Yes** | The Google Mobile Ads SDK collects and shares data (Google's own disclosure). The game itself collects nothing. |
| Is all of the user data collected by your app encrypted in transit? | **Yes** | AdMob: "encrypted in transit using TLS" (Google). Play Billing is Google Play's own channel. The app sends nothing else. |
| Do you provide a way for users to request that their data is deleted? | **TODO(owner)** — recommended **No** | We hold no user data to delete (no server). AdMob data is Google's; users control it with the ad-ID reset/delete in Android settings. The privacy policy still gives a contact address and explains this. If the owner prefers **Yes**, the mechanism is that contact address, and the answer to a request is the explanation above — do not promise a deletion we cannot perform. |
| Does your app allow users to create an account? | **No** | No accounts → no account-deletion URL required. |
| Independent security review (MASA) | **No** (optional badge) | — |
| Committed to Play Families Policy | **N/A** unless the target audience includes children — see `privacy-policy.md` §6, **TODO(owner)** |

## 2. Data types — what to tick
Declared because of the **Google Mobile Ads SDK** (third-party SDK data counts as the app's collection). Purposes per Google's disclosure: "advertising, analytics, and fraud prevention" → form purposes **Advertising or marketing**, **Analytics**, **Fraud prevention, security, and compliance**.

| Form category › type | Collected | Shared | Ephemeral | Required / optional | Purposes | Source |
|---|---|---|---|---|---|---|
| Location › **Approximate location** | Yes | Yes | No | Required | Advertising or marketing; Analytics; Fraud prevention, security, and compliance | AdMob: IP address "may be used to estimate the general location" |
| App activity › **App interactions** | Yes | Yes | No | Required | same three | AdMob: "user product interactions … app launch, taps, and video views" |
| App info and performance › **Crash logs** | Yes | Yes | No | Required | same three | AdMob: "diagnostic information … crash logs" |
| App info and performance › **Diagnostics** | Yes | Yes | No | Required | same three | AdMob: "app launch time, hang rate, and energy usage" |
| Device or other IDs › **Device or other IDs** | Yes | Yes | No | Required | same three | AdMob: Android advertising ID, app set ID |

- **Required, not optional:** Google allows "optional" only if *all* users in *all* regions can opt out. UMP asks only where a regulation requires it (EEA/UK/Switzerland, US-state messages if configured), and the SDK starts for every non-«No ads» player after the first session (preload of a ready placement, not a tap). So: Required. (A «No ads» owner never starts the SDK — that is a purchase, not an opt-out of the collection the form asks about.)
- **Shared:** Google's disclosure says "collected and shared"; Google uses the data for its own ad network, so it is not a pure service-provider transfer. Declare shared.
- **Precise location:** No (the app requests no location permission; AdMob derives only approximate location from IP).

### Not collected — do not tick
| Category | Why not |
|---|---|
| Financial info › **Purchase history** | Play Billing collects payment directly; the app only keeps a local SHA-256 hash of each token in the save and never transmits it (Google: payment data collected by Google Play's billing system need not be declared if the app does not receive it off device). **Later:** if analytics sends `iap_completed { productId }` off device, declare *Purchase history* (and/or *App activity › Other actions*) with purpose Analytics. |
| Financial info › Payment info | Handled by Google Play only. |
| Personal info (name, email, user IDs…) | No accounts, no forms, no contact collection. |
| App activity › In-app search history, Installed apps, Other UGC | None exist. |
| Messages, Photos/videos, Audio, Files and docs, Calendar, Contacts, Health and fitness, Web browsing | None. Export/import of a save is a user-initiated file/clipboard action on the device; nothing is uploaded. |
| Game progress (saves) | Stays on the device; Android backup copies it to the player's own Google backup (decided 2026-12-15, see §4). |

## 3. App content declarations related to this form
| Declaration (Play Console › App content) | Answer |
|---|---|
| Ads — does your app contain ads? | **Yes** (rewarded only, player-initiated; SPEC §4.3) |
| Advertising ID — does your app use an advertising ID? | **Yes** — purposes: Advertising or marketing, Analytics, Fraud prevention, security, and compliance (same as §2). The `AD_ID` permission is merged by the SDK. |
| In-app purchases (store listing tag) | **Yes** — «Contains ads · In-app purchases» (SPEC §15) |
| Privacy policy URL | **TODO(owner)** — hosting (see `README.md`) |
| Target audience and content | **TODO(owner)** — see `privacy-policy.md` §6 |
| Financial features, Health, News, Government, COVID-19, Data deletion URL | No / not applicable |

## 4. Decisions and gaps
- **Decided 2026-12-15, built M8-17b — `allowBackup` on with rules.** `dataExtractionRules` (Android 12+) + `fullBackupContent` (≤ 11) include only the WebView's localStorage, `app_webview/Default/Local Storage/` (save incl. token hashes and tz offset, device prefs; this may include entries the ad SDK keeps there) → the player's own Google backup; AdMob/UMP files and caches stay out. Google's help does not list Auto Backup as a Data-safety exemption explicitly, but the data goes to the user's own account, not to us — no form change. Reason: v1 has no cloud save, so a phone change otherwise loses progress. Device check before production: `adb shell run-as com.cossackkin.game ls -R app_webview` shows the path; `bmgr backupnow` + reinstall restores the game.
- **TODO(owner) — `maxAdContentRating`.** Not set in code. *Recommended:* set it in AdMob › Blocking controls (app level) to match the IARC outcome (`iarc.md`: **PG** if the rating comes back ≤ PEGI 12 / ESRB E10+, **T** if PEGI 16 / ESRB Teen), and keep no child-directed tags (audience 13+).
- **Done (M8-17b) — «Ad privacy» in Settings › Privacy.** Shown only while UMP's `privacyOptionsRequirementStatus` is `REQUIRED` (Google: hide the entry otherwise); opens `showPrivacyOptionsForm`. UMP is asked only by the ads adapter — consent info alone once a session at launch (`refreshConsent`, as soon as consent is allowed: not in S1, never for «Без реклами»), so the entry is there before the first ad.
- **Done (M8-17b) — in-app privacy-policy link** in Settings › Privacy (`PRIVACY_POLICY_URL`, `src/content/links.ts`). **TODO(owner):** the hosted URL — the placeholder fails `pnpm check:dist --release` and the Android release tasks.
- **Later — analytics SDK** (none in v1, ADR 033). If one ships (consent-gated, SPEC §13): add *App activity › App interactions / Other actions* (event names, ad placement, quest ids), *Device or other IDs* (the SDK's instance id), possibly *Purchase history* (`iap_completed`), purpose **Analytics**; re-check "shared" for that SDK; update `privacy-policy.md` §4.
- **Done (M6-12) — local notifications.** No data type changes (local only); named in the policy §8.
- **M9 (known):** cdv-purchase logs raw purchase tokens with `Log.d` (on-device logcat, not transmitted) — R8 strip in release (ADR 021).
