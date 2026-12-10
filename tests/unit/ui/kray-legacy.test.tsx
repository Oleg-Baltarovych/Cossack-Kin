// @vitest-environment jsdom
// «Родове дерево» and «Землі роду» on the «Край» tab (plan M5-16; SPEC §3.6; Q5, Q7): a node card per node with its
// rank, «зараз → після» and a compact «Вивчити» for regalia (off with its reason beside it), «Господар»'s switch once
// learned (`settings.autoBuy`), the lands of the kin with the glory tribute and one «Забрати» for the pool; land 1
// before any move says what a land of the kin is in its land card.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KRAY_OPENS, PRESTIGE } from '../../../src/content/prestige.ts';
import { LEGACY_MAX_RANK, LEGACY_NODES, legacyPrice } from '../../../src/content/legacy-tree.ts';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { effectPercent } from '../../../src/core/percent.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { formatCountdown, formatDuration, NBSP } from '../../../src/i18n/index.ts';
import { EffectAmount } from '../../../src/ui/components/EffectLine.tsx';
import { LegacyTree } from '../../../src/ui/components/KrayLegacy.tsx';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { FROZEN_NOW } from '../../../src/ui/debug/gameDebug.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { useText } from '../../../src/ui/hooks/useText.ts';
import { bloomed, moved } from '../core/prestige-states.ts';

vi.stubGlobal('fetch', () => new Promise(() => undefined));

afterEach(cleanup);

const SEC = 1000;

function mount(state: GameState): { store: GameStore; events: GameEvent[] } {
  const store = createStore(state);
  const events: GameEvent[] = [];
  store.onEvents((e) => events.push(...e));
  render(
    <GameProvider store={store} now={() => store.getState().time.lastSeen}>
      <Panel initial="half" />
    </GameProvider>,
  );
  return { store, events };
}

const openKray = async (): Promise<void> => {
  fireEvent.click(screen.getByRole('tab', { name: /Край/ }));
  await screen.findByRole('heading', { name: 'Родове дерево' });
};
const card = (id: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-legacy="${id}"]`);
  if (!el) throw new Error(`no card ${id}`);
  return el;
};
const learn = (id: string): HTMLButtonElement => within(card(id)).getByRole('button', { name: /^Вивчити/u });
const reason = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((x) => document.getElementById(x)?.textContent ?? '')
    .join('');
const node = (id: string) => {
  const n = LEGACY_NODES.find((x) => x.id === id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
};
const space = (s: string): string => s.replaceAll(NBSP, ' ');

/** Land 2 just entered (no income yet), every rank still to buy, with `regalia`. */
const fresh2 = (regalia: number): GameState => {
  const s = moved(1, { chest: 0 });
  return { ...s, legacyTree: {}, currencies: { ...s.currencies, regalia } };
};

/** Land 2 with its tribute pool `sec` old. */
const waited = (s: GameState, sec: number): GameState => ({
  ...s,
  tribute: { claimedAt: s.time.lastSeen - sec * SEC },
});

describe('«Родове дерево» (M5-16)', () => {
  it('with regalia to spend: every node pressable, a press learns one rank and spends its price', async () => {
    const { store, events } = mount(fresh2(60));
    await openKray();
    for (const n of LEGACY_NODES) expect(learn(n.id).disabled).toBe(false);
    expect(within(card('glory')).getByText(`Ранг 0/${String(LEGACY_MAX_RANK.glory)}`)).toBeDefined();
    fireEvent.click(learn('glory'));
    expect(store.getState().legacyTree.glory).toBe(1);
    expect(store.getState().currencies.regalia).toBe(60 - legacyPrice(node('glory'), 0));
    expect(events.some((e) => e.type === 'LegacyBought')).toBe(true);
    expect(within(card('glory')).getByText(`Ранг 1/${String(LEGACY_MAX_RANK.glory)}`)).toBeDefined();
  });

  it('a land with no income: only the share «+0 % → +N % доходу», no «0/с → 0/с»', async () => {
    mount(fresh2(60));
    await openKray();
    const e = node('glory').effect;
    if (e.kind !== 'income') throw new Error('content: glory');
    const text = space(card('glory').textContent);
    expect(text).toContain(`+0 % → +${String(effectPercent(e.perRank))} % доходу`);
    expect(text).not.toMatch(/\/с/u);
  });

  // M5-21 #24: land 2 is the last land (Q9) — the chest's card says the next land's start, never «Старт краю «Великий
  // Луг»» (a start that already happened).
  it('in the last land the chest promises the next land’s start, not this land’s', async () => {
    mount(fresh2(60));
    await openKray();
    expect(card('chest').textContent).toMatch(/Старт наступного краю: .+ → .+/u);
    expect(card('chest').textContent).not.toContain('Великий Луг');
  });

  it('with income: the share, then the income per second «now → after»; the other nodes their own lines', async () => {
    const s = bloomed(2, { chest: 0 });
    mount({ ...s, legacyTree: {}, currencies: { ...s.currencies, regalia: 60 } });
    await openKray();
    expect(space(card('glory').textContent)).toMatch(/доходу · .+\/с → .+\/с/u);
    expect(card('harbor').textContent).toMatch(/Офлайн-ліміт: .+ → .+/u);
    expect(card('chest').textContent).toMatch(/Старт краю «.+»: .+ → .+/u);
    const steward = node('steward').effect;
    if (steward.kind !== 'autoBuy') throw new Error('content: steward');
    const first = steward.everySec[0] ?? 0;
    const shown = first < 60 ? formatCountdown('uk', first) : formatDuration('uk', first);
    expect(card('steward').textContent).toContain(`Між купівлями: не купує → ${shown}`);
  });

  it('nothing affordable: «Вивчити» off, the reason beside it, the regalia line muted', async () => {
    mount(fresh2(0));
    await openKray();
    for (const n of LEGACY_NODES) {
      expect(learn(n.id).disabled).toBe(true);
      expect(reason(learn(n.id))).toBe('Бракує клейнодів');
    }
    expect(screen.getByText(/^У роду 0\sклейнодів$/u).hasAttribute('data-zero')).toBe(true);
  });

  it('at the top rank: «Найвищий ранг», no price', async () => {
    mount({ ...fresh2(60), legacyTree: { harbor: LEGACY_MAX_RANK.harbor } });
    await openKray();
    const b = within(card('harbor')).getByRole('button', { name: 'Вивчити «Тиха пристань»' });
    expect(b.hasAttribute('disabled')).toBe(true);
    expect(reason(b)).toBe('Найвищий ранг');
  });

  it('a press elsewhere that makes a node too dear leaves the focus where it is', async () => {
    // Enough for «Скриня» (and more) first, then «Господар» spends the rest: «Скриня» turns off under no finger.
    const chest = legacyPrice(node('chest'), 0);
    const steward = legacyPrice(node('steward'), 0);
    mount(fresh2(chest * 2 + 1 + steward));
    await openKray();
    const a = learn('chest');
    a.focus();
    fireEvent.click(a);
    expect(a.disabled).toBe(false);
    const b = learn('steward');
    b.focus();
    fireEvent.click(b);
    expect(learn('chest').disabled).toBe(true);
    expect(document.activeElement).not.toBe(card('chest'));
  });

  it('a press that turns its own button off: the focus goes to its card', async () => {
    mount(fresh2(legacyPrice(node('harbor'), 0)));
    await openKray();
    const b = learn('harbor');
    b.focus();
    fireEvent.click(b);
    expect(document.activeElement).toBe(card('harbor'));
  });

  it('«Господар»: the switch only once learned; it turns `settings.autoBuy`, its hint follows it', async () => {
    const { store } = mount(fresh2(60));
    await openKray();
    expect(within(card('steward')).queryByRole('switch')).toBeNull();
    fireEvent.click(learn('steward'));
    const sw = within(card('steward')).getByRole('switch', { name: 'Господар купує' });
    const was = store.getState().settings.autoBuy;
    expect(sw.getAttribute('aria-checked')).toBe(String(was));
    fireEvent.click(sw);
    expect(store.getState().settings.autoBuy).toBe(!was);
    expect(sw.getAttribute('aria-checked')).toBe(String(!was));
    expect(sw.textContent).toBe(was ? 'Вимк.' : 'Увімк.');
    expect(reason(sw)).toMatch(was ? /^Увімкни/u : /^Вимкни/u);
  });

  it('ticking does not re-render the tree (rows tick-stable)', () => {
    const s = bloomed(2, { chest: 0 });
    const store = createStore({ ...s, currencies: { ...s.currencies, regalia: 5 } });
    let commits = 0;
    render(
      <GameProvider store={store} now={() => store.getState().time.lastSeen}>
        <Profiler id="tree" onRender={() => (commits += 1)}>
          <LegacyTree />
        </Profiler>
      </GameProvider>,
    );
    const mounted = commits;
    const t0 = store.getState().time.lastSeen;
    act(() => {
      for (let i = 1; i <= 50; i += 1) store.tick(t0 + i * 100);
    });
    expect(store.getState().currencies.ducats.gt(s.currencies.ducats)).toBe(true);
    expect(commits).toBe(mounted);
  });
});

describe('EffectAmount (the culture cards’ «→ after» split, shared with the tree)', () => {
  function Line() {
    const text = useText();
    return <EffectAmount text={text} amount={{ unit: 'ducatsPerSec', now: Big.from(1200), after: Big.from(1300) }} />;
  }
  it('« · » and the head, then the change «now → after» as one box', () => {
    const store = createStore(createInitialState({ seed: 1, now: FROZEN_NOW }));
    const { container } = render(
      <GameProvider store={store} now={() => FROZEN_NOW}>
        <Line />
      </GameProvider>,
    );
    const outer = container.firstElementChild;
    const change = outer?.firstElementChild;
    expect(outer?.textContent.startsWith(' · ')).toBe(true);
    expect(space(change?.textContent ?? '')).toMatch(/^1,2 ?тис\.\/с → 1,3 ?тис\.\/с$/u);
  });
});

describe('«Землі роду» (M5-16)', () => {
  it('land 1 before any move: the land card says what a land of the kin is; no lands section, no «Забрати»', async () => {
    const s0 = createInitialState({ seed: 1, now: FROZEN_NOW });
    mount({
      ...s0,
      village: { ...s0.village, sichLevels: { ...s0.village.sichLevels, [KRAY_OPENS.id]: KRAY_OPENS.level } },
    });
    await openKray();
    expect(screen.queryByRole('region', { name: 'Землі роду' })).toBeNull();
    expect(screen.getByText(/стає землею роду/u)).toBeDefined();
    expect(document.querySelector('[data-kray] [data-claim]')).toBeNull();
  });

  it('two lands: listed in the order they bloomed, each with its «Подивитися» (M5-19)', async () => {
    const s = fresh2(0);
    const first = s.completedVillages[0];
    if (!first) throw new Error('setup: a land expected');
    mount({ ...s, completedVillages: [first, { ...first, id: 'velykyi-luh', bloomedAt: first.bloomedAt + 1 }] });
    await openKray();
    const lands = screen.getByRole('region', { name: 'Землі роду' });
    expect([...lands.querySelectorAll('[data-land]')].map((e) => e.firstElementChild?.textContent)).toEqual([
      'Хортиця · Край 1',
      'Великий Луг · Край 2',
    ]);
    expect(
      within(lands)
        .getAllByRole('button', { name: /^Подивитися на землю: /u })
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Подивитися на землю: Хортиця · Край 1', 'Подивитися на землю: Великий Луг · Край 2']);
  });

  it('the tribute «≈ N слави», «стеля через …»; «Забрати» pays it, says so, then the reason in the same row', async () => {
    const age = 2 * PRESTIGE.tributeMarkSec;
    const { store, events } = mount(waited(fresh2(0), age));
    await openKray();
    const lands = screen.getByRole('region', { name: 'Землі роду' });
    expect(within(lands).getByText('Хортиця · Край 1')).toBeDefined();
    expect(lands.textContent).toMatch(/≈ .+ слави/u);
    expect(lands.textContent).toContain(`стеля через ${formatDuration('uk', PRESTIGE.tributeCapSec - age)}`);
    const glory = store.getState().currencies.glory;
    fireEvent.click(within(lands).getByRole('button', { name: /^Забрати данину: /u }));
    expect(store.getState().currencies.glory.gt(glory)).toBe(true);
    expect(events.some((e) => e.type === 'TributeClaimed')).toBe(true);
    expect(within(lands).getByRole('status').textContent).toMatch(/^Данину забрано: \+/u);
    // Paid: the pool starts again — nothing to claim on this tick; «0 слави» (no ≈ at zero), the reason under it.
    const claim = within(lands).getByRole('button', { name: /^Забрати данину: /u });
    expect(claim.hasAttribute('disabled')).toBe(true);
    expect(reason(claim)).toBe('Данина ще набігає');
    expect(lands.textContent).toMatch(/(?<!≈ )0 слави/u);
  });

  it('the one hop when the pool piles up past the dot’s hour; none right after a claim', async () => {
    const { store } = mount(waited(fresh2(0), PRESTIGE.tributeMarkSec - 1));
    await openKray();
    const claim = () => document.querySelector<HTMLElement>('[data-kray] [data-claim]');
    expect(claim()?.hasAttribute('data-hop')).toBe(false);
    const t0 = store.getState().time.lastSeen;
    act(() => {
      store.tick(t0 + 2 * SEC);
    });
    expect(claim()?.hasAttribute('data-hop')).toBe(true);
    const c = claim();
    if (c) fireEvent.click(c);
    act(() => {
      store.tick(t0 + 3 * SEC);
    });
    expect(claim()?.hasAttribute('data-hop')).toBe(false);
  });
});
