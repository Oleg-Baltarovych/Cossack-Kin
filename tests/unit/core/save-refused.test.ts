// A save the game refuses (whole checksum, but the gate or a migration says no) is not damage (ADR 024, plan M8-04b
// AC 1–3): it carries its write number and the slot choice never answers «fresh» over it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { encodeSave, SAVE_VERSION } from '../../../src/core/save/encode.ts';
import { chooseSave } from '../../../src/core/save/load.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';

const T0 = 1_763_400_000_000;

function game(lastSeen = T0): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  return { ...s, time: { ...s.time, lastSeen, maxSeen: lastSeen } };
}

/** A v7 save the gate refuses: pysanky held ≠ earned − spent (a reducer that broke the ledger). */
function refusedV7(seq: number): string {
  const s = game();
  return encodeSave({ ...s, currencies: { ...s.currencies, pysanky: 3 } }, seq);
}

const v6 = readFileSync('tests/fixtures/saves/v6.json', 'utf8').trim();
const v6Seq = (JSON.parse(v6) as { seq: number }).seq;
const damaged = encodeSave(game(), 50).replace(/"checksum":"[0-9a-f]{8}"/, '"checksum":"00000000"');
const readable = (seq: number): string => encodeSave(game(T0 + seq), seq);

describe('decodeSave: a refusal carries its write number (ADR 024)', () => {
  it('the gate says no → «invalid» with the envelope seq', () => {
    expect(decodeSave(refusedV7(12), MIGRATIONS)).toEqual({ ok: false, reason: 'invalid', seq: 12 });
  });

  it('a migration that fails (a hole in the chain) → «migration» with the envelope seq', () => {
    expect(decodeSave(v6, [])).toEqual({ ok: false, reason: 'migration', seq: v6Seq });
  });

  it('damage carries no write number', () => {
    expect(decodeSave(damaged, MIGRATIONS)).toEqual({ ok: false, reason: 'checksum' });
  });
});

describe('chooseSave: a refused slot is the real game, never «fresh» (ADR 024 AC 1–3)', () => {
  it('both slots refused → unreadable, the slot with the higher seq', () => {
    expect(chooseSave(refusedV7(7), refusedV7(8), MIGRATIONS)).toEqual({ kind: 'unreadable', slot: 'b' });
    expect(chooseSave(refusedV7(9), refusedV7(8), MIGRATIONS)).toEqual({ kind: 'unreadable', slot: 'a' });
  });

  it('a migration refusal and a gate refusal → unreadable by seq too', () => {
    expect(chooseSave(v6, refusedV7(v6Seq + 1), [])).toEqual({ kind: 'unreadable', slot: 'b' });
  });

  it('refused beside damaged or empty → unreadable, the refused slot', () => {
    expect(chooseSave(damaged, refusedV7(3), MIGRATIONS)).toEqual({ kind: 'unreadable', slot: 'b' });
    expect(chooseSave(refusedV7(3), null, MIGRATIONS)).toEqual({ kind: 'unreadable', slot: 'a' });
    expect(chooseSave(null, refusedV7(3), MIGRATIONS)).toEqual({ kind: 'unreadable', slot: 'b' });
  });

  it('refused beside readable → the readable one loads as a fallback, naming the refused slot', () => {
    const r = chooseSave(refusedV7(10), readable(9), MIGRATIONS);
    expect(r.kind === 'loaded' && [r.slot, r.fallback, r.refused, r.seq]).toEqual(['b', true, 'a', 9]);
    const s = chooseSave(readable(9), refusedV7(10), MIGRATIONS);
    expect(s.kind === 'loaded' && [s.slot, s.fallback, s.refused]).toEqual(['a', true, 'b']);
  });

  it('readable beside damaged or empty, or both readable → nothing refused (as before)', () => {
    const r = chooseSave(damaged, readable(4), MIGRATIONS);
    expect(r.kind === 'loaded' && [r.slot, r.fallback, r.refused]).toEqual(['b', true, null]);
    const e = chooseSave(readable(4), null, MIGRATIONS);
    expect(e.kind === 'loaded' && [e.fallback, e.refused]).toEqual([false, null]);
    const both = chooseSave(readable(4), readable(5), MIGRATIONS);
    expect(both.kind === 'loaded' && [both.slot, both.refused]).toEqual(['b', null]);
  });

  it('«newer» and «needsChain» outrank a refusal; damage alone stays «fresh/corrupt», empty «fresh/empty»', () => {
    const future = JSON.stringify({ ...(JSON.parse(readable(1)) as object), version: SAVE_VERSION + 1 });
    expect(chooseSave(refusedV7(5), future, MIGRATIONS)).toEqual({ kind: 'newer', slot: 'b' });
    expect(chooseSave(refusedV7(5), v6, null)).toEqual({ kind: 'needsChain' });
    expect(chooseSave(damaged, 'not json', MIGRATIONS)).toEqual({ kind: 'fresh', reason: 'corrupt' });
    expect(chooseSave(null, null, MIGRATIONS)).toEqual({ kind: 'fresh', reason: 'empty' });
  });
});
