# 017. The boot loads the last write: save slots ordered by `seq` first

- Status: Accepted (coordinator decision 2026-11-30; UI-05 reviews, plan `docs/plans/2026-11-29-m4.5-ui-refresh.md`)
- Date: 2026-11-30

## Context
- Two rotating slots `ck.save_a` / `ck.save_b` (SPEC §9.5, M1-13). The saver writes the slot that was not just loaded or written and stamps every write with `seq`, a counter that continues from the loaded slot, so the highest `seq` is always the last write.
- `chooseSave` ordered the slots by `lastSeen` first and used `seq` only to break a tie. That assumed `lastSeen` grows with every write.
- Import (UI-05) breaks that: the imported game is resumed to `now`, and when the device clock is behind the replaced game's `lastSeen` (a clock set back), the new write has the smaller `lastSeen`. A hard kill before the next save (≤ 10 s, or the pause) loaded the old game. Ordinary play after a clock set back has the same flaw: the writes made after the clock went back lose to the one from before it.
- The clock-cheat gates live in the state (`maxSeen`, `resume` → `clockBack`, the monotone quest day) and do not depend on which slot loads.

## Decision
- `chooseSave` picks the readable slot with the higher `seq`; equal `seq` (saves not written by this saver, e.g. hand-seeded or exported text) → the later `lastSeen`; a full tie → slot a.
- No version bump, no migration: `seq` has been in every envelope since v1 and the saver has always continued it.
- Every other rule stays: a newer or too-large slot blocks writes; one damaged slot → the other (flagged); both damaged → a fresh game.

## Alternatives considered
- Write both slots on import — two writes, and the old game's copy is gone before the new one is known good; does not fix play after a clock set back.
- Patch the imported `lastSeen` forward to beat the old slot — moves game time by hand (`lastSeen` must come only from `advance`), loses the gate's view of the real clock, and again leaves ordinary play unfixed.

## Consequences
- Positive: the boot loads the last write whatever the clock did — fixes import after a clock set back and ordinary play after one.
- Negative / trade-offs: trust moves to `seq`, which is only as good as the saver's counting; a slot seeded by hand with a large `seq` wins (tests and debug only — the slots are not an input surface).
- Follow-ups: SPEC §9.5 load table updated; CONTEXT §4 line; M9 async storage keeps `seq` monotone through a serialized write queue (rules/platform.md).
