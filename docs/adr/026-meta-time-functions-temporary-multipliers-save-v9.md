# 026. Meta systems: time functions, temporary multipliers outside the fold, save v9

- Status: Accepted (owner, 2026-12-18: M6 plan Q1–Q16 = defaults; SPEC §2.6, §3.3, §3.9, §9.2, §9.3, §9.6)
- Date: 2026-12-18
- Builds on: [002](002-pure-core-analytic-advance.md), [009](009-discovery-calendar-story-beats-seeded-variety.md), [013](013-culture-heroes-modifier-sources.md), [020](020-lazy-action-groups.md), [022](022-save-v7-daily-ledgers-and-shop.md)

## Context
- M6 adds the stork, traveler buffs, news of the day, the fair's deal of the day, weather in the economy, seasons, holidays and achievements (plan `docs/plans/2026-12-18-m6-meta.md`). Each varies with time or with a one-off choice; offline must stay analytic (ADR 002) and nothing may be re-rolled by a reload.
- The SPEC sketch stored timers (`events: { storkNextAt, weather }`, `news: { day: string, choice }`) and named a time event `StorkSpawned`.
- `modifierSources` has no time; the fair day (M8-06) is the one time-varying multiplier, kept outside `steadyModifiers` so nets, rewards and loot do not double and the v6 net bound holds. The M5 note asked to widen the v6 gate if a temporary income bonus ever entered `modifierSources`.
- The start chunk is 473 159 B (ceiling 491 000, aim ≤ 487 000).

## Decision
- **Pure time functions, nothing scheduled is stored:** `weatherAt(seed, t)` (`clear | rain | fog`, 30-min slots merged with neighbours like the wind, weights independent of the season; a thunderstorm is a render variant of rain, winter rain is drawn as snow), `seasonAt(t, tzOffsetMin)` (local month), `holidayAt(t, tzOffsetMin)` (new church calendar of the OCU/UGCC: Коляда 24.12–06.01, Купала the night 23→24.06, Покрова 01.10; Easter by the Julian paschalion converted to the Gregorian date — 2026-04-12), `storkAt(seed, t)` (10-min slots, flight within the first 5 min → gaps 5–15 min), `dealOf(seed, day, land)`, and the M2 `visitorAt` with the day hours moved to content (render and core share them).
- **Temporary multipliers outside the fold:** weather, deal of the day, traveler buff and holiday are applied like the fair — on top of the fold in `collectModifiers` only, never `steadyModifiers`, never a `ModSource`; each boundary is an `advance` breakpoint; the sources window shows them as own fields (`weather`, `deal`, `visitor`, `holiday`). Nets fix their ducats at the steady income, so **the v6 net gate does not change**. Bonuses only, never a penalty; seasons change only the look.
- **Events:** `WeatherChanged { from, to }` from time (render/audio only, like `WindChanged`); **no `StorkSpawned`** — render reads `storkAt` through a selector, audio hears `WorldApp.onCue({ kind: 'stork', x })`. From actions: `StorkCaught`, `VisitorTapped`, `NewsAnswered`, `AchievementClaimed`; from time: `VisitorBuffEnded`.
- **Rolls:** the stork's reward is `hash32(seed, slot)` against content's pysanka chance — fixed per slot, so a reload changes nothing; one catch per slot; the stork, the traveler and the news never pay offline (actions need the live window at `lastSeen`).
- **Save v9 (`008-v8-to-v9.ts`, fixture `v9.json`), one bump for M6:** `stork { slot }`, `visitors { slot }`, `boosts.visitor { id, until, doubled } | null`, `news { n, day }` (answers so far, day of the last; news `n` waits until the local day is past `day` — never lost, never stacked), `achievements: AchievementId[]` (claimed, in order; unknown ids dropped), `stats` += `storks`, `newsAnswered`, `visitorBuffs`, `achievementsClaimed`. Ad placements `stork`, `news`, `visitor` use the sparse `ads.counts`/`ads.at` (no bump). Every field has a `RESETTLE` row, all `carry` — `boosts.visitor` too (M6-06 review: a buff is short, and a reset would take away one doubled by an ad). A new traveller's buff replaces the running one; buffs never stack (M6-08).
- **Gate:** slots ≤ the slot of `maxSeen`; `boosts.visitor.until ≤ maxSeen + (doubled ? 2 : 1) × buffSec`, a visitor with no buff in this build (unknown, or paid at once) → `null`; `news.n ≤ newsAnswered`, `news.day ≤ dayAt(maxSeen, +840) + 1`, `n > 0 ⇔ day ≥ 0`; achievements unique and ≤ `achievementsClaimed` ≤ their count, an unknown id dropped (if it comes back in a later build it is offered again — a re-offer, not a loss); each kept trace was counted (buff → `visitorBuffs`, stork slot → `storks`, news day → `newsAnswered`). Like ADR 022's, a consistency check, not anti-cheat. The `save-gate` ceiling becomes measured + 1.5 KB (M6-06: 29 059 → 30 559); the visitors' timetable is its own chunk `visitors` (world + gate).
- **Lazy group (ADR 020):** `applyMeta` (`catchStork`, `tapVisitor`, `answerNews`, `claimAchievement`) in `systems/meta-actions.ts`, views in `meta-selectors.ts`; the start holds only the time functions, breakpoints, multipliers and a cheap «news waiting» mark. Start budget for M6: Δ ≤ 4 500 B.
- **Holidays in M6:** calendar + effects from content (Коляда ×2 pysanky earned in play — not purchases, not «Дарунок»; Easter week — 3 pysanky dailies `requires: 'easter'`; Купала night glory ×1.5; Покрова glory ×2 for the day) + a banner and a few overlays. Carollers, hopak, parade, holiday music — M10.
- **Local time (M6-07 review):** holidays and the deal of the day follow the device's local date and zone (`settings.tzOffsetMin`); the weather follows UTC slots. Accepted bounded exposures, like ADR 022's day: Koliada ×2 on raid pysanky under a held device date — at most raids × `RAIDS.pysanky.max` extra, no worse than the forward-jump raid shortcut (SPEC §3.8); a zone change stretches a local-day holiday by ≤ 26 h (zones −12…+14). The calendar and daily pysanky are already clock-farmable by a forward jump (SPEC §3.9, accepted in M8). Kupala's hours (21:00→05:00) stay a hypothesis for M6-11.
- **Storks and a forward clock (owner, 2026-12-24, M6-08):** an accepted exposure — a clock moved forward lets the player catch storks back to back, about 21.6 pysanky per clock day skipped (144 slots × 15 %), double in Koliada; the cost is that the game stands still while the clock is behind `lastSeen` after moving it back. Offline game, no competition.

## Alternatives considered
- Stored timers (`storkNextAt`, current weather) — state that changes with time; offline would need step simulation or a re-roll path.
- Temporary bonuses as `ModSource`s — `modifierSources` would need time, `steadyModifiers` would carry them into nets/rewards, and the v6 net bound would widen.
- A `StorkSpawned` event from `advance` — a breakpoint every 5–15 min for a cosmetic, and offline batches full of spawns.
- Real seasons in mechanics (weather weights, frozen water) — the corridor would depend on the month a player starts.
- Two bumps (stork/visitors, then news/achievements) — double migration and fixture work.

## Consequences
- Positive: every M6 system is offline-exact and reload-proof; nets and rewards untouched; one migration.
- Negative / trade-offs: more `advance` segments (weather slots) — sim CPU to be measured (60 d ≤ 10 s); holidays make pacing depend on the start date (balance gate on a Коляда start); the core rule's single fair exception grows to five.
- Follow-ups: rules updated in M6-13 and M6-20 (`core.md`, `render.md`); holiday content M10.

## As built (M6-20)
- **Start budget:** 8 300 B instead of the 4 500 B above (owner, 2026-12-19 and 2026-12-24); 6 929 B used.
- **The overlays on the scene are not built:** M6 has the banner with an emblem only. Whether they move to M10 is the owner's decision.
- `TEMPORARY_MAX` caps the stack: a visitor's buff is cut to it, the rest is held by a content test.
