// @vitest-environment jsdom
// The save notice (SPEC §9.5) answers Esc and «Назад» like «Гаразд» (UI-04): it is on the back stack while shown.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { BootNotice } from '../../../src/ui/components/BootNotice.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';

const NOW = 1_763_400_000_000;

function mount(notice: 'restored' | 'none', onClose: () => void): void {
  render(
    <GameProvider store={createStore(createInitialState({ seed: 1, now: NOW }))} now={() => NOW}>
      <BootNotice notice={notice} onClose={onClose} />
    </GameProvider>,
  );
}

afterEach(cleanup);

describe('BootNotice', () => {
  it('Esc closes it once', () => {
    const onClose = vi.fn<() => void>();
    mount('restored', onClose);
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('nothing to say: not on the stack, Esc stays with the page', () => {
    const onClose = vi.fn<() => void>();
    mount('none', onClose);
    const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});
