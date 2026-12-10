# 018. Prestige: bloom, resettlement, regalia formula, legacy tree, lands of the kin

- Status: Accepted (2026-12-04; the owner took every default answer Q1–Q18 of the M5 plan `docs/plans/2026-12-04-m5-lands-prestige.md`; recorded in SPEC §3.6 by M5-01)
- Date: 2026-12-04

## Context
- SPEC §2.2, §2.3, §3.6, §3.7, §14 (M5): a land blooms (all farm ≥ 50, every open Sich building ≥ 25, the land goal); the player may move to the next land, earning «Клейноди» (regalia) for the Родове дерево; finished lands become «Землі роду» paying tribute.
- Constraints: pure core, one analytic `advance` (ADR 002); every buff is a `ModSource` (ADR 013); preview = grant (ADR 012 spirit); `pnpm balance --check` must hold land 1 at 4–6 days and land 2 at ×1.3–1.5 of land 1 (§2.3).
- Genre practice: a prestige reset must show what you gain *before* you press, why waiting gives more, and must never hit a wall where nothing is worth doing.

## Decision
Resettlement is one core action `resettle` (allowed only when `bloomStatus.reached` and a next land exists in the build), with a pure preview selector that the action uses verbatim.
- **Regalia:** `regalia = floor(PRESTIGE.regaliaMult × sqrt(lifetimeDucats / (land.scale × PRESTIGE.regaliaBase)))` (SPEC formula; `regaliaMult` 10 and `regaliaBase` in `content/prestige.ts`; one global base — the land's `scale` already normalizes). Granted only on `resettle`. Preview: «+N зараз», «наступний клейнод за X дукатів» (closed-form inverse, `ceil`), and the formula in words.
- **Carry / reset** (SPEC §3.6, single source `RESETTLE` table in content, property-tested; Q3): carry glory, culture, heroes, relics, pysanky, regalia, infantry, legacy tree, story, chores, stats, settings, raid slots as they are; reset ducats (to the new land's start + legacy), farm and Sich levels, the land mechanic, the land's quest chain (first step of the new land); credit first: `returnReport` (`creditReport`) and the pending tribute (`claimedAt = lastSeen`). One confirm window with the summary.
- **Legacy tree** (`content/legacy-tree.ts`, Q5): 4 ranked nodes bought with regalia (`base × growth^rank`, `number`), no prerequisites, whole tree visible, no respec, sparse `legacyTree` record: «Слава роду» (+% all income), «Скриня предків» (start ducats × `land.scale`, applied at `resettle`), «Тиха пристань» (+1 h offline cap per rank, total ≤ 24 h), «Господар» (auto-buy the cheapest farm building ×1 every `LEGACY.autoBuySec` **only while the game is open** — a pure `autoBuyStep(state, now)` called by the store, never by `advance`; toggle `settings.autoBuy`). Effect nodes are `ModSource`s of a new kind `legacy` (appended last). No «+1 raid slot» node in M5 (Q6: decided with the M8 plan — the 3rd slot is an M8b pysanky sink and `raidActionsMax` 4 assumes 2 slots).
- **Lands of the kin:** `completedVillages` stores each finished land with its final levels (for the view mode, Q8). Tribute = source kind `lands` (`+PRESTIGE.tributeIncomeShare` income per land) + glory: `min(lastSeen − claimedAt, tributeCapSec)` × lands × `tributeGloryMinPerHour` minutes of steady glory per hour (scale-independent, Q7), granted by the action `claimTribute` (no `advance` breakpoint needed — the pool is a pure function of time).
- **End of the MVP path (Q9):** with lands 1–2 in the build, land 2's bloom gives the beat «Шлях до моря»; `resettle` refuses `noNextLand` and the card says the road opens in an update; the regalia preview keeps growing and is granted on the move to land 3 (M10+).
- **«Край» tab (Q10):** opens with the church in land 1, always from land 2 (replaces «opens with bloom»).
- **Glory prices scale with the land:** Sich, culture and hero glory prices × `land.gloryScale` (one rule), so carried glory never buys a new land instantly.
- Events: `Resettled { from, to, regalia }`, `LegacyBought { id, from, to }`, `TributeClaimed { glory }`; all from actions only; autosave immediately after each; mock analytics `village_bloom`, `village_move`, `legacy_buy`, `tribute_claim` (SDK in M9, Q17).

- **As built (M5-05…M5-16; SPEC §3.6 «Як збудовано в M5»):** `RESETTLE` gained a fourth rule `grow` (kept, and the move adds by its `how`: credits, regalia, appendLand, counters); `regaliaBase` 4e11, `regaliaMax` 10⁶; «Тиха пристань» has one rank (land 2 reaches 23 h of the 24 h cap); the «Край» dot is derived reason bits (`tabMarks.krayWhy`), lit again only for a new bit per session (UI memory); haptics never fire for «Господар» buys (`onEvents(…, byPlayer)`, M5-18).

## Alternatives considered
- Per-land `regaliaThreshold` (the `/new-village` checklist) — redundant with `scale`; one base keeps the formula readable in the UI.
- Regalia granted continuously or at bloom — removes the «stay longer for more» choice the SPEC wants.
- Resetting heroes/culture — contradicts SPEC §3.6 and punishes the glory economy.
- Tribute as ducats — useless after the ×1000 land scale (SPEC §3.6).
- Offline auto-buy for «Господар» — would make `advance` buy, breaking the analytic offline (ADR 002). Deferring the node to M9 — rejected, online-only is honest and stated in the UI.
- Re-founding land 2 after its bloom — a fake repeat; the disabled card with a reason is honest (Q9).

## Consequences
- Positive: the reset is fully previewable and test-provable (preview = grant); every bonus appears in the sources window; no new `advance` breakpoint.
- Negative / trade-offs: glory prices scale per land (a SPEC rule change, §3.2.1/§3.5); the bot needs a resettle and legacy policy.
- Follow-ups: the raid-slot legacy node waits for the M8 slot count decision (Q6); land 3 enables `resettle` from land 2 (M10).
