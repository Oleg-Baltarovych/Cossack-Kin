// ADR 023: decoding is synchronous and takes the migration chain as an argument. Without it (null: the
// `save-migrations` chunk not loaded) an older save asks for it — never `migration`, which would make it look damaged
// and let a fresh game write over it; a save of this version needs no chain.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { chooseSave } from '../../../src/core/save/load.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { createInitialState, STATE_VERSION } from '../../../src/core/state.ts';

const raw = (name: string): string => readFileSync(`tests/fixtures/saves/${name}.json`, 'utf8').trim();
const OLDER = Array.from({ length: STATE_VERSION - 1 }, (_, i) => `v${String(i + 1)}`);
const T0 = 1_763_400_000_000;

describe('decodeSave(raw, chain) — the chain as an argument (ADR 023)', () => {
  it.each(OLDER)('%s without a chain answers needsChain; with it, it loads', (name) => {
    expect(decodeSave(raw(name), null)).toEqual({ ok: false, reason: 'needsChain' });
    expect(decodeSave(raw(name), MIGRATIONS).ok).toBe(true);
  });

  it('a save of this version needs no chain', () => {
    const r = decodeSave(raw(`v${String(STATE_VERSION)}`), null);
    expect(r.ok && r.state.version).toBe(STATE_VERSION);
  });

  it('a damaged older save is still damaged (checksum before the chain)', () => {
    const bad = raw('v6').replace(/"checksum":"[0-9a-f]+"/, '"checksum":"00000000"');
    expect(decodeSave(bad, null)).toEqual({ ok: false, reason: 'checksum' });
  });

  it('a hole in a given chain is a migration refusal, not needsChain', () => {
    expect(decodeSave(raw('v6'), MIGRATIONS.slice(0, -1))).toMatchObject({ ok: false, reason: 'migration' });
  });
});

describe('chooseSave(a, b, chain)', () => {
  const current = encodeSave(createInitialState({ seed: 1, now: T0 }), 3);

  it('an older slot without a chain asks for it, whatever the other slot holds', () => {
    expect(chooseSave(raw('v6'), null, null)).toEqual({ kind: 'needsChain' });
    expect(chooseSave(current, raw('v5'), null)).toEqual({ kind: 'needsChain' });
  });

  it('a newer save still blocks before the chain is asked for', () => {
    const newer = JSON.stringify({ version: STATE_VERSION + 1 });
    expect(chooseSave(raw('v6'), newer, null)).toEqual({ kind: 'newer', slot: 'b' });
  });

  it('with the chain, the same slots choose as before', () => {
    const choice = chooseSave(raw('v6'), null, MIGRATIONS);
    expect(choice.kind).toBe('loaded');
    expect(chooseSave(current, null, null)).toMatchObject({ kind: 'loaded', slot: 'a', seq: 3 });
  });
});
