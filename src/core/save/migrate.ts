// The migration walker (SPEC §9.5, rules/save.md): runs a chain of steps over a raw payload. It lives with the decoder
// in the `save-gate` chunk; the steps themselves (`migrations/`) are the `save-migrations` chunk, handed in as an
// argument only when a save is older than this game (ADR 023) — so core stays synchronous.
import { STATE_VERSION } from '../state.ts';

export interface Migration {
  readonly from: number;
  readonly to: number;
  /** Raw payload of version `from` → raw payload of version `to` (validated after the whole chain). */
  readonly run: (raw: unknown) => unknown;
}

export type MigrateResult = { readonly ok: true; readonly value: unknown } | { readonly ok: false };

/** Walks `raw` from `version` up to `target` one step of `chain` at a time; a missing step is an error. */
export function runChain(
  raw: unknown,
  version: number,
  chain: readonly Migration[],
  target: number = STATE_VERSION,
): MigrateResult {
  let value = raw;
  for (let v = version; v < target;) {
    const step = chain.find((m) => m.from === v);
    if (!step || step.to <= v) return { ok: false };
    // A step that chokes on a damaged payload refuses the save; it never crashes the boot.
    try {
      value = step.run(value);
    } catch {
      return { ok: false };
    }
    v = step.to;
  }
  return { ok: true, value };
}
