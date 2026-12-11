# 022. Save v7: calendar, daily/weekly quests, ad caps, fair boost, shop and purchases cache in one bump

- Status: Accepted (owner, 2026-12-10: M8 plan Q3, Q5–Q9, Q11, Q15–Q17 = defaults; SPEC §3.9, §3.10, §9.3, §9.5)
- Date: 2026-12-10
- Amended by: [023](023-save-decode-in-a-boot-chunk.md) (2026-12-11, proposed) — the gate and migrations live in a boot-time chunk, not in `state.ts`/the start scripts; the gate rules below are unchanged
- Builds on: [012](012-raids-model.md), [018](018-prestige-resettlement-regalia-legacy.md), [019](019-save-v6-land-discriminated-village.md), [021](021-ads-billing-adapters-and-entitlements.md)

## Context
- M8 brings the daily calendar and daily/weekly quests forward from M6 (they are the free pysanky sources and three ad placements) together with ads and the shop. Each new persisted field needs a bump, a migration and a fixture; two bumps in one milestone double that work.
- M6 will still add placements (stork, news, visitors) and quest pool entries; those should not need another bump.
- Pysanky now have money value; the export is trusted only by checksum (SPEC §9.5); the quest day is monotone but a clock set forward gives a new day (SPEC §3.9).

## Decision
- **One bump, v6 → v7** (`006-v6-to-v7.ts`, fixtures `v7.json` + `v7-shop.json`):
  - `daily { step 0..6, claimedDay, doubledDay }` — the 7-day calendar; a missed day does not reset `step`.
  - `quests.daily { day, ids[3], base[3], claimed[3], bonus, rerolls { ad, pysanky } }`, `quests.weekly { week, ids[3], base[3], claimed[3], chest, doubled }`; picks by `hash32(seed, day|week)` among available pool entries (`requires`), ids stored; goals are only `count` over monotone `stats` — land-agnostic, so resettling carries them.
  - `ads { day, total, lastAt, counts: Partial<Record<AdPlacement, number>> }` — sparse, so M6 placements need no bump. Per-raid and per-week caps live in `RaidRoll.hurries` and `quests.weekly.doubled`.
  - `boosts { fairUntil }` — an `advance` breakpoint; source `fair` (appended last in `modifierSources`) is excluded from `steadyModifiers`, so rewards, loot and nets never double and the v6 net bounds hold.
  - `shop { owned, equipped, sinks { day, counts } }`; `purchases { granted ≤ 200 hex64, cache { noAds, starter, checkedAt } }` — a cache, never trusted over Play (ADR 021).
  - `RaidRoll.hurries 0..2`; `stats` += `pysankyEarned`, `pysankySpent`, `adsRewarded`, `calendarClaims`, `dailyClaims`, `weeklyClaims`, `tiersReached`.
- **Migration:** calendar at step 0, `claimedDay` −1; quests fresh for the migration day/week; ads/shop/purchases empty; `hurries` 0; `pysankyEarned` = current pysanky.
- **Gate:** `pysanky = pysankyEarned − pysankySpent` and ≤ 10⁶; tokens unique hex64; `hurries > 0` → `startedAt < returnAt ≤ startedAt + dur`; `fairUntil ≤ maxSeen + fairMaxSec`; counters ≤ content caps; days/weeks ≤ `dayAt(maxSeen, +840) + 1`.
- **Prestige:** every new field gets a `RESETTLE` row (all `carry`).
- **Offline ceiling:** the `offlineCapSec` fold clamps to 24 h explicitly (land 2 already reaches it); the sources window shows the cut.
- **Accepted risks:** a clock set forward yields pysanky days; an edited export can raise pysanky consistently. Both harm only revenue in an offline single-player game.

## Alternatives considered
- Two bumps (M8a, M8b) — double migration/fixture work for no isolation gain.
- Quest goals on buildings — would need per-land special cases on resettle.
- Fair boost inside `steadyModifiers` — doubles loot, nets and «Попутний вітер», and breaks the v6 net bound.
- Per-placement fixed fields — every M6 placement would force a bump.
- Server time / signed currency — contradicts ADR 003.

## Consequences
- Positive: one migration covers M8; M6 appends pool rows and placements without a bump; resettle stays a table walk.
- Negative / trade-offs: the soft pysanky gate is only a consistency check; the gate grows (hurries window, ledgers).
- Follow-ups: «Козацька казна» adds `cache.passUntil` (a bump) when it ships; stork/news/visitor placements and pool rows in M6.
