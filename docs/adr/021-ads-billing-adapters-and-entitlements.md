# 021. Ads and billing runtime: Capacitor 8 adapters, consent, grant-before-finish, entitlements from Play

- Status: Accepted (owner, 2026-12-10: M8 plan Q1, Q2, Q4, Q10, Q13, Q14 = defaults; SPEC §4.3, §4.4, §9.4)
- Date: 2026-12-10
- Builds on: [003](003-capacitor-web-first.md), [006](006-rewarded-only-ads.md), [010](010-shop-premium-currency-and-ad-free.md), [020](020-lazy-action-groups.md)

## Context
- M8 adds rewarded ads (M8a) and Play Billing (M8b). No backend (ADR 003); core is pure (ADR 002); the start bundle has 8 733 B headroom under a fixed 491 000 B ceiling.
- Checked 2026-12-10: `capacitor-plugin-cdv-purchase` 13.20 (MIT) builds on Play Billing Library 9.0.0 since 13.17 and declares Capacitor 6–8; `@capacitor-community/admob` 8.5.x targets Capacitor 8 (9.0.0, 2026-12-02, targets Capacitor 9 and moves Android to the Next-Gen SDK). Play deadlines for new apps/updates: PBL 8 — 2027-08-31, PBL 9 — 2028-08-31.
- M8 acceptance needs a device: PENDING, a kill between payment and save, a refund in Play Console — none can be proven in the web build.

## Decision
- **Stack:** Capacitor 8 (latest 8.x), `@capacitor-community/admob` 8.x, `capacitor-plugin-cdv-purchase` 13.20.x; exact versions, ≥ 3-day release age (ADR 008). Capacitor 9 in M9+, once the billing plugin declares it.
- **Android shell in M8:** a minimal debug `android/` and an internal-testing track; icon, splash, release signing, closed testing stay in M9. AdMob app/unit ids come from build config (test ids in dev); signing material never in the repo.
- **Loading:** native is detected by `globalThis.Capacitor?.isNativePlatform?.()` with no static import; `AdMobAds` and `PlayStore` are dynamic imports. The start bundle holds only interfaces and the `off` mocks.
- **Web:** prod uses `MockAds`/`MockStore` in mode `off` (no placements, no products, a line explaining purchases live in the Play build); dev/test use scripted mocks (`?ads=off|ready|fail|noads`, `?store=off|ok|pending|fail|refund`).
- **Ads:** one rewarded unit for all placements, loaded only when a placement becomes offerable; «▶» only when `isReady`. Core owns caps (`adOffer`, `adReward { placement, ref, proof }`); `proof: 'rewarded'` is sent only after the SDK reward callback, `proof: 'noAds'` only with the cached entitlement (core checks). A cancelled/failed show grants nothing.
- **Consent:** Google UMP before the first ad load, not before session 2, never for `noAds` owners (the ad SDK is not initialised for them); a privacy-options entry in Settings when UMP requires it.
- **`noAds`:** same daily caps, no 30 s cooldown between grants; «Забрати ×2» and «Забрати все ×2» replace «▶».
- **Purchase protocol:** `PURCHASED` → core `grantPurchase { productId, tokenHash, acknowledged }` (idempotent by `purchases.granted`; only an unacknowledged purchase is new — an acknowledged one restores its entitlements and cosmetics, never pysanky (M8-10 review); `tokenHash` = SHA-256 hex computed in platform) → `await saver.writeNow()` → `finish` (consume/acknowledge). `PENDING` grants nothing. Saving disabled → buying disabled. Boot (after the first frame): `owned()` → each unfinished purchase through the same path; `setEntitlements { noAds, starter, checkedAt }` from Play; a network failure keeps the cache. Import clears the cache. «Відновити покупки» re-runs the boot check (restores `noAds` and the starter cosmetics, never pysanky).
- **Prices:** only `formattedPrice` from Play; no price literal in `src/`; a product without a price is not shown.

- **As built (M8-07, review):** `AdsService` has no public `init` — consent and the SDK start lazily at the first offerable placement after the first session, never for `noAds`; the consent form at most once a session (retries only re-read the consent info); a failed consent/load retries after 60 s; `rewarded` needs the SDK reward event of that show (1 s grace after the show resolves); no new load until the shown ad is dismissed; Google's test unit, test requests and the UMP debug geography only with the explicit `VITE_ADMOB_TEST=1` opt-in (debug shell) — otherwise a real unit id or no ads; release Gradle tasks require a well-formed `admobAppId`.

- **Known edges (M8-10 review, accepted):** refunds are not clawed back — no backend; a refunded non-consumable loses its entitlement at the next successful Play check, a refunded basket keeps its pysanky (ADR 010). A basket bought at `PYSANKY_MAX` credits only the delta up to the bound (`earnPysanky`), and the token counts as granted. A consumable token trimmed out of the latest 200 would grant again if Play replayed it — Play never returns a consumed purchase.
- **Known edges (M8-11 review, accepted):** a purchase granted and saved but killed before `finish`, then opened on another device (or after a reinstall) with a fresh save, is granted there again — the token record lives only in the save (no backend); an imported old save that predates a grant of a still-unfinished purchase grants it once more on the next check, for the same reason. Play's own guard: an unfinished purchase is refunded after 3 days, so the window is short. The plugin's native code logs raw purchase tokens with `Log.d` (cdv-purchase 13.20.0 `PurchasePlugin.java`); M9 strips `Log.d`/`Log.i` in release with R8 `-assumenosideeffects` and adds Gradle dependency verification metadata. A failed consume stays «in progress» in the plugin until the app restarts (`mTokensToBeConsumed`): a basket whose consume failed is finished only at the next start, and Play refuses a repurchase of that basket until then (no in-session consume retry). Play's list may come back partial (the subscriptions' answer when the in-app query failed): a right is revoked only on two agreeing answers in one check; the plugin's single pending acknowledge/consume call means one call of a kind at a time (a timed-out one blocks the next until it settles).
- **As built (M8-11, review):** Play's purchase list is read only from a native `setPurchases` that arrives after our query (10 s, else no answer: the cache stays); the plugin's JS receipts are never read (an in-session `purchasesUpdated` marks the others consumed). `finish` = acknowledge/consume by product type, raced against 20 s, retried twice in the session; the next start retries anyway.

## Alternatives considered
- Capacitor 9 now — the billing plugin does not declare it yet; AdMob 9 is eight days old with an SDK switch.
- RevenueCat — third-party backend and fee; Capawesome Purchases — paid licence (ADR 010).
- Android shell only in M9 — M8's purchase/consent criteria would stay mock-only.
- Web prod with live mocks — free «ad» rewards would make every web player a `noAds` owner and skew the demo.
- Finish before save — a kill after `finish` loses a paid grant; Play refunds an unacknowledged purchase after 3 days, which is the safer failure.

## Consequences
- Positive: a paid item is granted exactly once across repeats, PENDING and kills; refunds revoke `noAds` at the next online start; nothing native touches the start bundle.
- Negative / trade-offs: device checks depend on the owner's Play Console/AdMob setup; consumable refunds stay undetected (accepted in ADR 010); a rewarded ad watched just before a kill is lost (no server-side verification).
- Follow-ups: verify the UMP method names from the installed typings (M8-07); take the billing plugin's next release if it ships the «`finish()` hang without connection» fix, else a timeout in `PlayStore`; Capacitor 9 and `@capacitor/app` in M9; Data safety / IARC / privacy-policy drafts (M8-17).

## Amendments
- 2026-12-13 (owner, M8-08): the first ad offer comes from game day 2 — the calendar's gate (`CALENDAR.opensOnGameDay`), not «the second return window» (SPEC §4.5 before): an exact count of return windows would need a new save field, while the game day is already persisted. «Без реклами» is not gated.
