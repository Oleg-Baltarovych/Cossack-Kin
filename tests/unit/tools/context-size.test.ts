// docs/CONTEXT.md is read first by every agent session, so it stays within its budget (CLAUDE.md «Orientation»).
// Byte counts by hand went wrong twice in M7 (Cyrillic is 2 bytes, «» and dashes 2–3): this measures the file.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The CONTEXT.md budget in UTF-8 bytes (20 KB). */
const CONTEXT_MAX_BYTES = 20_480;

describe('docs/CONTEXT.md', () => {
  it(`stays within ${String(CONTEXT_MAX_BYTES)} bytes`, () => {
    expect(readFileSync('docs/CONTEXT.md').byteLength).toBeLessThanOrEqual(CONTEXT_MAX_BYTES);
  });
});
