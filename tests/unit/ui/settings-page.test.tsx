// @vitest-environment jsdom
// «Ще › Налаштування» (plan M4.5 UI-12, SPEC §10.5 / §6.8 / §9.5, Q1/Q3/Q9–Q13): every control changes what it names
// (GameState.settings or the device prefs), the switches are `role=switch` with a word for their state, the volumes
// are ranges with a value text; export copies or saves a file, import shows one window with the summary before it
// replaces the game, a refusal is its reason and writes nothing, the reset needs two windows; with saving off import
// and reset are disabled and say why.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { exportSave } from '../../../src/core/save/export.ts';
import { IMPORT_MAX_CHARS } from '../../../src/core/save/decode.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { DEFAULT_PREFS } from '../../../src/platform/prefs.ts';
import { createSaver, type BootNotice } from '../../../src/platform/saves.ts';
import type { CheckResult, Purchases } from '../../../src/platform/store.ts';
import { memoryStorage, webStorage, type StorageService } from '../../../src/platform/storage.ts';
import { GameUi } from '../../../src/ui/App.tsx';
import { SettingsPage } from '../../../src/ui/components/SettingsPage.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { appPrefs } from '../../../src/ui/prefs.ts';
import { openMorePage } from './morePage.ts';
import { TransferHostContext } from '../../../src/ui/transferHost.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { withOwnLevels } from '../core/land1.ts';

const T0 = 1_763_400_000_000;
const HOUR_MS = 3_600_000;

vi.stubGlobal('fetch', () => new Promise(() => undefined));

const game = (): GameState => createInitialState({ seed: 5, now: T0 });

/** Another game to import: other ducats, last played 3 hours before T0 (or after, `ahead`). */
const otherGame = (ahead = false): GameState => {
  const g = createInitialState({ seed: 9, now: T0 + (ahead ? 3 : -3) * HOUR_MS });
  return { ...g, currencies: { ...g.currencies, ducats: Big.from(12_345) } };
};

/**
 * The page over a game whose slot «a» already holds it (seq 1), so a write would show: `slots()` reads both slots for a
 * byte-for-byte compare. `storage` lets a test hold the erase of a reset.
 */
function mount({
  state = game(),
  enabled = true,
  notice = 'none',
  storage = memoryStorage(),
}: { state?: GameState; enabled?: boolean; notice?: BootNotice; storage?: StorageService } = {}) {
  void storage.save('a', encodeSave(state, 1));
  const saver = createSaver(storage, 'a', 1, enabled);
  const store: GameStore = createStore(state);
  const tree = (key: number) => (
    <GameProvider store={store} now={() => T0}>
      <TransferHostContext value={{ saver, notice }}>
        <SettingsPage key={key} />
      </TransferHostContext>
    </GameProvider>
  );
  const view = render(tree(0));
  const slots = async (): Promise<readonly (string | null)[]> => [await storage.load('a'), await storage.load('b')];
  /** The page again (a new instance): what the player gets after leaving and coming back. */
  const remount = (): void => {
    view.rerender(tree(1));
  };
  return { store, storage, slots, remount };
}

const checkedIn = (group: string) =>
  within(screen.getByRole('radiogroup', { name: group }))
    .getAllByRole('radio')
    .filter((b) => b.getAttribute('aria-checked') === 'true')
    .map((b) => b.textContent);

/** Navigator members a test replaces (jsdom has neither vibrate nor clipboard); put back after each test. */
const replaced: string[] = [];
function setNavigator(key: string, value: unknown): void {
  Object.defineProperty(navigator, key, { value, configurable: true, writable: true });
  replaced.push(key);
}

beforeEach(() => {
  act(() => {
    appPrefs().set({ ...DEFAULT_PREFS });
  });
});

afterEach(() => {
  cleanup();
  for (const key of replaced.splice(0)) Reflect.deleteProperty(navigator, key);
  vi.unstubAllGlobals();
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
});

describe('settings page: game settings and device prefs (UI-12)', () => {
  it('number format: the choice is GameState.settings.numberFormat', () => {
    const { store } = mount();
    expect(checkedIn('Формат чисел')).toEqual(['тис., млн']);
    fireEvent.click(screen.getByRole('radio', { name: 'K, M' }));
    expect(store.getState().settings.numberFormat).toBe('short');
    expect(checkedIn('Формат чисел')).toEqual(['K, M']);
  });

  it('language and number format are radiogroups like «Менше руху»: one tab stop, the arrows choose (UI-17)', () => {
    const { store } = mount();
    const format = screen.getByRole('radiogroup', { name: 'Формат чисел' });
    expect(
      within(format)
        .getAllByRole('radio')
        .map((r) => r.tabIndex),
    ).toEqual([0, -1]);
    fireEvent.keyDown(within(format).getByRole('radio', { name: 'тис., млн' }), { key: 'ArrowRight' });
    expect(store.getState().settings.numberFormat).toBe('short');
    expect(document.activeElement).toBe(within(format).getByRole('radio', { name: 'K, M' }));
    expect(checkedIn('Формат чисел')).toEqual(['K, M']);
    const lang = screen.getByRole('radiogroup', { name: 'Мова' });
    expect(checkedIn('Мова')).toEqual(['Українська']);
    expect(
      within(lang)
        .getAllByRole('radio')
        .map((r) => [r.tabIndex, r.lang]),
    ).toEqual([
      [0, 'uk'],
      [-1, 'en'],
    ]);
    // en is loaded in unit tests (setup/locales.ts): the arrow sets it at once.
    fireEvent.keyDown(within(lang).getByRole('radio', { name: 'Українська' }), { key: 'ArrowLeft' });
    expect(store.getState().settings.lang).toBe('en');
    expect(document.activeElement).toBe(within(lang).getByRole('radio', { name: 'English' }));
  });

  it('the look: a radiogroup Темна / Світла / Авто — the device pref, dark by default (ADR 030)', () => {
    mount();
    const look = screen.getByRole('radiogroup', { name: 'Вигляд' });
    const radio = (name: string) => within(look).getByRole('radio', { name });
    expect(radio('Темна').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(radio('Авто'));
    expect(appPrefs().get().look).toBe('auto');
    fireEvent.click(radio('Світла'));
    expect(appPrefs().get().look).toBe('light');
    fireEvent.click(radio('Темна'));
    expect(appPrefs().get().look).toBe('dark');
  });

  it('less motion: a radiogroup Система / Увімк. / Вимк. — the device pref, «Система» by default; arrows choose', () => {
    mount();
    const group = screen.getByRole('radiogroup', { name: 'Менше руху' });
    const checked = () =>
      within(group)
        .getAllByRole('radio')
        .filter((r) => r.getAttribute('aria-checked') === 'true')
        .map((r) => r.textContent);
    expect(checked()).toEqual(['Система']);
    // One stop in the tab order: the chosen one.
    expect(
      within(group)
        .getAllByRole('radio')
        .map((r) => r.tabIndex),
    ).toEqual([0, -1, -1]);
    fireEvent.click(within(group).getByRole('radio', { name: 'Увімк.' }));
    expect(appPrefs().get().motion).toBe('less');
    fireEvent.keyDown(within(group).getByRole('radio', { name: 'Увімк.' }), { key: 'ArrowRight' });
    expect(appPrefs().get().motion).toBe('full');
    expect(document.activeElement).toBe(within(group).getByRole('radio', { name: 'Вимк.' }));
    // Wraps around.
    fireEvent.keyDown(document.activeElement ?? group, { key: 'ArrowRight' });
    expect(appPrefs().get().motion).toBe('system');
    fireEvent.keyDown(document.activeElement ?? group, { key: 'ArrowLeft' });
    expect(checked()).toEqual(['Вимк.']);
    expect(group.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('larger text and vibration are switches with their state as a word', () => {
    setNavigator('vibrate', () => true);
    mount();
    const text = screen.getByRole('switch', { name: 'Більший текст' });
    expect(text.getAttribute('aria-checked')).toBe('false');
    expect(text.textContent).toBe('Вимк.');
    fireEvent.click(text);
    expect(appPrefs().get().text).toBe('large');
    expect(text.getAttribute('aria-checked')).toBe('true');
    expect(text.textContent).toBe('Увімк.');
    const vibration = screen.getByRole('switch', { name: 'Вібрація' });
    expect(vibration.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(vibration);
    expect(appPrefs().get().vibration).toBe(false);
  });

  it('a device that cannot vibrate: the switch is off, disabled, and says why', () => {
    setNavigator('vibrate', undefined);
    mount();
    const vibration = screen.getByRole('switch', { name: 'Вібрація' });
    expect(vibration).toHaveProperty('disabled', true);
    expect(vibration.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Цей пристрій не вібрує.')).toBeTruthy();
  });

  it('music and sounds: live ranges 0…10 with their name and value text; no «no sound yet» note (M7-03)', () => {
    mount();
    const music = screen.getByRole('slider', { name: 'Музика' });
    expect(music).toHaveProperty('disabled', false);
    expect(music.getAttribute('aria-valuetext')).toBe('7 з 10');
    expect(music.hasAttribute('aria-describedby')).toBe(false);
    expect(screen.queryByText(/Звуку в грі ще немає/u)).toBeNull();
    fireEvent.change(music, { target: { value: '3' } });
    expect(appPrefs().get().music).toBe(3);
    expect(music.getAttribute('aria-valuetext')).toBe('3 з 10');
    fireEvent.change(screen.getByRole('slider', { name: 'Звуки' }), { target: { value: '0' } });
    expect(appPrefs().get().sfx).toBe(0);
  });
});

describe('settings page: export, import, reset (UI-12)', () => {
  const status = (group: string) => within(screen.getByRole('group', { name: group })).getByRole('status').textContent;

  it('«Копіювати» puts the export on the clipboard; a refused clipboard says to save a file', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setNavigator('clipboard', { writeText });
    const { store } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Копіювати збереження' }));
    await waitFor(() => {
      expect(status('Збереження')).toBe('Збереження скопійовано.');
    });
    expect(writeText).toHaveBeenCalledWith(exportSave(store.getState()));
    writeText.mockImplementation(() => Promise.reject(new DOMException('denied', 'NotAllowedError')));
    fireEvent.click(screen.getByRole('button', { name: 'Копіювати збереження' }));
    await waitFor(() => {
      expect(status('Збереження')).toBe('Не вдалося скопіювати. Збережіть файлом.');
    });
  });

  it('«Зберегти файлом» downloads a .txt through a blob link', () => {
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (b: Blob) => (blobs.push(b), 'blob:save'),
      revokeObjectURL: () => undefined,
    });
    const clicks: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.download);
    });
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти файлом' }));
    expect(clicks).toEqual(['cossack-kin-save.txt']);
    expect(blobs[0]?.type).toBe('text/plain');
    // It cannot know the file landed: it says it was handed over and where to look.
    expect(status('Збереження')).toBe('Файл cossack-kin-save.txt віддано на завантаження — перевірте завантаження.');
    click.mockRestore();
  });

  it('a pasted bad text is refused with its reason: no window, the game and both slots as they were', async () => {
    const { store, slots } = mount();
    const before = store.getState();
    const slotsBefore = await slots();
    expect(slotsBefore[0]).not.toBeNull();
    fireEvent.change(screen.getByLabelText('Вставте збереження'), { target: { value: 'not a save' } });
    fireEvent.click(screen.getByRole('button', { name: 'Імпортувати' }));
    expect(status('Збереження')).toBe('Не імпортовано: це не збереження гри або воно неповне.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(store.getState()).toBe(before);
    expect(await slots()).toEqual(slotsBefore);
  });

  it('an empty field asks for a save first', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Імпортувати' }));
    expect(status('Збереження')).toBe('Спершу вставте збереження або відкрийте файл.');
  });

  it('a good text: one window with the land, the ducats and when it was played; «Так, імпортувати» replaces', async () => {
    const { store } = mount();
    const before = store.getState();
    fireEvent.change(screen.getByLabelText('Вставте збереження'), { target: { value: exportSave(otherGame()) } });
    fireEvent.click(screen.getByRole('button', { name: 'Імпортувати' }));
    const win = screen.getByRole('alertdialog', { name: 'Імпортувати гру?' });
    expect(win.textContent).toContain('Хортиця');
    expect(win.textContent).toContain('12,3 тис.');
    expect(win.textContent).toMatch(/3\u00a0години тому/u);
    // Its description is the warning alone (the summary is not read as part of it).
    expect(document.getElementById(win.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Поточна гра заміниться цією. Спершу експортуйте поточну, якщо хочете її зберегти.',
    );
    // Opened by a press, destructive: the focus is on «Скасувати».
    expect(document.activeElement).toBe(within(win).getByRole('button', { name: 'Скасувати' }));
    fireEvent.click(within(win).getByRole('button', { name: 'Так, імпортувати' }));
    await waitFor(() => {
      expect(status('Збереження')).toBe('Гру імпортовано.');
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(store.getState()).not.toBe(before);
    expect(store.getState().currencies.ducats.toString()).toBe(Big.from(12_345).toString());
  });

  it('«Скасувати» and Esc close the window and change nothing (the game and both slots)', async () => {
    const { store, slots } = mount();
    const before = store.getState();
    const slotsBefore = await slots();
    fireEvent.change(screen.getByLabelText('Вставте збереження'), { target: { value: exportSave(otherGame()) } });
    fireEvent.click(screen.getByRole('button', { name: 'Імпортувати' }));
    fireEvent.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Імпортувати' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(store.getState()).toBe(before);
    expect(await slots()).toEqual(slotsBefore);
  });

  it('a save «from the future» is flagged in the window (it freezes income until then)', () => {
    mount();
    fireEvent.change(screen.getByLabelText('Вставте збереження'), { target: { value: exportSave(otherGame(true)) } });
    fireEvent.click(screen.getByRole('button', { name: 'Імпортувати' }));
    const win = screen.getByRole('alertdialog');
    // A mark, the value and a line — not the colour alone.
    const row = within(win).getByText('у майбутньому').closest('div');
    expect(row?.hasAttribute('data-ahead')).toBe(true);
    expect(row?.textContent).toContain('!');
    expect(win.textContent).toContain('Це збереження датоване майбутнім часом');
  });

  it('a file past the import bound is refused unread; a good file opens the window', async () => {
    mount();
    const input = document.querySelector<HTMLInputElement>('input[type=file]');
    if (!input) throw new Error('no file input');
    // A real File that reports a size past the bound (making one that large would be slow); its text() is watched.
    const big = new File(['x'], 'big.txt', { type: 'text/plain' });
    Object.defineProperty(big, 'size', { value: IMPORT_MAX_CHARS + 1 });
    const text = vi.spyOn(big, 'text');
    fireEvent.change(input, { target: { files: [big] } });
    expect(text).not.toHaveBeenCalled();
    expect(status('Збереження')).toBe('Не імпортовано: текст завеликий для збереження гри.');
    const good = new File([exportSave(otherGame())], 'save.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [good] } });
    expect(await screen.findByRole('alertdialog', { name: 'Імпортувати гру?' })).toBeTruthy();
  });

  it('the paste field holds one char past the bound: a longer paste is still «too large»', () => {
    mount();
    expect(screen.getByLabelText('Вставте збереження').getAttribute('maxlength')).toBe(String(IMPORT_MAX_CHARS + 1));
  });

  it('reset: window 1 (warning, export first) → window 2 naming the action → a new game; the settings stay', async () => {
    const played: GameState = {
      ...game(),
      settings: { ...game().settings, numberFormat: 'short' },
      village: withOwnLevels(game().village, { field: 7 }),
    };
    const { store } = mount({ state: played });
    fireEvent.click(screen.getByRole('button', { name: 'Скинути прогрес' }));
    const first = screen.getByRole('alertdialog', { name: 'Скинути прогрес?' });
    expect(first.textContent).toContain('Спершу експортуйте гру');
    expect(
      within(within(first).getByRole('group', { name: 'Спершу експортуйте гру:' })).getByRole('button', {
        name: 'Копіювати збереження',
      }),
    ).toBeTruthy();
    expect(document.getElementById(first.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(
      /^Уся гра почнеться спочатку/u,
    );
    // «Скасувати» first and focused; the step on stands last.
    const choices = within(first).getAllByRole('button').slice(-2);
    expect(choices.map((b) => b.textContent)).toEqual(['Скасувати', 'Далі до скидання']);
    expect(document.activeElement).toBe(choices[0]);
    fireEvent.click(within(first).getByRole('button', { name: 'Далі до скидання' }));
    const second = screen.getByRole('alertdialog', { name: 'Скинути прогрес' });
    // Cancel on the second: nothing happened.
    fireEvent.click(within(second).getByRole('button', { name: 'Скасувати' }));
    expect(levelOf(store.getState().village, 'field')).toBe(7);
    fireEvent.click(screen.getByRole('button', { name: 'Скинути прогрес' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далі до скидання' }));
    fireEvent.click(screen.getByRole('button', { name: 'Так, скинути прогрес' }));
    await waitFor(() => {
      expect(levelOf(store.getState().village, 'field')).toBe(0);
    });
    expect(store.getState().settings.numberFormat).toBe('short');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('«Відкладене збереження» (ADR 024): only while a refused copy is kept; it downloads that copy; a reset erases it', async () => {
    mount();
    await act(() => Promise.resolve());
    expect(screen.queryByRole('group', { name: 'Відкладене збереження' })).toBeNull();
    cleanup();
    const kept = JSON.stringify({ version: 7, seq: 3, checksum: '00000000', payload: '{}' });
    localStorage.setItem('ck.save_refused_b', kept);
    // An older different copy (rotated to `_prev`) is offered too, dated by its own last play.
    const older = JSON.stringify({ payload: JSON.stringify({ time: { lastSeen: Date.UTC(2026, 5, 1) } }) });
    localStorage.setItem('ck.save_refused_b_prev', older);
    try {
      const blobs: Blob[] = [];
      vi.stubGlobal('URL', {
        ...URL,
        createObjectURL: (b: Blob) => (blobs.push(b), 'blob:x'),
        revokeObjectURL: vi.fn(),
      });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      mount({ storage: webStorage(() => localStorage) });
      const block = await screen.findByRole('group', { name: 'Відкладене збереження' });
      expect(
        within(block)
          .getAllByRole('button')
          .map((b) => b.textContent),
      ).toEqual(['Копія за 2026-06-01', 'Зберегти файлом']);
      fireEvent.click(within(block).getByRole('button', { name: 'Зберегти файлом' }));
      expect(atob((await blobs[0]?.text()) ?? '')).toBe(kept);
      expect(within(block).getByRole('status').textContent).toContain('cossack-kin-save-refused.txt');
      fireEvent.click(screen.getByRole('button', { name: 'Скинути прогрес' }));
      fireEvent.click(screen.getByRole('button', { name: 'Далі до скидання' }));
      fireEvent.click(screen.getByRole('button', { name: 'Так, скинути прогрес' }));
      await waitFor(() => {
        expect(screen.queryByRole('group', { name: 'Відкладене збереження' })).toBeNull();
      });
      expect(localStorage.getItem('ck.save_refused_b')).toBeNull();
      expect(localStorage.getItem('ck.save_refused_b_prev')).toBeNull();
    } finally {
      localStorage.clear();
    }
  });

  it('saving off (a newer save): import, open file and reset disabled, the field read-only, the page says why', async () => {
    const { slots } = mount({ enabled: false, notice: 'newer' });
    const slotsBefore = await slots();
    const field = screen.getByLabelText('Вставте збереження');
    expect(field).toHaveProperty('readOnly', true);
    expect(document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(
      /новішої версії/u,
    );
    for (const name of ['Імпортувати', 'Відкрити файл', 'Скинути прогрес'])
      expect(screen.getByRole('button', { name })).toHaveProperty('disabled', true);
    expect(screen.getAllByText(/^Імпорт і скидання вимкнені: збереження з новішої версії гри/).length).toBeGreaterThan(
      0,
    );
    const reset = screen.getByRole('button', { name: 'Скинути прогрес' });
    const reasons = (reset.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id));
    expect(reasons.map((r) => r?.textContent).join(' ')).toContain('новішої версії');
    // Export still works: the player can take the game away.
    expect(screen.getByRole('button', { name: 'Зберегти файлом' })).toHaveProperty('disabled', false);
    expect(await slots()).toEqual(slotsBefore);
  });

  it('unreadable storage: the other reason', () => {
    mount({ enabled: false, notice: 'unavailable' });
    expect(screen.getAllByText(/браузер не дає записувати збереження/).length).toBeGreaterThan(0);
  });

  it('en: the page and its windows read in English', () => {
    mount({ state: { ...game(), settings: { ...game().settings, lang: 'en' } } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset progress' }));
    expect(screen.getByRole('alertdialog', { name: 'Reset progress?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to reset' }));
    expect(screen.getByRole('button', { name: 'Yes, reset progress' })).toBeTruthy();
  });

  it('while a reset runs: Esc is swallowed (the window and the page stay); a second action is refused as busy', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const mem = memoryStorage();
    // The reset's erase waits until the test lets it go.
    const storage: StorageService = { ...mem, erase: () => held.then(() => mem.erase()) };
    const played: GameState = {
      ...game(),
      village: withOwnLevels(game().village, { field: 7 }),
    };
    const { store, remount } = mount({ state: played, storage });
    fireEvent.click(screen.getByRole('button', { name: 'Скинути прогрес' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далі до скидання' }));
    fireEvent.click(screen.getByRole('button', { name: 'Так, скинути прогрес' }));
    const win = screen.getByRole('alertdialog', { name: 'Скинути прогрес' });
    expect(win.getAttribute('aria-busy')).toBe('true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('alertdialog', { name: 'Скинути прогрес' })).toBe(win);
    expect(screen.getByRole('region', { name: 'Налаштування' })).toBeTruthy();

    // The player leaves and comes back while it runs: a new page, the same transfer — an import now is refused.
    remount();
    fireEvent.change(screen.getByLabelText('Вставте збереження'), { target: { value: exportSave(otherGame()) } });
    fireEvent.click(screen.getByRole('button', { name: 'Імпортувати' }));
    fireEvent.click(screen.getByRole('button', { name: 'Так, імпортувати' }));
    await waitFor(() => {
      expect(status('Збереження')).toBe('Зачекай: попередня дія ще триває.');
    });
    expect(levelOf(store.getState().village, 'field')).toBe(7);

    release();
    await waitFor(() => {
      expect(levelOf(store.getState().village, 'field')).toBe(0);
    });
    // Only the reset wrote: its new game, not the import's ducats.
    expect(store.getState().currencies.ducats.toString()).not.toBe(Big.from(12_345).toString());
    const written = [await mem.load('a'), await mem.load('b')].filter((x) => x !== null);
    expect(written).toHaveLength(1);
    expect(written[0]).toContain(String(store.getState().seed));
  });
});

describe('settings windows in the game UI (UI-12)', () => {
  it('the HUD and the sheet stay inert through reset 1 → 2, and come back when it is cancelled', async () => {
    const storage = memoryStorage();
    const saver = createSaver(storage, null, 0, true);
    render(
      <GameProvider store={createStore(game())} now={() => T0}>
        <TransferHostContext value={{ saver, notice: 'none' }}>
          <GameUi world={null} notice="none" />
        </TransferHostContext>
      </GameProvider>,
    );
    await openMorePage('Налаштування');
    const layer = () => document.querySelector('[inert]');
    expect(layer()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Скинути прогрес' }));
    const first = screen.getByRole('alertdialog', { name: 'Скинути прогрес?' });
    expect(layer()).not.toBeNull();
    expect(layer()?.contains(first)).toBe(false);
    fireEvent.click(within(first).getByRole('button', { name: 'Далі до скидання' }));
    expect(screen.getByRole('alertdialog', { name: 'Скинути прогрес' })).toBeTruthy();
    expect(layer()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(layer()).toBeNull();
  });

  // AC M4.5 6 (UI-16 finding): the window focused «Скасувати» before GameUi noted the opener, so the opener noted was
  // «Скасувати» itself — gone on close — and the focus fell to the page's body.
  const opens = [
    { opener: 'Скинути прогрес', title: 'Скинути прогрес?', steps: ['Далі до скидання'] },
    { opener: 'Скинути прогрес', title: 'Скинути прогрес?', steps: [] },
    { opener: 'Імпортувати', title: 'Імпортувати гру?', steps: [] },
  ] as const;
  for (const { opener, title, steps } of opens)
    for (const close of ['Esc', 'Скасувати'] as const)
      it(`«${opener}» ${steps.length > 0 ? '→ step 2 ' : ''}→ ${close}: the focus goes back to «${opener}»`, async () => {
        const saver = createSaver(memoryStorage(), null, 0, true);
        render(
          <GameProvider store={createStore(game())} now={() => T0}>
            <TransferHostContext value={{ saver, notice: 'none' }}>
              <GameUi world={null} notice="none" />
            </TransferHostContext>
          </GameProvider>,
        );
        await openMorePage('Налаштування');
        if (opener === 'Імпортувати')
          fireEvent.change(screen.getByLabelText('Вставте збереження'), { target: { value: exportSave(otherGame()) } });
        const button = screen.getByRole('button', { name: opener });
        button.focus();
        fireEvent.click(button);
        const win = screen.getByRole('alertdialog', { name: title });
        expect(document.activeElement).toBe(within(win).getByRole('button', { name: 'Скасувати' }));
        for (const step of steps) fireEvent.click(screen.getByRole('button', { name: step }));
        if (close === 'Esc') fireEvent.keyDown(window, { key: 'Escape' });
        else fireEvent.click(screen.getByRole('button', { name: 'Скасувати' }));
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: opener }));
      });
});

describe('«Відновити покупки» (M8-11, SPEC §4.4)', () => {
  const restoreIn = (purchases?: () => Promise<Purchases>) => {
    const saver = createSaver(memoryStorage(), null);
    const store = createStore(game());
    const host = purchases
      ? { saver, notice: 'none' as const, purchases, play: true }
      : { saver, notice: 'none' as const, play: true };
    render(
      <GameProvider store={store} now={() => T0}>
        <TransferHostContext value={host}>
          <SettingsPage />
        </TransferHostContext>
      </GameProvider>,
    );
    return within(screen.getByRole('group', { name: 'Покупки' }));
  };
  const purchasesSaying = (answer: CheckResult): (() => Promise<Purchases>) => {
    const p: Purchases = {
      reconcile: () => Promise.resolve(answer),
      buy: () => Promise.resolve('failed'),
      canBuy: () => true,
      products: () => Promise.resolve([]),
      idle: () => Promise.resolve(),
      onReport: () => () => undefined,
    };
    return () => Promise.resolve(p);
  };

  it.each<[CheckResult, RegExp]>([
    ['checked', /звірено з Google Play/],
    ['offline', /Google Play не відповів/],
    ['unsaved', /запис збережень вимкнено/],
    ['none', /лише у версії з Google Play/],
  ])('Play says %s: the line says so', async (answer, line) => {
    const group = restoreIn(purchasesSaying(answer));
    fireEvent.click(group.getByRole('button', { name: 'Відновити покупки' }));
    await waitFor(() => {
      expect(group.getByRole('status').textContent).toMatch(line);
    });
  });

  it('the purchases chunk fails to load: a retry line, the button works again', async () => {
    const group = restoreIn(() => Promise.reject(new Error('chunk')));
    const button = group.getByRole('button', { name: 'Відновити покупки' });
    fireEvent.click(button);
    await waitFor(() => {
      expect(group.getByRole('status').textContent).toMatch(/Спробуй ще раз/);
    });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it('while Play is asked: aria-disabled, the focus stays on the button, a second tap asks nothing (ui review M8-17b)', async () => {
    let answer: (r: CheckResult) => void = () => undefined;
    let asked = 0;
    const p: Purchases = {
      reconcile: () => {
        asked += 1;
        return new Promise<CheckResult>((r) => {
          answer = r;
        });
      },
      buy: () => Promise.resolve('failed'),
      canBuy: () => true,
      products: () => Promise.resolve([]),
      idle: () => Promise.resolve(),
      onReport: () => () => undefined,
    };
    const group = restoreIn(() => Promise.resolve(p));
    const button = group.getByRole('button', { name: 'Відновити покупки' });
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => {
      expect(asked).toBe(1);
    });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(button);
    await act(async () => {
      answer('checked');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(button.getAttribute('aria-disabled')).toBeNull();
    });
    expect(asked).toBe(1);
  });

  it('a page without the game purchases (no host): no Play here', () => {
    const group = restoreIn();
    fireEvent.click(group.getByRole('button', { name: 'Відновити покупки' }));
    expect(group.getByRole('status').textContent).toMatch(/лише у версії з Google Play/);
  });

  it('the web build (no store): no «Покупки» block at all (M8-12)', () => {
    render(
      <GameProvider store={createStore(game())} now={() => T0}>
        <TransferHostContext value={{ saver: createSaver(memoryStorage(), null), notice: 'none', play: false }}>
          <SettingsPage />
        </TransferHostContext>
      </GameProvider>,
    );
    expect(screen.getByRole('radiogroup', { name: 'Мова' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Покупки' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Відновити покупки' })).toBeNull();
  });
});
