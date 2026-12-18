// The save migration chain (SPEC §9.5, rules/save.md; plan M1-13). One pure step per version bump,
// `migrations/NNN-vX-to-vY.ts`, registered here in order (use /save-migration). This module is the `save-migrations`
// chunk (ADR 023): only a save older than the game loads it, and hands `MIGRATIONS` to `decodeSave`/`chooseSave`.
import { runChain, type MigrateResult, type Migration } from '../migrate.ts';
import { V1_TO_V2 } from './001-v1-to-v2.ts';
import { V2_TO_V3 } from './002-v2-to-v3.ts';
import { V3_TO_V4 } from './003-v3-to-v4.ts';
import { V4_TO_V5 } from './004-v4-to-v5.ts';
import { V5_TO_V6 } from './005-v5-to-v6.ts';
import { V6_TO_V7 } from './006-v6-to-v7.ts';
import { V7_TO_V8 } from './007-v7-to-v8.ts';
import { V8_TO_V9 } from './008-v8-to-v9.ts';

export type { MigrateResult, Migration };

export const MIGRATIONS: readonly Migration[] = [
  V1_TO_V2,
  V2_TO_V3,
  V3_TO_V4,
  V4_TO_V5,
  V5_TO_V6,
  V6_TO_V7,
  V7_TO_V8,
  V8_TO_V9,
];

/** Walks `raw` from `version` up to `target` (the registered chain unless one is given; `runChain`). */
export function migrate(
  raw: unknown,
  version: number,
  chain: readonly Migration[] = MIGRATIONS,
  target?: number,
): MigrateResult {
  return runChain(raw, version, chain, target);
}
