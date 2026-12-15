// @vitest-environment jsdom
// «Налаштування › Конфіденційність» (M8-17b; SPEC §4.3, ADR 021, plan M8 AC 2; Play User Data policy): the privacy
// policy is always a link to `PRIVACY_POLICY_URL` in a new tab; «Конфіденційність реклами» shows only while the ads
// service says UMP requires the entry (Google's guidance), follows the service when that changes, opens the form through
// `showPrivacyOptions`, and a failure is a status line. The web mock never requires it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POLICY_PLACEHOLDER_MARKER, PRIVACY_POLICY_URL } from '../../../src/content/links.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { mockAds, type AdsService } from '../../../src/platform/ads.ts';
import { AdsContext } from '../../../src/ui/adsHost.ts';
import { SettingsPage } from '../../../src/ui/components/SettingsPage.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { POLICY_TODO_MARKER, releaseLeaks } from '../../../tools/lib/dist-leaks.ts';

const T0 = 1_763_400_000_000;

vi.stubGlobal('fetch', () => new Promise(() => undefined));

/** A native-like ads service whose UMP answer the test sets; `show` is what the privacy form does. */
function fakeAds(required: boolean, show: () => Promise<void> = () => Promise.resolve()) {
  const listeners = new Set<() => void>();
  let req = required;
  const showPrivacyOptions = vi.fn(show);
  const requiredCalls = vi.fn(() => req);
  const ads: AdsService = {
    isReady: () => false,
    showRewarded: () => Promise.resolve('failed'),
    rights: () => ({ noAds: false }),
    privacyOptionsRequired: requiredCalls,
    showPrivacyOptions,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const setRequired = (on: boolean): void => {
    req = on;
    for (const l of listeners) l();
  };
  return { ads, showPrivacyOptions, setRequired };
}

function mount(ads: AdsService | null) {
  const store = createStore(createInitialState({ seed: 5, now: T0 }));
  render(
    <GameProvider store={store} now={() => T0}>
      <AdsContext value={ads}>
        <SettingsPage />
      </AdsContext>
    </GameProvider>,
  );
  return within(screen.getByRole('group', { name: 'Конфіденційність' }));
}

afterEach(() => {
  cleanup();
});

/** The text of the elements an element's `aria-describedby` names (its accessible description). */
const description = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/u)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();

describe('settings › privacy: the policy link (M8-17b)', () => {
  it('is a link to PRIVACY_POLICY_URL that opens in a new tab, without an opener, described as opening the browser', () => {
    const block = mount(null);
    const link = block.getByRole('link', { name: 'Політика конфіденційності' });
    expect(link.getAttribute('href')).toBe(PRIVACY_POLICY_URL);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(description(link)).toBe('Відкриється в браузері.');
  });

  it('the address is https; the TODO(owner) placeholder is what a release refuses', () => {
    expect(PRIVACY_POLICY_URL).toMatch(/^https:\/\/[^/]+\.[a-z]+\//u);
    expect(POLICY_PLACEHOLDER_MARKER).toBe(POLICY_TODO_MARKER);
    // Until the owner sets the hosted address the release guard must fire on it; after, it must not.
    const placeholder = PRIVACY_POLICY_URL.includes(POLICY_PLACEHOLDER_MARKER);
    expect(releaseLeaks(`var u=\`${PRIVACY_POLICY_URL}\``).length > 0).toBe(placeholder);
  });
});

describe('settings › privacy: «Конфіденційність реклами» (M8-17b, AC 2)', () => {
  it('hidden while UMP does not require the entry; shown — and gone again — as the service says', () => {
    const { ads, setRequired } = fakeAds(false);
    const block = mount(ads);
    expect(block.queryByRole('button', { name: 'Конфіденційність реклами' })).toBeNull();
    act(() => {
      setRequired(true);
    });
    expect(description(block.getByRole('button', { name: 'Конфіденційність реклами' }))).toBe(
      'Змінити згоду на рекламу у формі Google.',
    );
    act(() => {
      setRequired(false);
    });
    expect(block.queryByRole('button', { name: 'Конфіденційність реклами' })).toBeNull();
  });

  it('a tap opens the form through showPrivacyOptions, once, the button off while it is open', async () => {
    let close = (): void => undefined;
    const { ads, showPrivacyOptions } = fakeAds(
      true,
      () =>
        new Promise<void>((r) => {
          close = r;
        }),
    );
    const block = mount(ads);
    const button = block.getByRole('button', { name: 'Конфіденційність реклами' });
    fireEvent.click(button);
    expect(showPrivacyOptions).toHaveBeenCalledTimes(1);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(showPrivacyOptions).toHaveBeenCalledTimes(1);
    await act(async () => {
      close();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect((button as HTMLButtonElement).disabled).toBe(false);
    });
    expect(block.getByRole('status').textContent).toBe('');
  });

  it('a form that fails to open is a status line; the next tap tries again and clears it', async () => {
    let fail = true;
    const { ads, showPrivacyOptions } = fakeAds(true, () =>
      fail ? Promise.reject(new Error('form unavailable')) : Promise.resolve(),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const block = mount(ads);
    fireEvent.click(block.getByRole('button', { name: 'Конфіденційність реклами' }));
    await waitFor(() => {
      expect(block.getByRole('status').textContent).toBe('Не вдалося відкрити форму. Спробуйте пізніше.');
    });
    fail = false;
    fireEvent.click(block.getByRole('button', { name: 'Конфіденційність реклами' }));
    await waitFor(() => {
      expect(block.getByRole('status').textContent).toBe('');
    });
    expect(showPrivacyOptions).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('the web mock (every mode) never requires it and the page never opens the form', () => {
    for (const mode of ['off', 'ready', 'fail', 'noads'] as const) {
      const ads = mockAds(mode, () => ({ noAds: false }));
      const show = vi.spyOn(ads, 'showPrivacyOptions');
      const block = mount(ads);
      expect(block.queryByRole('button', { name: 'Конфіденційність реклами' })).toBeNull();
      expect(block.getByRole('link', { name: 'Політика конфіденційності' }).getAttribute('href')).toBe(
        PRIVACY_POLICY_URL,
      );
      expect(show).not.toHaveBeenCalled();
      cleanup();
    }
  });
});
