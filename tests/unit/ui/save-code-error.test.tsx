// @vitest-environment jsdom
// ADR 023: the save code did not load — a screen with the reason and a retry (a reload), no game under it.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SaveCodeError } from '../../../src/ui/components/OtherTab.tsx';

afterEach(cleanup);

describe('SaveCodeError', () => {
  it('names the failure and retries by reloading', () => {
    const reload = vi.fn();
    render(<SaveCodeError reload={reload} />);
    expect(screen.getByRole('alertdialog', { name: 'Не вдалося завантажити гру' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Спробувати ще' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
