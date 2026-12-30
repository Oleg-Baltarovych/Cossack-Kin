# 033. The first release has no analytics SDK and is signed in CI by hand

- Status: Accepted (owner, 2026-12-30: plan M9, Q1–Q9 as recommended)
- Date: 2026-12-30
- Amends: SPEC §13 (a real SDK in M9), [016](016-device-preferences-outside-game-state.md) and [021](021-ads-billing-adapters-and-entitlements.md) (their M9 follow-ups get an order).

## Context
- SPEC §13 planned an analytics SDK for M9. It needs a consent path of its own, a longer Data safety form and a privacy policy that says more, before anyone has played the game.
- Google Play lets a new personal account publish only after a closed test: 12 testers or more, 14 days in a row. The closed test is therefore the longest part of the release, and what comes before it must not grow.
- The development machine has no JDK or Android SDK; every APK so far came from CI, each signed with a throwaway key, so a phone cannot update one build over another.

## Decision
- **No analytics SDK in v1.** Installs, retention and crashes come from Play Console. The dev/test mock (`platform/analytics.ts`) and its typed events stay; production still carries none of it (`check:dist`).
- **The release bundle is built and signed in CI**, by a manual run on `main` only, in a protected GitHub environment. The owner makes the upload key, keeps its backup and enters the secrets; nobody else reads it. Play App Signing holds the app key.
- **Native storage comes before the first Play build:** the save and the preferences move to Capacitor Preferences while no player's progress depends on the move.
- Policy pages live in a small public repository of their own; the languages of v1 are Ukrainian and English.

## Consequences
- We do not see at which step a new player leaves. The closed test's feedback has to answer that; an SDK can follow as its own decision, consent first.
- Data safety and the policy may say that the game sends no analytics.
- Builds from Play's internal track share one signature, so a phone updates without an uninstall.

## Alternatives
- Firebase Analytics now: the funnel is worth having, but not before there are players.
- Signing on the owner's machine: needs a JDK and an SDK there, and one more manual procedure.
