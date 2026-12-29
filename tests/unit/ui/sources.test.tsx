// @vitest-environment jsdom
// «… — джерела» (plan M4-14, §0.1 П3, Q15): a tap on the HUD income or glory, the army's power or the offline limit
// opens a window with every source of that number from core `modifierBreakdown` — no zero rows, the rows add up to
// «Разом» (`shownTotal`; a time field from its base to the limit the game uses). It focuses «Закрити», Esc closes it and
// the focus comes back to the number. The raid card names who shortens the raid, a node's price who lowers it, and
// «Ще раз» reads the time its start would roll.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { KHORTYTSIA_BUILDING_IDS } from '../../../src/content/villages/khortytsia.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { Big } from '../../../src/core/big.ts';
import { modifierBreakdown, sourcesAmount, type ModifierBreakdown } from '../../../src/core/sources-selectors.ts';
import { kharchView } from '../../../src/core/hud-selectors.ts';
import { defenceView } from '../../../src/core/selectors.ts';
import { raidSlotsView } from '../../../src/core/raid-selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { raidTier } from '../../../src/core/systems/raids.ts';
import { formatBig, formatDuration, t } from '../../../src/i18n/index.ts';
import { GameUi } from '../../../src/ui/App.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { openMorePage } from './morePage.ts';
import { preloadRaidUi } from '../../../src/ui/raidChunks.ts';
import { land1 } from '../core/land1.ts';
import { applyRaids } from '../../../src/core/systems/raids-actions.ts';

const T0 = 1_763_400_000_000;

vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
vi.spyOn(console, 'warn').mockImplementation(() => undefined);

afterEach(cleanup);
// The «Походи» block (the army power) is a lazy chunk GameUi preloads once the world is ready (M5-02): here before
// any test.
beforeAll(preloadRaidUi);

/** A played land: every beat seen, the heroes at a few levels, a culture node learned, the Sich built up. */
function late(): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  const levels = { ...land1(s.village).levels };
  for (const id of KHORTYTSIA_BUILDING_IDS) levels[id] = 25;
  return {
    ...s,
    story: { seen: [...STORY_BEAT_IDS] },
    currencies: { ...s.currencies, ducats: Big.from(1e9), glory: Big.from(1e9) },
    village: { ...land1(s.village), levels, sichLevels: { ...s.village.sichLevels, church: 1, maidan: 10 } },
    army: { infantry: 400 },
    culture: { 'music.dumy': 2, 'customs.vechornytsi': 1 },
    heroes: { otaman: 3, kobzar: 2, kharakternyk: 5 },
  };
}

function mount(state: GameState) {
  const store = createStore(state);
  render(
    <GameProvider store={store} now={() => store.getState().time.lastSeen}>
      <GameUi world={null} notice="none" />
    </GameProvider>,
  );
  return store;
}

const num = (v: number): string => formatBig(Big.from(v), 'uk', 'words');
const share = (b: ModifierBreakdown, v: number): string =>
  b.unit === 'seconds'
    ? t('uk', 'ui.sources.plusTime', { value: formatDuration('uk', v) })
    : t('uk', b.reducing ? 'ui.sources.minus' : 'ui.sources.plus', { value: num(v) });

async function rowsOf(dialog: HTMLElement): Promise<HTMLElement[]> {
  await within(dialog).findByText(t('uk', 'ui.sources.total'));
  return [...dialog.querySelectorAll<HTMLElement>('[data-row="source"]')];
}

describe('«… — джерела» (M4-14)', () => {
  it('HUD income: the rows are the breakdown without zeros, they add up to «Разом»; Esc gives the focus back', async () => {
    const s = late();
    mount(s);
    const b = modifierBreakdown(s, 'incomeMult');
    expect(b.sources.length).toBeGreaterThan(1);
    const button = screen.getByRole('button', { name: /^Дохід .* — джерела$/ });
    button.focus();
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: t('uk', 'ui.sources.title', { what: 'Дохід' }) });
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Закрити' }));
    const rows = await rowsOf(dialog);
    expect(rows).toHaveLength(b.sources.length);
    for (const [i, x] of b.sources.entries()) expect(rows[i]?.textContent).toContain(share(b, x.shown));
    expect(b.sources.every((x) => x.shown !== 0)).toBe(true);
    expect(b.sources.reduce((sum, x) => sum + x.shown, 0)).toBe(b.shownTotal);
    expect(dialog.querySelector('[data-row="total"]')?.textContent).toBe(`Разом${share(b, b.shownTotal)}`);
    // The number itself (core sourcesAmount): without these bonuses, then now — the HUD's own.
    const a = sourcesAmount(s, 'incomeMult');
    const perSec = (v: Big | number): string =>
      t('uk', 'ui.amount.ducatsPerSec', { value: formatBig(typeof v === 'number' ? Big.from(v) : v, 'uk', 'words') });
    expect(dialog.querySelector('[data-row="base"]')?.textContent).toBe(`Без цих бонусів${perSec(a.without)}`);
    expect(dialog.querySelector('[data-row="now"]')?.textContent).toBe(`Тепер${perSec(a.now)}`);
    // Esc closes the window only: the half sheet under it stays open.
    const panel = screen.getByRole('tabpanel');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(panel.hidden).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('HUD glory and the army power open their own fields', async () => {
    const s = late();
    mount(s);
    fireEvent.click(screen.getByRole('button', { name: /^Слава .* — джерела$/ }));
    let dialog = screen.getByRole('dialog', { name: 'Слава: джерела' });
    expect(await rowsOf(dialog)).toHaveLength(modifierBreakdown(s, 'gloryMult').sources.length);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрити' }));
    const power = modifierBreakdown(s, 'powerMult');
    // The power opens the same window from the HUD (UI-09) and from the «Походи» block.
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^Сила війська .* — джерела$/ }));
    dialog = screen.getByRole('dialog', { name: 'Сила війська: джерела' });
    expect(await rowsOf(dialog)).toHaveLength(power.sources.length);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрити' }));
    fireEvent.click(screen.getByRole('tab', { name: /^Січ/ }));
    fireEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: /^Сила війська .* — джерела$/ }));
    dialog = screen.getByRole('dialog', { name: 'Сила війська: джерела' });
    const rows = await rowsOf(dialog);
    expect(rows).toHaveLength(power.sources.length);
    expect(rows.some((r) => r.textContent.startsWith(t('uk', 'hero.otaman.name')))).toBe(true);
  });

  it('the offline limit in «Ще» › «Налаштування»: from its base to the limit the game uses', async () => {
    const s = late();
    mount(s);
    const b = modifierBreakdown(s, 'offlineCapSec');
    expect(b.sources.length).toBeGreaterThan(0);
    // The limit lives on the lazy Settings page since the UI-11 review.
    await openMorePage('Налаштування');
    const what = t('uk', 'ui.sources.field.offlineCapSec');
    fireEvent.click(
      await screen.findByRole('button', {
        name: t('uk', 'ui.sources.label', { what, value: formatDuration('uk', b.value) }),
      }),
    );
    const dialog = screen.getByRole('dialog', { name: t('uk', 'ui.sources.title', { what }) });
    await rowsOf(dialog);
    expect(dialog.querySelector('[data-row="base"]')?.textContent).toBe(`Основа${formatDuration('uk', b.base)}`);
    expect(b.base + b.shownTotal).toBe(b.value);
    expect(dialog.querySelector('[data-row="total"]')?.textContent).toBe(`Разом${formatDuration('uk', b.value)}`);
  });

  it('nothing gives a share yet: one line that says so, «Разом +0 %»', async () => {
    const s = createInitialState({ seed: 5, now: T0 });
    mount({ ...s, story: { seen: [...STORY_BEAT_IDS] } });
    fireEvent.click(screen.getByRole('button', { name: /^Дохід .* — джерела$/ }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText(t('uk', 'ui.sources.none'))).toBeTruthy();
    expect(dialog.querySelectorAll('[data-row="source"]')).toHaveLength(0);
    expect(dialog.querySelector('[data-row="total"]')).toBeNull();
    expect(dialog.querySelector('[data-row="now"]')).not.toBeNull();
  });
});

describe('«Сьогодні ще додають» (M6-15)', () => {
  const HOUR = 3_600_000;
  const day = (over: Partial<GameState['boosts']>, at = T0): GameState => {
    const s = late();
    return {
      ...s,
      time: { created: at, lastSeen: at, maxSeen: at },
      boosts: { ...s.boosts, ...over },
    };
  };
  const dayRows = (d: HTMLElement): HTMLElement[] => [...d.querySelectorAll<HTMLElement>('[data-row="day"]')];

  it('income: a row for each bonus that runs, with its gain and its time left; an idle guest says so', async () => {
    const s = day({ fairUntil: T0 + 0.5 * HOUR, visitor: { id: 'hanchar', until: T0 + 0.25 * HOUR, doubled: false } });
    mount(s);
    const a = sourcesAmount(s, 'incomeMult');
    if (a.unit === 'power') throw new Error('a rate expected');
    expect(a.temporary.map((x) => x.kind)).toEqual(expect.arrayContaining(['deal', 'fair', 'visitor']));
    fireEvent.click(screen.getByRole('button', { name: /^Дохід .* — джерела$/ }));
    const dialog = screen.getByRole('dialog');
    await rowsOf(dialog);
    const rows = dayRows(dialog);
    expect(rows.map((r) => r.dataset.day)).toEqual(a.temporary.map((x) => x.kind));
    for (const [i, x] of a.temporary.entries())
      expect(rows[i]?.textContent).toContain(`+${formatBig(x.gain, 'uk', 'words')}`);
    const of = (kind: string): string => rows.find((r) => r.dataset.day === kind)?.textContent ?? '';
    expect(of('fair')).toMatch(/^Ярмарковий день.*\+100\s%.*ще 30\sхв$/u);
    expect(of('visitor')).toMatch(/^Гончар на ярмарку.*Зараз діє більший бонус.*ще 15\sхв$/u);
  });

  it('glory on Pokrova: the holiday’s row; on an ordinary day none', async () => {
    mount(day({}, Date.UTC(2026, 9, 1, 12)));
    fireEvent.click(screen.getByRole('button', { name: /^Слава .* — джерела$/ }));
    const dialog = screen.getByRole('dialog');
    await rowsOf(dialog);
    expect(dayRows(dialog).map((r) => r.dataset.day)).toEqual(['holiday']);
    expect(dayRows(dialog)[0]?.textContent).toMatch(/^Покрова.*\+100\s%.*ще 12\sгод$/u);
    cleanup();
    mount(late());
    fireEvent.click(screen.getByRole('button', { name: /^Слава .* — джерела$/ }));
    await rowsOf(screen.getByRole('dialog'));
    expect(dayRows(screen.getByRole('dialog'))).toEqual([]);
  });
});

describe('who shortens and who lowers (M4-14)', () => {
  it('«Ще раз» reads the time its start would roll, with the Характерник', () => {
    const s0 = late();
    const sent = createStore(s0);
    sent.run((st, at) => applyRaids(st, { type: 'startRaid', slot: 0, tier: 'h1' }, at), T0);
    const s = sent.getState();
    const roll = s.raids.slots[0];
    if (roll?.kind !== 'running') throw new Error('not sent');
    const back = { ...s, time: { ...s.time, lastSeen: roll.raid.returnAt, maxSeen: roll.raid.returnAt } };
    const view = raidSlotsView(back, back.time.lastSeen)[0];
    if (view?.kind !== 'returned') throw new Error('not back');
    mount(back);
    act(() => {
      fireEvent.click(screen.getByRole('tab', { name: /^Січ/ }));
    });
    const again = screen.getByRole('button', { name: /^Забрати й знову вирушити/ });
    expect(view.againSec).toBeLessThan(raidTier('h1').durationSec);
    expect(again.getAttribute('aria-label')).toBe(
      t('uk', 'ui.raids.againLabel', {
        tier: t('uk', 'raid.tier.h1.name'),
        time: formatDuration('uk', view.againSec),
      }),
    );
  });
});

describe('«Харч» and «Оборона» explained (UI-09 + review)', () => {
  const kharchChip = () =>
    within(screen.getByRole('banner')).getByRole('button', { name: /^Харч .*, Козаки .* — пояснення$/ });

  it('«Харч»: produced → food places + kurin places = the hire limit, and why the hire can or cannot take more', async () => {
    const base = late();
    const kurins: GameState = {
      ...base,
      village: { ...land1(base.village), sichLevels: { ...base.village.sichLevels, kurins: 4 } },
    };
    // Within the limit, a few places free: the status line says how many (over it, see the M5-21 case below).
    const s: GameState = { ...kurins, army: { infantry: Math.max(0, kharchView(kurins).hireLimit - 3) } };
    mount(s);
    const v = kharchView(s);
    expect(v.overLimit).toBe(false);
    const chip = kharchChip();
    chip.focus();
    fireEvent.click(chip);
    const dialog = screen.getByRole('dialog', { name: t('uk', 'ui.hud.kharch.title') });
    await within(dialog).findByText(t('uk', 'ui.hud.kharch.produced'));
    const row = (name: string): string | null | undefined => dialog.querySelector(`[data-row="${name}"]`)?.textContent;
    expect(row('produced')).toBe(`Вироблено${num(v.produced)}`);
    expect(row('foodPlaces')).toBe(`Місця з харчу${num(v.foodPlaces)}`);
    expect(v.kurinPlaces).toBeGreaterThan(0);
    expect(row('kurinPlaces')).toBe(`Місця в куренях+${num(v.kurinPlaces)}`);
    expect(row('limit')).toBe(`Ліміт найму${t('uk', 'ui.hud.kharch.cossacks', { count: v.hireLimit })}`);
    expect(row('status')).toBe(t('uk', 'ui.hud.kharch.canHire', { count: v.freePlaces }));
    // The «one more place» line only when every place is taken; no over-the-limit rows.
    expect(dialog.querySelector('[data-row="next"]')).toBeNull();
    expect(dialog.querySelector('[data-row="over"]')).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(chip);
  });

  it('every place taken: «усі N зайняті» and how much kharch the next place needs; «Закрити» gives the focus back', async () => {
    const base = late();
    const limit = kharchView(base).hireLimit;
    const s: GameState = { ...base, army: { infantry: limit } };
    mount(s);
    const v = kharchView(s);
    const chip = kharchChip();
    chip.focus();
    fireEvent.click(chip);
    const dialog = screen.getByRole('dialog', { name: t('uk', 'ui.hud.kharch.title') });
    await within(dialog).findByText(t('uk', 'ui.hud.kharch.produced'));
    expect(dialog.querySelector('[data-row="status"]')?.textContent).toBe(
      t('uk', 'ui.hud.kharch.full', { count: limit }),
    );
    expect(dialog.querySelector('[data-row="next"]')?.textContent).toBe(
      t('uk', 'ui.hud.kharch.next', { value: num(v.toNextPlace) }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрити' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(chip);
  });

  // M5-21 #2: an army carried into a new land (SPEC §3.6) over a limit of 0 — the numbers stay honest («40/0»), the
  // kharch face is marked short (crimson on wood 0 + its icon, ADR 014) and named so; the window says why.
  it('more Cossacks than places: the kharch face is marked short, the window says the army came along', async () => {
    const base = late();
    const s: GameState = {
      ...base,
      // No food building and no kurin: a limit of 0, like the first moment in a land the kin just moved to.
      village: {
        ...land1(base.village),
        levels: { ...land1(base.village).levels, field: 0, garden: 0, apiary: 0, windmill: 0 },
        sichLevels: { ...base.village.sichLevels, kurins: 0 },
      },
      army: { infantry: 40 },
    };
    const v = kharchView(s);
    expect([v.overLimit, v.hireLimit]).toEqual([true, 0]);
    mount(s);
    const chip = kharchChip();
    expect(chip.textContent).toContain(t('uk', 'ui.hud.kharchShort', { value: num(v.produced) }));
    const face = chip.querySelector('[data-short]');
    // Not by colour alone: the face carries «!» (SPEC §6.8).
    expect(face?.textContent).toBe('0!');
    fireEvent.click(chip);
    const dialog = screen.getByRole('dialog', { name: t('uk', 'ui.hud.kharch.title') });
    expect((await within(dialog).findByText(t('uk', 'ui.hud.kharch.carried'))).dataset.row).toBe('over');
    const row = (name: string) => dialog.querySelector(`[data-row="${name}"]`)?.textContent;
    expect(row('army')).toBe(`${t('uk', 'ui.hud.kharch.army')}${num(40)}`);
    expect(row('missing')).toBe(t('uk', 'ui.hud.kharch.missing', { value: num(v.missing) }));
    // One status, not two: «Місць ще немає» gives way to the carried line.
    expect(row('status')).toBeUndefined();
    // «One more place» would be false: the next place goes to a Cossack already here.
    expect(dialog.querySelector('[data-row="next"]')).toBeNull();
  });

  it('every place taken, none over: no shortage mark, no «came along» line', async () => {
    const base = late();
    mount({ ...base, army: { infantry: kharchView(base).hireLimit } });
    const chip = kharchChip();
    expect(chip.querySelector('[data-short]')).toBeNull();
    fireEvent.click(chip);
    const dialog = screen.getByRole('dialog', { name: t('uk', 'ui.hud.kharch.title') });
    await within(dialog).findByText(t('uk', 'ui.hud.kharch.produced'));
    expect(dialog.querySelector('[data-row="over"]')).toBeNull();
  });

  it('«До хутора» closes the window and opens «Хутір»', async () => {
    mount(late());
    fireEvent.click(screen.getByRole('tab', { name: /^Січ/ }));
    fireEvent.click(kharchChip());
    const dialog = screen.getByRole('dialog', { name: t('uk', 'ui.hud.kharch.title') });
    fireEvent.click(await within(dialog).findByRole('button', { name: t('uk', 'ui.hud.kharch.go') }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('tab', { name: /^Хутір/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('«Оборона»: points, one point’s share and the farm income bonus — the HUD chip’s number; «До Січі»', async () => {
    const s = late();
    mount(s);
    const v = defenceView(s);
    expect(v.points).toBeGreaterThan(0);
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^Оборона .* — пояснення$/ }));
    const dialog = screen.getByRole('dialog', { name: t('uk', 'ui.hud.defence.title') });
    await within(dialog).findByText(t('uk', 'ui.hud.defence.points'));
    expect(dialog.querySelector('[data-row="points"]')?.textContent).toBe(`Очки оборони${num(v.points)}`);
    expect(dialog.querySelector('[data-row="perPoint"]')?.textContent).toBe(
      `Одне очко${t('uk', 'ui.sources.plus', { value: num(v.perPointPct) })}`,
    );
    expect(dialog.querySelector('[data-row="total"]')?.textContent).toBe(
      `Дохід хутора${t('uk', 'ui.sources.plus', { value: num(v.incomePct) })}`,
    );
    fireEvent.click(within(dialog).getByRole('button', { name: t('uk', 'ui.hud.defence.go') }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('tab', { name: /^Січ/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('«Оборона» with no points: the empty line instead of a total', async () => {
    const base = createInitialState({ seed: 5, now: T0 });
    mount({ ...base, story: { seen: [...STORY_BEAT_IDS] } });
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^Оборона .* — пояснення$/ }));
    const dialog = screen.getByRole('dialog', { name: t('uk', 'ui.hud.defence.title') });
    await within(dialog).findByText(t('uk', 'ui.hud.defence.points'));
    expect(dialog.querySelector('[data-row="empty"]')?.textContent).toBe(t('uk', 'ui.hud.defence.none'));
    expect(dialog.querySelector('[data-row="total"]')).toBeNull();
  });
});
