// @vitest-environment jsdom
// A «Ще» page's windows (UI-12, ui/pageWindow.ts): GameUi counts the open ones — two that overlap for a moment (one
// closing as the next opens) keep the HUD and the sheet inert until the last one closes.
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePageWindowCount } from '../../../src/ui/pageWindow.ts';

describe('usePageWindowCount', () => {
  it('open while any window reports open; closed only when the last one closes', () => {
    const { result } = renderHook(() => usePageWindowCount());
    expect(result.current.open).toBe(false);
    act(() => {
      result.current.report(true);
      result.current.report(true);
    });
    expect(result.current.open).toBe(true);
    act(() => {
      result.current.report(false);
    });
    expect(result.current.open).toBe(true);
    act(() => {
      result.current.report(false);
    });
    expect(result.current.open).toBe(false);
  });

  it('report is stable across renders (a window effect depends on it)', () => {
    const { result, rerender } = renderHook(() => usePageWindowCount());
    const first = result.current.report;
    act(() => {
      first(true);
    });
    rerender();
    expect(result.current.report).toBe(first);
  });
});
