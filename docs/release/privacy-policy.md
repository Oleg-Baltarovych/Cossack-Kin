# Privacy policy — draft

> **Draft for M8-17** (architect, 2026-12-15). Everything below the line is the public text; publish it at a stable URL (`README.md`). Every statement must stay true to the shipped build — re-check against `data-safety.md` §0 before each release. `TODO(owner)` = owner decision; `TODO(M9)` = changes when the analytics SDK ships. Do not insert personal details here until the owner provides them. A Ukrainian translation (`uk`) is recommended for the store's main audience — **TODO(owner)**.

---

# Cossack Kin: Idle Village — Privacy Policy

**Effective date:** TODO(owner) · **Applies to:** the Android app «Козацький хутір: Idle» / "Cossack Kin: Idle Village" (`com.cossackkin.game`) on Google Play, and its web demo.

## 1. Who we are
The game is made and published by **TODO(owner): developer name as shown on the Google Play listing**. Contact: **TODO(owner): a contact e-mail address** (used only to answer your message).

## 2. The short version
- The game has **no accounts, no servers of its own and no chat.** Your progress is stored **on your device** (in the web demo — in your browser's local storage).
- The game itself does **not** send your data anywhere.
- The Android app shows **optional rewarded video ads** from Google AdMob. When ads are active, Google collects some device data (section 4). If you buy «No ads», the ad SDK is never started.
- Purchases are processed by **Google Play**. We never see your payment details.

## 3. What the game stores on your device
| What | Why | How long |
|---|---|---|
| Your game progress (buildings, currencies, raids, quests, settings such as language and your device's time-zone offset) | so you can continue playing | until you uninstall the app or use «Reset progress» |
| A copy of a save the game could not open, if that ever happens | so it is never lost and can be sent with a bug report | until «Reset progress» or uninstall |
| Device preferences (volume, reduced motion, larger text, vibration, whether you want notifications) | your settings | until uninstall |
| Reminders (only if you turned them on): when the last ones were due | so there are never more than two a day | about 2 days, then removed when new ones are planned |
| The reminders planned while you are away (their text and time), kept by the notification component of the app | so your phone can show them, also after a restart | until you open the game again |
| A record of your purchases: a one-way SHA-256 hash of each Google Play purchase token, and whether «No ads» / the starter pack is owned | to grant each purchase exactly once and keep it working offline | with your progress |

**Export / import.** In Settings you can export your progress as a text code (copied to the clipboard or saved as a file) and import it later. This happens only when you choose to, and the code goes only where you put it. The code contains your progress, your time-zone offset and the purchase-token hashes above — no name, no contact data, no payment data. Purchases themselves are not moved by an import: they are always re-checked with Google Play.

**Android backup.** Android may include your game progress and device preferences in your device's own backup to your Google account (and in a transfer to a new phone). Only the app's web storage (localStorage) is included — your progress and preferences; it may also hold small entries the ad provider keeps there. Caches and the ad provider's own files are not included. That backup is controlled by you and Google under Android's settings; we have no access to it.

## 4. Advertising (Google AdMob) — Android app only
- Ads are **rewarded only and shown only when you tap a «▶» button** to get a bonus. There are no banners and no ads that interrupt play. The web demo shows no ads.
- The ad service is provided by **Google** (Google Mobile Ads SDK and the User Messaging Platform). It starts only after your first play session, and **never if you own «No ads»**.
- When it runs, Google's SDK collects and shares with Google, for advertising, analytics and fraud prevention: your device's **advertising ID** and **app set ID**, your **IP address** (which can be used to estimate your **approximate location**), **interactions with ads** (app launch, taps, video views) and **diagnostic data** (crash logs, performance). This data is encrypted in transit. How Google uses it: [How Google uses information from sites or apps that use our services](https://policies.google.com/technologies/partner-sites) and [Google Privacy Policy](https://policies.google.com/privacy).
- **Consent.** Where the law requires it (for example in the EEA, the UK and Switzerland), the game asks for your consent through Google's consent form **before any ad is requested**, and ads are not loaded without the choice the law requires. You can change your choice later in **Settings › Privacy › Ad privacy** (shown where the law requires it).
- **Your controls on Android:** you can reset or delete your advertising ID in your device's settings (Settings › Privacy › Ads, or Google › Ads, depending on the device).

## 5. Purchases (Google Play)
- Purchases are made through **Google Play Billing**. Your payment details and purchase history are handled by Google under the [Google Play Terms](https://play.google.com/about/play-terms/) and the [Google Privacy Policy](https://policies.google.com/privacy); we do not receive them.
- The app receives from Google Play a purchase confirmation (product and token) to deliver what you bought. It keeps only the hash described in section 3 and does not send it anywhere.
- «Restore purchases» in Settings asks Google Play again what you own.

## 6. Children
TODO(owner) — the intended audience. **Recommended default (SPEC §4.3): the game is not directed at children under 13** — then use this paragraph:

> The game is not directed at children under 13, and we do not knowingly collect personal information from them. The game itself collects no personal information from anyone; the ad data described in section 4 is collected by Google.

Implications of the choice (for the owner, not for publication):
- **13+ (recommended):** Families policy does not apply; AdMob runs without child-directed tags; keep `maxAdContentRating` per the IARC result (`iarc.md` §3). Play may still ask whether the game "could unintentionally appeal to children" (pixel art) — answer honestly; if Play judges it appealing to children, it will require the mixed-audience path.
- **Includes under-13 (mixed audience or children):** Families policy applies — Families-certified ad SDK use only, `tagForChildDirectedTreatment` / `tagForUnderAgeOfConsent` for child users (which disables the advertising ID), `maxAdContentRating` **G**, an age screen before ads, no `AD_ID` for child users, teacher-approved/"Designed for Families" rules, and a different version of sections 4 and 6. This is a code change (lead) and a new plan, not a text edit.

## 7. Analytics
The current version of the game sends **no analytics** of its own. TODO(M9): if a future version adds analytics, it will be off until you consent where consent is required, will contain no names, contact details, payment amounts or order ids, and this policy will be updated before that version is released.

## 8. Notifications
If you say yes, the game shows reminders (for example "your squad has returned"). They are **local notifications** created on your device, only with your permission; no data leaves the device for them. You can turn them off in the game's Settings or in your phone's settings.

## 9. Your choices and deleting your data
- **In the game:** Settings › «Reset progress» deletes your progress and its kept copies from the device. Uninstalling the app deletes everything the game stored.
- **Ad data:** held by Google; use the advertising-ID controls above and Google's tools at [myadcenter.google.com](https://myadcenter.google.com/). We cannot access or delete it for you.
- **Purchases:** held by Google Play; see your Google account's order history.
- We hold no data about you on any server, so there is nothing for us to export or delete; you can still write to us (section 1) with any question.

## 10. Security
The game does not transmit your data. Google's ad and billing services use encrypted connections (TLS).

## 11. Changes to this policy
We will update this page when the game's data practices change (for example when analytics are added) and change the effective date above. Significant changes will be noted in the app's release notes.

## 12. Contact
TODO(owner): contact e-mail. Please write in Ukrainian or English.
