---
paths:
  - "src/core/save/**"
  - "tests/fixtures/saves/**"
---
# Save format rules — SPEC §9.5

- Envelope `{ version, seq, checksum, payload }` (`seq` = write counter, orders two slots with equal `lastSeen`; checksum = FNV-1a 32 over the payload string). `version` bumps on every change to the persisted shape (added/renamed/removed field, changed id, changed `Big` encoding).
- Slot choice (ADR 017): the higher `seq` wins, `lastSeen` only on a tie — never order slots by `lastSeen` first (import and a clock set back make the last write the earlier one). Every write goes through the saver, which continues `seq`.
- One migration per step: `src/core/save/migrations/NNN-vX-to-vY.ts`, pure function, registered in order. Use `/save-migration`.
- Every version has a fixture `tests/fixtures/saves/vN.json` captured from a real game state. Fixtures are immutable once committed (hook blocks edits) — they prove old saves still load. Migration code itself may be fixed if buggy.
- A second fixture of a version (e.g. `v6-land2.json`, a moved game) comes from the same tool with a flag (`capture-save --land2`), every step a real action; `save-fixtures` lists only `vN.json`, so the extra one needs its own loading test.
- Tests per migration: fixture vN → migrate → expected vN+1 shape; the full chain v1 → latest loads and passes `validateState`.
- Loading never throws at the player: corrupted slot → other slot → otherwise offer import / fresh start with an explanation.
- Damage ≠ refusal (ADR 024): `json`/`envelope`/`checksum` is damage; `migration`/`invalid` (whole checksum) is a refusal and carries the envelope `seq`. A refused slot is the real game: `chooseSave` never answers `fresh` over it (`unreadable`, or `loaded.refused` beside a readable slot). A new decode failure must be classified as one or the other, with a `chooseSave` test. Tests assert a refusal with `toMatchObject({ reason })` (it has `seq`).
- Save from a newer version (downgrade) → never overwrite it; tell the player to update.
- A land's `buildingIds` (order and set) is frozen once a v6 save can hold that land in `completedVillages` (levels are positional arrays): appending or reordering a building needs a migration.
- A bump moves the e2e rows that name «a save of this version» (`startup.spec` save chunks: current → `save-gate` only; `cold-start.spec`) to the new fixture; the old one becomes the migrated row.
- Gate tests validate the current version only: an old-version test walks the rest of the chain first (`migrate(x, N)`), never `validateState` on a vN payload.

## Save code chunks (ADR 023)
- The code that reads a save is never in the start: `save/gate.ts` (`validateState`), `decode.ts`, `load.ts`, `migrate.ts` are the `save-gate` chunk; `save/migrations/**` is `save-migrations` (vite.config groups, start-imports guard, `check:dist` `SAVE_GATE_CEILING_BYTES`). The start keeps `state.ts` (shape, `createInitialState`) and `encode.ts` (the saver). A start module imports them only as `import type`.
- Core stays synchronous: `decodeSave(raw, chain)`, `importSave(text, chain)` and `chooseSave(a, b, chain)` take the migration steps as an argument (`MIGRATIONS` from `migrations/index.ts`, or `null` = not loaded → an older save answers `needsChain`, never `migration`). Tools and tests pass `MIGRATIONS`; never give `decode.ts` a default chain (it would pull the steps into the gate chunk).
- A new gate parser reads content the start does not need: it lands in `save-gate` (priority below the start). Re-measure the gate chunk with the save bump and move its ceiling only with the reason in the commit.
- A module both the lazy world (`render`) and the gate import must not be left to `save-gate`'s group: the world would import `save-gate` and every fresh boot would fetch it. Add it to `SHARED_CHUNK` (vite.config, ahead of the gate's group). `check:dist` walks what a fresh boot fetches (`checkBootGraph`): a new chunk fetched without a tap goes into `BOOT_CHUNKS`. The test build hides the fault — look at `pnpm build`.
