// @vitest-environment jsdom
// The «Край» tab (plan M5-15; SPEC §6.1 «Край у M5», Q10): locked in land 1 until the church, then a lazy tab with the
// land card, the Bloom's three progress bars and the resettle card; «Переселитися» gold only at the Bloom, its window
// a confirmation with the «Залишиться / Почнеться заново» summary (every named `RESETTLE` row); the move itself; the
// red dot quiet for reasons already seen on the tab; a Bloom beat's «До Краю».
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KRAY_OPENS, PRESTIGE, RESETTLE } from '../../../src/content/prestige.ts';
import { landOf, LANDS } from '../../../src/content/lands.ts';
import { LEGACY_NODE_IDS, LEGACY_NODES, legacyPrice } from '../../../src/content/legacy-tree.ts';
import { AREA_TABLES } from '../i18n/tables.ts';
import { resettleView } from '../../../src/core/kray-selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { GameUi } from '../../../src/ui/App.tsx';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { INTERNAL, RESETTLE_ROW_KEYS } from '../../../src/ui/resettleRows.ts';
import { t } from '../../../src/i18n/index.ts';
import '../../../src/i18n/areas/prestige.ts';
import { moved } from '../core/prestige-states.ts';

vi.stubGlobal('fetch', () => new Promise(() => undefined));

const T0 = FROZEN_NOW;

function mount(state: GameState, initial: 'half' | 'collapsed' = 'half'): GameStore {
  const store = createStore(state);
  render(
    <GameProvider store={store} now={() => state.time.lastSeen}>
      <Panel initial={initial} />
    </GameProvider>,
  );
  return store;
}

const krayTab = () => screen.getByRole('tab', { name: /Край/ });
const description = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ');
const withChurch = (s: GameState): GameState => ({
  ...s,
  village: { ...s.village, sichLevels: { ...s.village.sichLevels, [KRAY_OPENS.id]: KRAY_OPENS.level } },
});

afterEach(cleanup);

describe('«Край» lock (Q10)', () => {
  it('land 1 before the church: aria-disabled, says why, a tap chooses nothing', () => {
    mount(createInitialState({ seed: 1, now: T0 }));
    expect(krayTab().getAttribute('aria-disabled')).toBe('true');
    expect(description(krayTab())).toContain('Відкриється з церквою');
    fireEvent.click(krayTab());
    expect(krayTab().getAttribute('aria-selected')).toBe('false');
  });

  it('with the church: chosen, the land card and three progress bars with their values', async () => {
    mount(withChurch(presetState('showcase', 1, T0)));
    expect(krayTab().getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(krayTab());
    expect(krayTab().getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('heading', { name: /^Хортиця · Край 1$/u })).toBeDefined();
    const bars = screen.getAllByRole('progressbar');
    expect(bars).toHaveLength(3);
    for (const b of bars) {
      expect(Number(b.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(Number(b.getAttribute('aria-valuemax')));
      expect(b.getAttribute('aria-label')).not.toBe('');
    }
    // Not at the Bloom: «Переселитися» is off and says why.
    const move = screen.getByRole('button', { name: 'Переселитися' });
    expect((move as HTMLButtonElement).disabled).toBe(true);
    expect(description(move)).toBe('Спершу — Розквіт краю');
  });

  it('the land’s own goal unmet: a line says how it moves (no lead goes to it); met, the line goes', async () => {
    const s = withChurch(presetState('showcase', 1, T0));
    const goal = landOf('khortytsia').bloomGoal;
    const hint = t('uk', 'kray.bloom.hint.storms', { level: goal.windmillLevel });
    const store = mount(s);
    fireEvent.click(krayTab());
    await screen.findByRole('heading', { name: /^Хортиця · Край 1$/u });
    expect(screen.getByText(hint)).toBeDefined();
    const v = store.getState().village;
    if (v.id !== 'khortytsia') throw new Error('test setup: land 1 expected');
    act(() => {
      store.replace({
        ...store.getState(),
        village: { ...v, mechanic: { ...v.mechanic, stormsSurvived: goal.storms } },
      });
    });
    expect(screen.queryByText(hint)).toBeNull();
  });

  it('a tap on «До найнижчої будівлі» leads to that row on «Хутір»', async () => {
    mount(withChurch(presetState('showcase', 1, T0)));
    fireEvent.click(krayTab());
    fireEvent.click(await screen.findByRole('button', { name: 'До найнижчої будівлі' }));
    expect(screen.getByRole('tab', { name: 'Хутір' }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => {
      expect(document.querySelector('[data-target][aria-current="true"]')).not.toBeNull();
    });
  });
});

describe('resettling from «Край» (П1, П2; ADR 018)', () => {
  it('at the Bloom: the preview’s regalia, a confirmation that names every summary line, then the move', async () => {
    const s = presetState('bloom', 1, T0);
    const preview = resettleView(s);
    expect(preview.blocked).toBeNull();
    const store = mount(s);
    fireEvent.click(krayTab());
    const move = await screen.findByRole('button', { name: 'Переселитися' });
    expect((move as HTMLButtonElement).disabled).toBe(false);
    expect(document.body.textContent).toContain(t('uk', 'kray.move.regalia', { count: preview.regalia }));
    fireEvent.click(move);
    const dialog = screen.getByRole('alertdialog', { name: 'Переселитися?' });
    // M5-09 input (b): every named row stands in the window's summary, on its side.
    const shown = dialog.textContent;
    for (const key of Object.values(RESETTLE_ROW_KEYS)) if (key !== INTERNAL) expect(shown).toContain(t('uk', key));
    // What starts anew comes first: the loss the player confirms (ui-review U1).
    expect(dialog.querySelector('[data-side]')?.getAttribute('data-side')).toBe('resets');
    const resets = dialog.querySelector('[data-side="resets"]')?.textContent ?? '';
    for (const [field, rule] of Object.entries(RESETTLE)) {
      const key = RESETTLE_ROW_KEYS[field as keyof typeof RESETTLE];
      if (key === INTERNAL) continue;
      if (rule.rule === 'reset') expect(resets, field).toContain(t('uk', key));
      else expect(resets, field).not.toContain(t('uk', key));
    }
    expect(shown).toContain(t('uk', 'kray.confirm.regalia', { count: preview.regalia }));
    // The rows paid out before the move: named once, in the quiet line under the summary, not in either flow.
    const credited = Object.entries(RESETTLE).filter(([, r]) => r.rule === 'credit');
    expect(credited.length).toBeGreaterThan(0);
    const stays = dialog.querySelector('[data-side="stays"]')?.textContent ?? '';
    for (const [field] of credited) {
      const key = RESETTLE_ROW_KEYS[field as keyof typeof RESETTLE];
      expect(stays, field).toContain(t('uk', key));
    }
    expect(shown).toContain('Спершу буде виплачено:');
    const confirm = within(dialog).getByRole('button', { name: 'Переселитися' });
    act(() => {
      fireEvent.click(confirm);
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // The move waits for the next land's strings (M5-15; fetched at the Bloom, so at once in play).
    await waitFor(() => {
      expect(store.getState().village.id).toBe(preview.to);
    });
    const after = store.getState();
    expect(after.currencies.regalia - s.currencies.regalia).toBe(preview.regalia);
  });

  it('«Скасувати» moves nothing', async () => {
    const s = presetState('bloom', 2, T0);
    const store = mount(s);
    fireEvent.click(krayTab());
    fireEvent.click(await screen.findByRole('button', { name: 'Переселитися' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Скасувати' }));
    expect(store.getState().village.id).toBe('khortytsia');
  });

  it('land 2: always open; no next land — the road to the sea, the chest line says «with the move»', async () => {
    mount(moved(3));
    expect(krayTab().getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(krayTab());
    const move = await screen.findByRole('button', { name: 'Переселитися' });
    expect(description(move)).toBe('Шлях до моря відкриється в оновленні');
    // M5-21 #24: no next land yet (Q9) — the chest counts «with the move», never this land's start again.
    expect(screen.getByText(/^З переселенням у наступний край почнеш з /)).toBeDefined();
    expect(screen.queryByText(/Великий Луг» почався/)).toBeNull();
  });
});

describe('the «Край» dot (M5-09 input (a)): quiet for a reason already seen, lit again for a new one', () => {
  /** Land 2 with the tribute piled up (a reason) and every legacy node bought (no other). */
  const tributeOnly = (): GameState => {
    const base = moved(4);
    return {
      ...base,
      legacyTree: Object.fromEntries(LEGACY_NODE_IDS.map((id) => [id, 1])),
      tribute: { claimedAt: base.time.lastSeen - PRESTIGE.tributeMarkSec * 1000 },
    };
  };
  const dot = () => krayTab().querySelector('[data-dot]');
  /** Opens «Край» (the reasons are seen) and puts the sheet down again. */
  const look = async (): Promise<void> => {
    fireEvent.click(krayTab());
    await screen.findByRole('heading', { name: /^Великий Луг · Край 2$/u });
    fireEvent.click(screen.getByRole('button', { name: 'Шторка' }));
    fireEvent.click(screen.getByRole('button', { name: 'Шторка' }));
    expect(screen.getByRole('button', { name: 'Шторка' }).getAttribute('aria-expanded')).toBe('false');
  };

  it('seen on the tab, the reason stays quiet; a new reason lights it again', async () => {
    const store = mount(tributeOnly(), 'collapsed');
    expect(dot()).not.toBeNull();
    expect(description(krayTab())).toContain('Нове в краї');
    await look();
    expect(dot()).toBeNull();
    // A new reason: the regalia for a node never bought.
    const node = LEGACY_NODES.at(-1);
    if (!node) throw new Error('test setup: a legacy node expected');
    act(() => {
      const now = store.getState();
      store.replace({
        ...now,
        legacyTree: { ...now.legacyTree, [node.id]: 0 },
        currencies: { ...now.currencies, regalia: legacyPrice(node, 0) },
      });
    });
    expect(dot()).not.toBeNull();
  });

  it('a seen reason that went out and came back is new again: the dot lights', async () => {
    const store = mount(tributeOnly(), 'collapsed');
    await look();
    expect(dot()).toBeNull();
    const piled = store.getState().tribute;
    act(() => {
      store.replace({ ...store.getState(), tribute: { claimedAt: store.getState().time.lastSeen } });
    });
    expect(dot()).toBeNull();
    act(() => {
      store.replace({ ...store.getState(), tribute: piled });
    });
    expect(dot()).not.toBeNull();
  });
});

describe('«Вниз за пороги» leads to «Край» (M5-15)', () => {
  it('the Bloom beat’s «До Краю» closes the window and opens the tab', async () => {
    const s0 = presetState('bloom', 1, T0);
    const s: GameState = { ...s0, story: { seen: s0.story.seen.filter((id) => id !== 'khortytsia.bloom') } };
    const store = createStore(s);
    render(
      <GameProvider store={store} now={() => s.time.lastSeen + 100}>
        <GameUi world={null} notice="none" />
      </GameProvider>,
    );
    act(() => {
      store.tick(s.time.lastSeen + 100);
    });
    const dialog = screen.getByRole('dialog', { name: 'Вниз за пороги' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'До Краю' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('tab', { name: /Край/ }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('heading', { name: /^Хортиця · Край 1$/u })).toBeDefined();
  });
});

describe('«Край» strings per land (review nit)', () => {
  it('every land has its era, its mechanic, its passive and its Bloom goal hint in uk and en', () => {
    for (const lang of ['uk', 'en'] as const) {
      const table = AREA_TABLES.prestige?.[lang] ?? {};
      for (const land of LANDS) {
        const keys = [
          `kray.land.era.${land.id}`,
          `kray.land.mechanic.${land.mechanic.kind}`,
          `kray.land.passive.${land.passive.kind}`,
          `kray.bloom.hint.${land.bloomGoal.kind}`,
        ];
        for (const key of keys) expect(typeof table[key], `${lang}: ${key}`).toBe('string');
      }
    }
  });
});
