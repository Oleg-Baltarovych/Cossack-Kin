// @vitest-environment jsdom
// «Збереження не відкривається» (ADR 024, plan M8-04b AC 7): the refused save's way out — a copy in the export format,
// a retry, a start over through one destructive confirmation; a failed copy removes nothing and says so.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { importSave } from '../../../src/core/save/decode.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { createInitialState } from '../../../src/core/state.ts';
import type { RefusedBoot } from '../../../src/platform/saves.ts';
import { SaveRefused } from '../../../src/ui/components/SaveRefused.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A v7 save the gate refuses: pysanky held ≠ earned − spent. */
function refusedRaw(seq: number): string {
  const s = createInitialState({ seed: 3, now: 1_800_000_000_000 });
  return encodeSave({ ...s, currencies: { ...s.currencies, pysanky: 4 } }, seq);
}

const refused: RefusedBoot = { kind: 'unreadable', slot: 'b', raw: { a: refusedRaw(6), b: refusedRaw(7) } };
const status = (): string => screen.getByRole('status').textContent;

describe('SaveRefused', () => {
  it('an alertdialog naming the problem, the focus on «Зберегти копію»', () => {
    render(<SaveRefused refused={refused} reload={vi.fn()} startAnew={vi.fn()} />);
    const dialog = screen.getByRole('alertdialog', { name: 'Збереження не відкривається' });
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Зберегти копію' }));
  });

  it('a save from a newer game: «Онови гру», the same ways out (M9-03)', () => {
    const reload = vi.fn();
    render(<SaveRefused refused={{ ...refused, kind: 'newer' }} reload={reload} startAnew={vi.fn()} />);
    const dialog = screen.getByRole('alertdialog', { name: 'Онови гру' });
    expect(dialog.textContent).toContain('новіша версія гри');
    expect(dialog.textContent).not.toContain('помилк');
    for (const name of ['Зберегти копію', 'Почати заново']) expect(screen.getByRole('button', { name })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Спробувати ще' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('«Зберегти копію» downloads the refused slot in the export format: an import reads it to the same refusal', async () => {
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', { ...URL, createObjectURL: (b: Blob) => (blobs.push(b), 'blob:x'), revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    render(<SaveRefused refused={refused} reload={vi.fn()} startAnew={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти копію' }));
    // Dated by the save's own last play (2027-01-15), never by the clock.
    expect(names).toEqual(['cossack-kin-save-refused-2027-01-15.txt']);
    const text = await blobs[0]?.text();
    expect(importSave(text ?? '', MIGRATIONS)).toEqual({ ok: false, reason: 'invalid', seq: 7 });
    await waitFor(() => {
      expect(status()).toBe('Копію збережено файлом.');
    });
  });

  it('«Спробувати ще» reloads', () => {
    const reload = vi.fn();
    render(<SaveRefused refused={refused} reload={reload} startAnew={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Спробувати ще' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('«Почати заново» → a confirmation («Скасувати» first and focused, crimson last) → start over → reload', async () => {
    const reload = vi.fn();
    const startAnew = vi.fn(() => Promise.resolve('done' as const));
    render(<SaveRefused refused={refused} reload={reload} startAnew={startAnew} />);
    fireEvent.click(screen.getByRole('button', { name: 'Почати заново' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Почати заново?' });
    const buttons = [...confirm.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).toEqual(['Скасувати', 'Почати нову гру']);
    expect(document.activeElement?.textContent).toBe('Скасувати');
    fireEvent.click(screen.getByRole('button', { name: 'Почати нову гру' }));
    await waitFor(() => {
      expect(reload).toHaveBeenCalledTimes(1);
    });
    expect(startAnew).toHaveBeenCalledWith(refused.raw, false);
  });

  it('Esc or «Скасувати» goes back to the screen, nothing done', () => {
    const startAnew = vi.fn();
    render(<SaveRefused refused={refused} reload={vi.fn()} startAnew={startAnew} />);
    fireEvent.click(screen.getByRole('button', { name: 'Почати заново' }));
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(screen.getByRole('alertdialog', { name: 'Збереження не відкривається' })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Почати заново');
    fireEvent.click(screen.getByRole('button', { name: 'Почати заново' }));
    fireEvent.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(screen.getByRole('alertdialog', { name: 'Збереження не відкривається' })).toBeTruthy();
    expect(startAnew).not.toHaveBeenCalled();
  });

  it('a copy that fails: the line, a copy as a file offered, then «Почати без копії» forces', async () => {
    const reload = vi.fn();
    const startAnew = vi
      .fn<(raw: RefusedBoot['raw'], force: boolean) => Promise<'done' | 'copyFailed' | 'storage'>>()
      .mockResolvedValueOnce('copyFailed')
      .mockResolvedValueOnce('done');
    render(<SaveRefused refused={refused} reload={reload} startAnew={startAnew} />);
    fireEvent.click(screen.getByRole('button', { name: 'Почати заново' }));
    fireEvent.click(screen.getByRole('button', { name: 'Почати нову гру' }));
    expect(
      await screen.findByText('Не вдалося відкласти копію на пристрої. Спершу збережи копію файлом.'),
    ).toBeTruthy();
    // The focus is back on «Скасувати», never dropped to the body.
    expect(document.activeElement?.textContent).toBe('Скасувати');
    expect(screen.getByRole('button', { name: 'Зберегти копію' })).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Почати без копії' }));
    await waitFor(() => {
      expect(reload).toHaveBeenCalledTimes(1);
    });
    expect(startAnew).toHaveBeenLastCalledWith(refused.raw, true);
  });

  it('the status line is always in the tree, outside the scrolling body; empty until something happens', () => {
    render(<SaveRefused refused={refused} reload={vi.fn()} startAnew={vi.fn()} />);
    const line = screen.getByRole('status');
    expect(line.textContent).toBe('');
    expect(line.closest('[class*="scroll"]')).toBeNull();
  });

  it('while starting over runs: the buttons stay focused but answer nothing (aria-disabled)', async () => {
    let finish: (r: 'done' | 'copyFailed' | 'storage') => void = () => undefined;
    const startAnew = vi.fn(
      () =>
        new Promise<'done' | 'copyFailed' | 'storage'>((resolve) => {
          finish = resolve;
        }),
    );
    render(<SaveRefused refused={refused} reload={vi.fn()} startAnew={startAnew} />);
    fireEvent.click(screen.getByRole('button', { name: 'Почати заново' }));
    const ok = screen.getByRole('button', { name: 'Почати нову гру' });
    ok.focus();
    fireEvent.click(ok);
    expect(ok.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(ok);
    fireEvent.click(ok);
    fireEvent.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(startAnew).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alertdialog', { name: 'Почати заново?' })).toBeTruthy();
    finish('storage');
    expect(
      await screen.findByText(
        'Не вдалося почати заново: збереження не стирається. Твоє збереження лишилося на місці. Спробуй ще раз або онови гру.',
      ),
    ).toBeTruthy();
  });

  it('no refused text to offer: no «Зберегти копію» at all (never a false «file failed»)', () => {
    render(
      <SaveRefused
        refused={{ kind: 'unreadable', slot: 'a', raw: { a: null, b: refused.raw.b } }}
        reload={vi.fn()}
        startAnew={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Зберегти копію' })).toBeNull();
  });
});
