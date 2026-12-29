# 023. Save decode (gate + migrations) runs from a boot-time chunk, not the start scripts

- Status: Accepted (owner, 2026-12-11; proposed by architect at the M8-04 budget stop). Amends [022](022-save-v7-daily-ledgers-and-shop.md) (where the v7 gate lives) and the load path of SPEC §9.5
- Date: 2026-12-11
- Builds on: [002](002-pure-core-analytic-advance.md), [017](017-save-slot-choice-by-write-seq.md), [020](020-lazy-action-groups.md)

## Context
- Save v7 (M8-04) put prod start at 493 555 B: over the fixed 491 000 B ceiling and M8 AC 10 (487 000 B). Measured: v7 gate ≈ 5.0 KB, migration 006 ≈ 2.1 KB, content read only by the gate ≈ 3–5 KB; v1–v6 gate and migrations 001–005 are in the start too.
- `validateState` lives in `state.ts`, a start module; `decodeSave`/`chooseSave` are imported by `platform/saves.ts` `bootGame`, which is already `async` (`storage.load`). Every boot with a save runs envelope → migrations → gate before the first frame; a fresh game runs none of it.
- The ceiling is not raisable. Integrity must hold: a bad save is refused before it reaches the store or the saver.

## Decision
- **Split:** `core/save/gate.ts` (`validateState` + parsers + bound tables) and `core/save/decode.ts` + `load.ts` form the lazy chunk `save-gate`; migrations 001…N form `save-migrations`. `state.ts` keeps types, `STATE_VERSION`, shape constants, `createInitialState`; `save/encode.ts` (`encodeSave`, `exportSave`) stays in the start for the saver.
- **Core stays synchronous and pure:** `decodeSave(raw, chain)` / `chooseSave(a, b, chain)` take the migration chain as an argument; an older save with `chain = null` answers `needsChain` (not `migration`). Nothing in core awaits.
- **Boot (platform):** both slots empty → fresh game, no chunk. Otherwise `await import(save-gate)` (kicked off first thing in `main.tsx`, in parallel with the tab claim and debug load); any slot older than `STATE_VERSION` → `await import(save-migrations)` and choose again. The whole gate still runs before the first frame.
- **Chunk failure** (network, stale deploy after `chunkReload`) → boot state `unavailable`: no fresh game, saving disabled, a retry screen. Never a fresh game over an existing slot.
- **Rejected:** validating ledgers lazily when their module loads (the state would live and autosave unvalidated; a late refusal has no honest outcome); picking daily quests lazily (quest `base` would depend on chunk timing, not time); compacting the gate (≈ 1–2 KB, too little); raising the ceiling (excluded by the owner).
- **Guards:** start-imports test forbids static imports of `save/gate|decode|load|migrations`; `check:dist` adds `SAVE_GATE_CEILING_BYTES` (measured + 2 KB) next to the start ceiling; startup.spec pins which boots fetch `save-gate`/`save-migrations`.
- **Re-measured (2026-12-29, M6-15):** what the gate shares with the world and the ads is its own chunk `shared`, ahead of the gate's group, so a fresh boot — which needs `shared` anyway — never imports `save-gate`. The gate's own cost is `save-gate` alone: 22 540 B, ceiling 24 540; `shared` 9 824 B, ceiling 11 824 (`SHARED_CHUNK_CEILING_BYTES`), both measured + 2 KB. `check:dist` walks the static imports of all a fresh boot fetches (`BOOT_CHUNKS`, `checkBootGraph`); startup.spec fails when a boot fetches a chunk outside that list.

## Alternatives considered
- Lazy migrations only (≈ 9 KB) — leaves the v1–v7 gate in the start; too little margin for M8-05…M8-16.
- Async core decode (`await` inside core) — breaks the sync, pure core contract and every tool that decodes.

## Consequences
- Positive: an estimated 24–32 KB leave the start (target ≤ 472 000 B), margin for the rest of M8 and M6; an old save pays for migrations once per version; a fresh game loads no save code.
- Negative / trade-offs: the gate's bytes still parse on every boot with a save (now a tracked chunk budget, not the start budget) and cost one parallel fetch (local in Capacitor; measured on web, target ≤ +50 ms); a new boot state `unavailable`; tests, tools and transfer import the gate directly.
- Follow-ups: rules `save.md`/`platform.md`/`ui.md` (lead-developer, M8-04 PR); SPEC §9.5/§12.4 updated; M9 async Capacitor storage keeps the same contract.
