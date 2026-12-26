// The balance gate over many seeds (SPEC §12.3; owner 2026-12-27, M6-11): the median of a row holds the window, an entry
// that never came fails whatever the median says, and a hard cap holds on every seed.
import { describe, expect, it } from 'vitest';
import { gateRows, type Check } from '../../../tools/lib/balance/report.ts';

const WINDOW = { min: 3, max: 5 };
const rows = (values: readonly (number | null)[]): Check[] =>
  values.map((value, i) => ({
    seed: i + 1,
    id: 'calendar smithy',
    target: 'S3–S5',
    actual: value === null ? 'never' : `S${String(value)}`,
    ok: value !== null && value >= WINDOW.min && value <= WINDOW.max,
    gate: true,
    median: { value, range: WINDOW },
  }));

describe('gateRows', () => {
  it('a few unlucky seeds pass while the median is inside; they are named in the row', () => {
    const [row] = gateRows(rows([2, 3, 4, 7, 4]));
    expect(row).toMatchObject({ id: 'calendar smithy', target: 'S3–S5', ok: true, outside: [1, 4] });
  });

  it('a median outside fails, on either side and between two middle seeds', () => {
    expect(gateRows(rows([6, 6, 4]))[0]?.ok).toBe(false);
    expect(gateRows(rows([2, 2, 4]))[0]?.ok).toBe(false);
    expect(gateRows(rows([4, 5, 6, 7]))[0]?.ok).toBe(false);
    expect(gateRows(rows([4, 5, 5, 7]))[0]?.ok).toBe(true);
  });

  it('one seed that never saw the entry fails the row', () => {
    expect(gateRows(rows([4, 4, 4, null]))[0]).toMatchObject({ ok: false, outside: [4] });
  });

  it('a row without a median is a cap: one seed over it fails; report rows are left out', () => {
    const cap = (seed: number, ok: boolean, gate = true): Check => ({
      seed,
      id: 'raidActions',
      target: '≤ 4',
      actual: ok ? '4' : '5',
      ok,
      gate,
    });
    expect(gateRows([cap(1, true), cap(2, true)])[0]?.ok).toBe(true);
    expect(gateRows([cap(1, true), cap(2, false)])[0]).toMatchObject({ ok: false, outside: [2] });
    expect(gateRows([cap(1, false, false)])).toEqual([]);
  });
});
