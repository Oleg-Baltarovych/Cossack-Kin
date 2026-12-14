// @vitest-environment jsdom
// A «Крамниця» icon (plan M8-13, code review): `Icon` with a lazy `sheet` keeps its box while the shop's sheet loads;
// when that sheet never comes it draws the start icon of M8-12 instead (`fallbackIcon`), and when no sheet comes at
// all it leaves nothing — never an empty box. Each case loads fresh modules: a sheet's state lives in its module.
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pending = (): Promise<Response> => new Promise<Response>(() => undefined);

async function renderShopIcon(): Promise<HTMLElement> {
  const { ShopIcon } = await import('../../../src/ui/components/ShopIcon.tsx');
  return render(<ShopIcon id="shop" />).container;
}

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a shop icon (lazy sheet)', () => {
  it('keeps its box, marked with its id, while the shop sheet loads', async () => {
    const fetchMock = vi.fn(pending);
    vi.stubGlobal('fetch', fetchMock);
    const box = await renderShopIcon();
    expect(box.querySelector('[data-icon="shop"]')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/shop\.json$/));
  });

  it("draws the M8-12 start icon when the shop's sheet never comes", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => (url.endsWith('shop.json') ? Promise.reject(new Error('offline')) : pending())),
    );
    const box = await renderShopIcon();
    await waitFor(() => {
      expect(box.querySelector('[data-icon="ducat"]')).not.toBeNull();
    });
    expect(box.querySelector('[data-icon="shop"]')).toBeNull();
  });

  it('leaves nothing when no sheet comes at all (no empty box)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );
    const box = await renderShopIcon();
    await waitFor(() => {
      expect(box.querySelector('[data-icon]')).toBeNull();
    });
    expect(box.innerHTML).toBe('');
  });
});
