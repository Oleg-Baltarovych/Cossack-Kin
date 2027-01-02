# Release documents (Google Play)

Drafts for M8-17 (plan `docs/plans/2026-12-10-m8-monetization.md`; SPEC §4, §13, §15). English, because the Play Console forms are filled in English. Markers: `TODO(owner)` — owner decision; `Later` — changes if an analytics SDK ever ships (none in v1, ADR 033); `GAP` — code must change before the answer is true.

| File | What |
|---|---|
| [data-safety.md](data-safety.md) | Data safety form answer by answer; App content declarations (ads, advertising ID); `allowBackup`, `maxAdContentRating` |
| [iarc.md](iarc.md) | IARC questionnaire answers and an estimated rating |
| [listing.md](listing.md) | Store texts uk + en; the pictures: `pnpm store --build` → `reports/store/` |
| [privacy-policy.md](privacy-policy.md) | Public privacy policy text (publish at a stable URL) |

## Owner actions (Play Console / AdMob)
- [ ] **Play Console app** — create the app; package `com.cossackkin.game` (fixed at first upload, SPEC §15); default language uk, en second; category Game › Simulation/Casual (owner's choice).
- [ ] **Payments profile** — merchant account and tax data (needed before paid products can be activated).
- [ ] **In-app products** (one-time; ids are frozen in `src/content/products.ts`): `no_ads` (non-consumable), `starter_pack` (non-consumable), `pysanky_basket_s`, `pysanky_basket_m`, `pysanky_basket_l` (consumable — Play has no type flag for one-time products; consumption is the app's). Prices from SPEC §4.2 as anchors ($4.99 / $1.99 / $0.99 / $4.99 / $9.99) via a **price template** with local prices (UAH, USD, EUR, PLN). Titles/descriptions uk + en.
- [ ] **License testing** — add tester Google accounts (Settings › License testing) with test cards incl. the "slow" card for PENDING; the same accounts on the internal testing track.
- [ ] **Upload key** (M9-10, once) — in Git Bash, in a folder outside the repository; a long password, the same at every prompt:
  1. `openssl req -x509 -newkey rsa:4096 -sha256 -days 10000 -subj "//CN=Cossack Kin" -keyout key.pem -out cert.pem`
  2. `openssl pkcs12 -export -name upload -inkey key.pem -in cert.pem -out upload.p12`
  3. `base64 -w0 upload.p12 | clip` — the clipboard now holds the secret `UPLOAD_KEY`.

  Keep `upload.p12` and the password in two places (a password manager and an offline copy), then delete the two `.pem` files. Play App Signing holds the app's own key, so a lost upload key can be replaced through Play Console; a leaked one must be.
- [ ] **GitHub secrets** (Settings › Secrets and variables › Actions) — `ADMOB_APP_ID` (`…~…`) and `ADMOB_REWARDED_ID` (`…/…`) for the repository; an environment `release` (deployment branch `main`, yourself as the required reviewer) with `UPLOAD_KEY` and `UPLOAD_KEY_PASSWORD`. A private repository on GitHub's free plan has no environment secrets: put those two with the repository's.
- [ ] **Release bundle** — Actions › «Release bundle» › Run workflow on `main` → `cossack-kin-<version code>-<commit>.aab` (kept 30 days). Every run has a higher version code; the version name is `package.json`'s.
- [ ] **Internal testing track** — upload that bundle, add the testers, accept the opt-in link on the test device.
- [ ] **AdMob** — create the Android app (link it to the Play listing once published), one **rewarded** ad unit; both ids go into the GitHub secrets above, never into the repository.
- [ ] **AdMob › Privacy & messaging** — publish a **GDPR (EEA/UK/CH) consent message**; decide on the **US state regulations** message (recommended: yes); add the privacy-policy URL to the message.
- [ ] **AdMob › Blocking controls** — max ad content rating per `iarc.md` §3 (**TODO(owner)**; PG or T).
- [ ] **AdMob test device** — register the phone (Settings › Test devices) for any build with the real unit; debug builds use Google's test unit (`VITE_ADMOB_TEST=1`).
- [ ] **app-ads.txt** — host it at the root of the developer website listed in Play (needed for AdMob verification; can be the same site as the policy).
- [ ] **Privacy policy URL** — host `privacy-policy.md` (finished) at a stable public URL: SPEC §15 says GitHub Pages of a separate public repository or itch.io (the code repo is public too, but the policy needs a stable address apart from it). Put it in Play Console › App content and in AdMob, and in `src/content/links.ts` (`PRIVACY_POLICY_URL`, the in-app link — a release build refuses the placeholder).
- [ ] **App content forms** — Data safety (`data-safety.md`), Content ratings (`iarc.md`), Target audience (**13+**, decided 2026-12-15), Ads = Yes, Advertising ID = Yes.
- [ ] **Backup device check (lead, pre-release)** — after an ad has loaded: `adb shell run-as com.cossackkin.game ls shared_prefs` lists `CapacitorStorage.xml`; `adb shell bmgr backupnow com.cossackkin.game`, uninstall, reinstall → the game restores (progress and prefs back).
- [ ] **Audio in the background (lead + owner, M7-14; from M7-11)** — a **debug build** on the phone (record the device model and Android API level), sound on. In `chrome://inspect` → the WebView's console: `for (const e of ['visibilitychange', 'pagehide', 'pageshow']) addEventListener(e, () => console.log(e, document.visibilityState, new Date().toISOString()))` (`freeze` optional). Note the time of each action; the log must follow within ~1 s:
  - «Додому», then back; screen lock, then unlock → `hidden`, then `visible`; the sound fades out and stops, and fades back in on return;
  - while away: `adb shell pm list packages -U com.cossackkin.game` gives the uid (the appId is `appId` in `capacitor.config.ts` — read it, never change it); `adb shell dumpsys audio | grep -i "u/pid:<uid>"` shows no `state:started`;
  - calls with the game in the foreground: a heads-up incoming call declined, the same answered, a full-screen incoming call (screen locked). Record what the sound does in each. If it plays over a call, the owner decides in M7-14: accept it, or Q8 — `@capacitor/app` (`pause`/`resume` → the audio manager's `pause`/`resume`), a new dependency with its reason. The same fallback if `hidden` never arrives;
  - a rewarded ad (test unit): the sound fades before the ad, stays silent through the ad **and its end card**, and returns only after the close — rewarded, dismissed early, and failed (airplane mode).
- [ ] **Store listing** — paste the texts and upload the pictures of `listing.md`; «Contains ads · In-app purchases» appears from the declarations; closed testing requirement for new personal accounts (SPEC §15) — check current terms.

## Owner decisions (TODO(owner)) — recommended defaults
| # | Decision | Recommended default |
|---|---|---|
| 1 | Developer name and contact e-mail in the policy | the Play developer name; a dedicated support address (not a personal one) |
| 2 | Target audience | **Decided 2026-12-15: 13+** (SPEC §4.3: not for children; Families policy not applicable) |
| 3 | `allowBackup` | **Decided 2026-12-15: keep on with rules** — built M8-17b (`dataExtractionRules`/`fullBackupContent`, WebView localStorage only) |
| 4 | Tobacco answer / pipe-smoking art | **Decided 2026-12-15: keep the pipes, answer honestly as built**; change the art only if the certificate conflicts with the 13+ audience |
| 5 | Violence "references" answer | No (nothing is depicted or described); Yes only if the form offers a "mild/implied" tier and the owner prefers caution |
| 6 | `maxAdContentRating` | PG if rating ≤ PEGI 12 / E10+, else T |
| 7 | Data deletion question | No (we hold no data); the policy explains and gives the contact |
| 8 | Policy hosting | GitHub Pages of a small public repo (versioned, free, stable URL) |
| 9 | Ukrainian version of the policy | yes, before production (uk is the default store language) |

## Code gaps found while drafting (lead-developer, before production)
1. ~~**«Ad privacy» row in Settings**~~ — done M8-17b: Settings › «Конфіденційність» › «Конфіденційність реклами», shown only while UMP says `REQUIRED`; the adapter reads UMP's consent info once a session at launch (`refreshConsent`; not S1, not «Без реклами»), so the row is there before the first ad.
2. ~~**In-app privacy-policy link**~~ — done M8-17b: Settings › «Конфіденційність» › «Політика конфіденційності» → `PRIVACY_POLICY_URL` (`src/content/links.ts`). **TODO(owner):** put the hosted URL there; until then `pnpm check:dist --release` and the Android release tasks refuse the build.
3. ~~**Backup rules**~~ — done M8-17b: `dataExtractionRules` + `fullBackupContent` include only the game's own preferences (`CapacitorStorage.xml`, since M9-03); device check above.
4. **`maxAdContentRating`** — AdMob console (decision 6) or the plugin's initialize options (verify the field names against the installed typings).
5. ~~R8 strip of cdv-purchase `Log.d` token logs (ADR 021)~~ — done M9-10 (`proguard-rules.pro`; `android-debug.yml` checks the built code).
