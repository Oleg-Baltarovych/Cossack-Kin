// Which save to load from the two rotating slots (SPEC §9.5, rules/save.md; plan M1-13). Pure: the platform reads the
// raw strings, this decides. Both readable → the later write (higher `seq`: the saver counts every write and continues
// from the loaded slot), equal `seq` (saves not written by the saver) → the later `lastSeen` (ADR 017: an import or a
// clock set back gives the last write a smaller `lastSeen`); one damaged → the other, flagged; both damaged → a fresh
// game, flagged for the UI; a save from a newer game (or one too large to read: it may be one) in either slot → stop:
// nothing may overwrite it; an older save and no migration chain given → `needsChain` (ADR 023: the platform loads the
// `save-migrations` chunk and chooses again). A slot the game refused (whole checksum, but the chain or the gate said
// no — ADR 024) is the real game, never damage: beside a readable slot the readable one loads and `refused` names the
// other (the platform keeps its text before the saver may write over it); with no readable slot → `unreadable` (nothing
// is written). Part of the `save-gate` chunk with decode.ts.
import type { GameState } from '../state.ts';
import { decodeSave, type DecodeResult } from './decode.ts';
import type { Migration } from './migrate.ts';

export type Slot = 'a' | 'b';

export type LoadChoice =
  | {
      readonly kind: 'loaded';
      readonly state: GameState;
      readonly slot: Slot;
      readonly fallback: boolean;
      /** The loaded save's write number: the saver continues after it. */
      readonly seq: number;
      /** The other slot, when the game refused it (ADR 024): its text is kept before the saver writes over it. */
      readonly refused: Slot | null;
    }
  | { readonly kind: 'fresh'; readonly reason: 'empty' | 'corrupt' }
  /** `slot`: the one from a newer game (or too large to read); of two, `a` — the saver writes both within seconds. */
  | { readonly kind: 'newer'; readonly slot: Slot }
  /** A slot holds an older save and `chain` was null: choose again with the migration steps. */
  | { readonly kind: 'needsChain' }
  /** No readable slot and a refused one (`slot`: the later refused write): never a fresh game over it (ADR 024). */
  | { readonly kind: 'unreadable'; readonly slot: Slot };

export function chooseSave(a: string | null, b: string | null, chain: readonly Migration[] | null): LoadChoice {
  const da = a === null ? null : decodeSave(a, chain);
  const db = b === null ? null : decodeSave(b, chain);
  const blocks = (d: DecodeResult | null): boolean =>
    d !== null && !d.ok && (d.reason === 'newer' || d.reason === 'tooLarge');
  if (blocks(da) || blocks(db)) return { kind: 'newer', slot: blocks(da) ? 'a' : 'b' };
  const needs = (d: DecodeResult | null): boolean => d !== null && !d.ok && d.reason === 'needsChain';
  if (needs(da) || needs(db)) return { kind: 'needsChain' };
  const okA = da?.ok ? da : null;
  const okB = db?.ok ? db : null;
  // A refusal's write number (null: readable, damaged or empty).
  const refusedSeq = (d: DecodeResult | null): number | null => (d && !d.ok && 'seq' in d ? d.seq : null);
  const seqA = refusedSeq(da);
  const seqB = refusedSeq(db);
  if (okA && okB) {
    const tA = okA.state.time.lastSeen;
    const tB = okB.state.time.lastSeen;
    const slot: Slot = okB.seq > okA.seq || (okB.seq === okA.seq && tB > tA) ? 'b' : 'a';
    const pick = slot === 'a' ? okA : okB;
    return { kind: 'loaded', state: pick.state, slot, fallback: false, seq: pick.seq, refused: null };
  }
  // One readable slot: a fallback when the other one exists; `refused` when the game, not damage, said no to it.
  if (okA)
    return {
      kind: 'loaded',
      state: okA.state,
      slot: 'a',
      fallback: db !== null,
      seq: okA.seq,
      refused: seqB === null ? null : 'b',
    };
  if (okB)
    return {
      kind: 'loaded',
      state: okB.state,
      slot: 'b',
      fallback: da !== null,
      seq: okB.seq,
      refused: seqA === null ? null : 'a',
    };
  // No readable slot: a refused one is the game (the later write of two), never overwritten.
  if (seqA !== null || seqB !== null) return { kind: 'unreadable', slot: (seqB ?? -1) > (seqA ?? -1) ? 'b' : 'a' };
  return a === null && b === null ? { kind: 'fresh', reason: 'empty' } : { kind: 'fresh', reason: 'corrupt' };
}
