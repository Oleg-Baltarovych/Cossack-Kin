# 024. A save the game refuses (gate or migration) is kept and shown, never replaced by a fresh game

- Status: Accepted (owner, 2026-12-11: blocking screen, Settings row in M8-04b, uk-only boot screen, `newer` path → M9; architect, from the platform review of M8-04). Amends [023](023-save-decode-in-a-boot-chunk.md) (boot outcomes) and the slot table of SPEC §9.5
- Date: 2026-12-11
- Builds on: [017](017-save-slot-choice-by-write-seq.md), [022](022-save-v7-daily-ledgers-and-shop.md), [023](023-save-decode-in-a-boot-chunk.md)

## Context
- `decodeSave` fails in two different ways. **Damage**: `json` / `envelope` / `checksum` (storage or a hand edit broke the text). **Refusal**: the checksum is right (the game wrote the save whole), but `runChain` fails (`migration`) or `validateState` says no (`invalid`).
- Today both lead to `chooseSave` → `fresh/corrupt`: the raw text goes to `ck.save_damaged_*` (nothing in the UI reads it), a fresh game starts and autosave writes over slot a within 10 s, then slot b.
- Save v7 has many cross-field invariants (pysanky ledger, daily/weekly, ad caps, shop). A refusal with a valid checksum now most likely means **our** bug (a reducer that broke an invariant, a migration that throws), fixable by an update. Wiping that save is the worst outcome an idle game has. Genre practice: never lose progress silently; keep the data; give an honest way out (wait for the fix, export for a bug report, start over knowingly).

## Decision
- **Core:** a refusal carries its write number (`DecodeResult` failure `{ reason: 'migration' | 'invalid', seq }`). `chooseSave` adds `{ kind: 'unreadable', slot }` (slot = the refused one with the higher `seq`). Order: `newer` → `needsChain` → a readable slot (as now) → **any refused slot → `unreadable`** → damage only → `fresh/corrupt`. A refused slot beside a damaged or empty one is `unreadable` (the refused one is the real game).
- **One slot refused, the other readable:** load the readable one (it is one write behind — the saver alternates), notice `restored` as now, but `loaded` names `refused: Slot` and `bootGame` copies that raw text to `ck.save_refused_<slot>` (kept once: an existing copy is not replaced) **before** the saver may write over it.
- **`unreadable`:** `bootGame` returns no game and no saver (like the `null` of ADR 023): nothing is written, slots stay byte-identical across any number of boots. `main.tsx` shows the screen «Збереження не відкривається» from a lazy chunk `save-refused` (its failure → `SaveCodeError`, still no write). Three ways out:
  1. «Зберегти копію» — the refused raw text as the export format (base64 of UTF-8, a `.txt` via `<a download>`): a bug report today, an import into a fixed version tomorrow.
  2. «Спробувати ще» — reloads (after an app/web update the same slots load normally).
  3. «Почати заново» → one destructive confirmation (Скасувати first, crimson last) → both raw slots copied to `ck.save_refused_a/b` (replacing older copies: these are the progress), read back equal, then only `ck.save_a/b` removed, then reload → a normal fresh game. A failed copy removes nothing; the window says so and offers «Почати без копії».
- **Kept copy stays reachable:** Settings (lazy page) shows «Відкладене збереження» with «Зберегти файлом» while `ck.save_refused_*` exists. «Скинути прогрес» erases it with the other game keys (its text already says nothing is kept).
- **Unchanged:** damage (`json`/`envelope`/`checksum`) → `fresh/corrupt` + `ck.save_damaged_*`; `newer`/`tooLarge` → in-memory game, saving off; chunk failure → `SaveCodeError`; import of a refused file in Settings stays a typed refusal that writes nothing.
- **Tab lock:** the screen shows only in the tab that owns the game (claim comes first); a second tab sees `OtherTab`. «Почати заново» writes only from the owner.

## Alternatives considered
- **Like `newer`: a fresh in-memory game, saving off** (platform-review suggestion). Rejected as default: the player invests in a game that is silently not kept — a second loss on the next start. Kept as owner option Q1.
- **Load the refused state anyway, repaired** — a silent change of the save, hides our bug, breaks the gate's guarantee (ADR 023).
- **Reuse `ck.save_damaged_*`** — «first copy kept» would let an old damaged copy block the real progress; damage and refusal also need different player copy.

## Consequences
- Positive: no refused save is ever overwritten by the game; a player hit by our bug keeps the progress and has an export for support; an update heals it with no action.
- Negative: a new boot outcome and a lazy chunk; up to 2 × 256 K chars more in localStorage while a refused copy is kept; the screen shows in the start language (uk) like the other boot screens — the save's language is untrusted.
- As built (M8-04b review): a copy key is written only when its text differs; a different text first moves the kept one to `<key>_prev` (one level — an older `_prev` is replaced: accepted, documented loss of the third-newest copy). If the refused copy beside a readable slot cannot be written, the game boots with saving OFF (notice `unavailable`) — the saver's first write would otherwise overwrite the only copy; a damaged copy stays best-effort. «Почати заново» writes both copies, reads both back and checks each slot still holds the text it read (another tab, a late write) before removing it; a mismatch removes nothing (`copyFailed`). Settings offers every kept refused copy (current + `_prev`, both slots), newest `time.lastSeen` first, dated in the file name. A reset erases the `_prev` keys too (`GAME_KEYS`).
- **As built (M9-03, 2026-12-31):** a save from a newer game (or one too large to read) boots the same screen in its own words («Онови гру») instead of an unsaved game; `chooseSave` names its slot. «Почати заново» keeps it as a refused copy.
- **As built (M9-04, 2026-12-31):** on the phone every «Зберегти файлом» writes the text to the app's cache and opens the share sheet (`platform/shareFile.ts`, `@capacitor/filesystem` + `@capacitor/share`): the WebView has no downloads.
- Follow-ups: plan M8-04b.
