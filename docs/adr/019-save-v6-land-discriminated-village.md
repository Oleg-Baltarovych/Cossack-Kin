# 019. Save v6: the village discriminated by land id; land registry; lazy land data

- Status: Accepted (2026-12-04, with the owner's default answers Q1–Q18 of the M5 plan `docs/plans/2026-12-04-m5-lands-prestige.md`; built by M5-03 and M5-06; SPEC §9.3)
- Date: 2026-12-04

## Context
- SPEC §9.3 promised «village discriminated by id from M5». Today `VillageState` is Khortytsia-only: `levels: Record<FarmBuildingId, …>` with Khortytsia's ids, `mechanic: { kind: 'wind' }`, and `FarmBuildingId` is imported across core, UI, render and the simulator.
- Land 2 (Великий Луг, SPEC §3.7) has 8 other buildings, its own mechanic state (nets) and a bloom goal of its own.
- Start scripts are at 490 914 B of a 491 000 B prod ceiling (SPEC §12.4): no land's strings or layout may join the start chunk.

## Decision
- **Registry:** `content/lands.ts` exports `LANDS` (ordered by `number`) and `landOf(id)`; each `LandDef` names its building ids, numbers, Sich scale, passive, mechanic config and bloom goal. Core reads a land only through `landOf(state.village.id)` (the existing `villageOf` generalized).
- **State v6:** `village` is a union keyed by `id`:
  `{ id: 'khortytsia'; levels: Record<KhortytsiaBuildingId, number>; …; mechanic: { kind: 'wind'; stormsSurvived } }`
  `| { id: 'velykyi-luh'; levels: Record<LuhBuildingId, number>; …; mechanic: { kind: 'nets'; slots: readonly NetSlot[]; catchTotal } }`.
  New fields: `legacyTree` (sparse ranks), `completedVillages` (`{ id, levels, sichLevels, bloomedAt }[]` — levels kept for the view mode, Q8), `tribute: { claimedAt }`, `settings.autoBuy` («Господар» toggle, Q5), stats counters (`resettles`, `regaliaEarned`, `legacyRanks`, `netsSet`, `netsHauled`; `catchTotal` lives in the mechanic).
- **Migration 005 (v5 → v6):** village unchanged (still Khortytsia), empty tree and lands, `tribute.claimedAt = lastSeen`, `autoBuy` true, counters 0; `raids.pity` carried unchanged — from v6 the relic pity counts on `claimRaid`, not at start (M4 deferred #15, Q15, same bump). Fixture `v6.json` captured in land 2 by `capture-save --seed 7 --days 8`.
- **Gate:** building ids must be the land's own; mechanic kind must match the id; completed lands unique, below the current land's number, in order; `stats.resettles = completedVillages.length`; `regalia ≤ regaliaEarned`; legacy ranks `1…maxRank`, unknown ids dropped; `created ≤ tribute.claimedAt ≤ lastSeen`; net slots like raid slots (fixed length, closed slots `idle`, exact tone duration, time bounds, `set|ready` ≤ `netsSet − netsHauled`); culture ranks ≤ the overall `maxRankByLand` maximum (Q11).
- **Lazy land data:** land strings live in `i18n/locales/land.<id>.{uk,en}.json` (`addStrings`), loaded at boot for the saved land before the first frame and prefetched at bloom; the world layout/paths of a land are imported dynamically by render. Only the economy numbers of a land are in the start chunk.

- **As built (M5-06):** the gate takes «completed» as exactly the lands before the current one, in road order — this also rules out the rejected Q9 alternative (re-founding land 2 after leaving it). Regalia, legacy ranks, `catchTotal` and `netsSet` are bounded only loosely (held ≤ earned, Σ ranks ≤ counter, catch per net ≤ the richest water) by design: the threat model is local-only (an export is trusted, SPEC §9.5); revisit if regalia ever become purchasable.
- **As built (fixtures, M5-06/M5-08):** `v6.json` was captured in land 1 (no `resettle` existed yet at M5-06); the moved game is the second fixture `v6-land2.json` (`capture-save --land2`, land 2, a net `set`, Khortytsia in the lands, a legacy rank) with its own loading test. The net gate also bounds a stored net's catch (≤ the richest water) and ducats (≤ `netBaseDucats × max ducatMult`). SPEC §9.3.

## Alternatives considered
- One flat `levels: Record<BuildingId, number>` over all lands — illegal states representable (Khortytsia ids in land 2).
- Keeping every land's strings eager — breaks the start ceiling by several KB per land.
- A generic `mechanic: unknown` — loses type safety the gate and `advance` rely on.

## Consequences
- Positive: land 3–8 add a union member and a registry row, not a refactor; old saves load through one more step.
- Negative / trade-offs: a typed-id refactor across core/UI/render/sim before any feature (M5-03, behaviour byte-identical); boot awaits one small JSON for land ≥ 2.
- Follow-ups: `FarmBuildingId` becomes `BuildingId<L>`; the `/new-village` checklist drops `regaliaThreshold` (ADR 018).
