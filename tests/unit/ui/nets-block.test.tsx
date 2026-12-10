// @vitest-environment jsdom
// The «Сіті» block on «Хутір» of land 2 (plan M5-17; SPEC §3.7): the catch toward the goal, the water now and next,
// one card per net — free («Обрати тоню» → the тоні with an «≈» preview and «Поставити»; a тоня the step has not
// opened says when it opens), set (the time left and the catch fixed at the set), ready («Витягти») — a closed second
// net saying when it opens, the catch rounded only on screen, and the start beat's «До сітей» lighting the first card.
// Land 1 has no block. Everything shown comes from the core's views; the cards only dispatch.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { STORY_BEATS } from '../../../src/content/story.ts';
import { NETS } from '../../../src/content/villages/velykyi-luh.ts';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { tonePreview } from '../../../src/core/kray-selectors.ts';
import type { GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { isNetsVillage, type NetsState } from '../../../src/core/systems/village-mechanics/nets.ts';
import { formatBig, formatPrice, NBSP } from '../../../src/i18n/index.ts';
import { Panel, type PanelProps } from '../../../src/ui/components/Panel.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { nextStepNoted } from '../../../src/ui/components/Nets.tsx';
import { NETS_BLOCK } from '../../../src/ui/raidChunks.ts';
import { AREA_TABLES } from '../i18n/tables.ts';
import { bloomed, moved } from '../core/prestige-states.ts';

vi.stubGlobal('fetch', () => new Promise(() => undefined));
vi.spyOn(console, 'warn').mockImplementation(() => undefined);

afterEach(cleanup);
beforeAll(NETS_BLOCK.preload);

const SEC = 1000;
const LUH = { uk: AREA_TABLES['land.velykyi-luh']?.uk ?? {}, en: AREA_TABLES['land.velykyi-luh']?.en ?? {} };
const LUH_BEATS = STORY_BEATS.filter((b) => b.land === 'velykyi-luh').map((b) => b.id);

function mount(state: GameState, props: PanelProps = {}): { store: GameStore; events: GameEvent[] } {
  const store = createStore(state);
  const events: GameEvent[] = [];
  store.onEvents((e) => events.push(...e));
  render(
    <GameProvider store={store} now={() => store.getState().time.lastSeen}>
      <Panel initial="half" {...props} />
    </GameProvider>,
  );
  return { store, events };
}

const netsOf = (s: GameState): NetsState => {
  if (!isNetsVillage(s.village)) throw new Error('land 2 expected');
  return s.village.mechanic;
};
const withNets = (s: GameState, patch: Partial<NetsState>): GameState => {
  const v = s.village;
  if (!isNetsVillage(v)) throw new Error('land 2 expected');
  return { ...s, village: { ...v, mechanic: { ...v.mechanic, ...patch } } };
};

const block = (): Promise<HTMLElement> => screen.findByRole('region', { name: 'Сіті' });
const card = async (n: number): Promise<HTMLElement> =>
  within(await block()).findByRole('listitem', { name: `Сіть ${String(n)}` });
// The test states keep the default number format (`words`): amounts as `text.num`, prices as `text.short` show them.
const uk = (v: number): string => formatBig(Big.from(v), 'uk', 'words');
const ducats = (v: Big): string => `${formatPrice(v, 'uk', 'words')} дук.`;

describe('the «Сіті» block (M5-17)', () => {
  it('stands on «Хутір» in land 2 only: «Сіті» with the catch toward the goal, then one line of water', async () => {
    mount(moved(1));
    const b = await block();
    expect(within(b).getByRole('heading', { name: 'Сіті' }).parentElement?.textContent).toMatch(/Улов 0 з 100$/u);
    const water = b.querySelector('[data-water]');
    expect(water?.textContent).toMatch(/^(Низька вода|Середня вода|Висока вода|Повінь)(, за | ще щонайменше )/u);
    // Step 2 opens the second net: its own card says so, the block does not repeat it.
    expect(within(b).queryByText(/^З уловом/u)).toBeNull();
    cleanup();
    mount(bloomed(1));
    await screen.findByRole('tab', { name: /Хутір/u });
    expect(document.querySelector('[data-nets]')).toBeNull();
  });

  it('names over the cards a step that opens no net (the flood), in both languages', async () => {
    const flood = NETS.steps.find((x, i) => i > 0 && x.nets === NETS.steps[i - 1]?.nets);
    if (!flood) throw new Error('a step that opens no net expected');
    mount(withNets(moved(8), { catchTotal: flood.fromCatch - 1 }));
    expect(
      within(await block()).queryByText(`З уловом ${String(flood.fromCatch)} — повінь: найбагатша вода`),
    ).not.toBeNull();
    for (const step of NETS.steps) {
      const noted = nextStepNoted(step.step);
      if (noted === null) continue;
      const key = `ui.nets.next.${String(noted.step)}`;
      expect([key, typeof LUH.uk[key], typeof LUH.en[key]]).toEqual([key, 'string', 'string']);
    }
  });

  it('a free net opens its тоні with the preview of a set now («≈»); a closed тоня says when it opens', async () => {
    const s = moved(2);
    mount(s);
    const first = await card(1);
    expect(first.dataset['net']).toBe('idle');
    // Step 1: one net; the second says the catch that opens it.
    expect(within(await card(2)).queryByText(`Відкриється з уловом ${String(NETS.steps[1].fromCatch)}`)).not.toBeNull();
    fireEvent.click(within(first).getByRole('button', { name: 'Сіть 1: обрати тоню' }));
    const tones = within(first).getByRole('list', { name: 'Тоні для сіті 1' });
    const h1 = tonePreview(s, 'h1');
    const row = tones.querySelector<HTMLElement>('[data-tone="h1"]');
    if (!row) throw new Error('no h1 row');
    expect(row.textContent).toContain(`≈ улов ${uk(Math.round(h1.catch * 10) / 10)} · +${ducats(h1.ducats)}`);
    const h4 = tones.querySelector<HTMLElement>('[data-tone="h4"]');
    if (!h4) throw new Error('no h4 row');
    const off = within(h4).getByRole('button');
    expect(off).toHaveProperty('disabled', true);
    expect(document.getElementById(off.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      `Відкриється з уловом ${String(NETS.steps[1].fromCatch)}`,
    );
    // First what a тоня is, and honest: the catch is fixed at the set.
    const choice = tones.parentElement;
    expect(choice?.firstElementChild?.textContent).toMatch(/^Тоня — .*повінь посеред тоні їх не збільшить\.$/u);
  });

  it('«Поставити» sets the net: the card counts down and shows the catch and ducats the preview promised', async () => {
    const s = moved(3);
    const { store, events } = mount(s);
    const first = await card(1);
    fireEvent.click(within(first).getByRole('button', { name: 'Сіть 1: обрати тоню' }));
    const pre = tonePreview(s, 'h1');
    fireEvent.click(within(first).getByRole('button', { name: /^Поставити сіть 1: Тоня на 1 год/u }));
    expect(events.some((e) => e.type === 'NetsSet')).toBe(true);
    const slot = netsOf(store.getState()).slots[0];
    if (slot?.kind !== 'set') throw new Error('net not set');
    // The preview is the grant (the provider's now is the store's clock).
    expect(slot.net.catch).toBe(pre.catch);
    expect(slot.net.ducats.eq(pre.ducats)).toBe(true);
    const set = await card(1);
    expect(set.dataset['net']).toBe('set');
    expect(set.textContent).toContain(`Ще 1${NBSP}година`);
    expect(set.textContent).toContain(`Улов ${uk(Math.round(pre.catch * 10) / 10)} · +${ducats(pre.ducats)}`);
    expect(within(set).getByRole('progressbar', { name: 'У воді' }).getAttribute('aria-valuenow')).toBe('0');
    expect(document.querySelector('[data-nets] [role="status"]')?.textContent).toBe('Сіть 1 у воді: Тоня на 1 год.');
  });

  it('a net back full: «Витягти» hauls it — the catch to the total, the ducats to the purse — and frees the card', async () => {
    // Land 2's beats seen: the first haul's «Рибалки з тоні» would add its own ducats.
    const s0 = moved(4);
    const s = { ...s0, story: { seen: [...s0.story.seen, ...LUH_BEATS] } };
    const { store } = mount(s);
    fireEvent.click(within(await card(1)).getByRole('button', { name: 'Сіть 1: обрати тоню' }));
    fireEvent.click(within(await card(1)).getByRole('button', { name: /^Поставити сіть 1: Тоня на 1 год/u }));
    const slot = netsOf(store.getState()).slots[0];
    if (slot?.kind !== 'set') throw new Error('net not set');
    act(() => {
      store.tick(slot.net.until + SEC);
    });
    const ready = await card(1);
    expect(ready.dataset['net']).toBe('ready');
    expect(within(ready).queryByText('Сіть повна')).not.toBeNull();
    const before = store.getState().currencies.ducats;
    fireEvent.click(within(ready).getByRole('button', { name: /^Витягти сіть 1/u }));
    expect(netsOf(store.getState()).catchTotal).toBe(slot.net.catch);
    expect(store.getState().currencies.ducats.eq(before.add(slot.net.ducats))).toBe(true);
    expect((await card(1)).dataset['net']).toBe('idle');
    expect(document.querySelector('[data-nets] [role="status"]')?.textContent).toContain('Витягнуто');
  });

  // M5-21 #16: the mirror of the raids' «Забрати все · N» — compact wood in a gold rim (never solid gold, ui.md).
  it('both nets full: «Витягти все · 2» hauls both in one action and reads out the sum; one full net, no such button', async () => {
    const s0 = moved(4);
    const at = s0.time.lastSeen;
    const net = (tone: 'h1' | 'h2', c: number, d: number) =>
      ({
        kind: 'ready',
        net: { tone, setAt: at - 2 * 3_600_000, until: at - SEC, catch: c, ducats: Big.from(d) },
      }) as const;
    const both = withNets(
      { ...s0, story: { seen: [...s0.story.seen, ...LUH_BEATS] } },
      { catchTotal: (NETS.steps[1]?.fromCatch ?? 0) + 1, slots: [net('h1', 2.5, 700), net('h2', 4.25, 1300)] },
    );
    const { store, events } = mount(both);
    const all = await within(await block()).findByRole('button', { name: `Витягти все: 2${NBSP}сіті` });
    expect(all.textContent).toBe('Витягти все · 2');
    const before = store.getState();
    fireEvent.click(all);
    expect(events.filter((e) => e.type === 'NetsHauled').map((e) => e.type === 'NetsHauled' && e.slot)).toEqual([0, 1]);
    expect(netsOf(store.getState()).catchTotal).toBe(netsOf(before).catchTotal + 2.5 + 4.25);
    expect(store.getState().currencies.ducats.eq(before.currencies.ducats.add(2000))).toBe(true);
    expect(netsOf(store.getState()).slots.map((x) => x.kind)).toEqual(['idle', 'idle']);
    expect(document.querySelector('[data-nets] [role="status"]')?.textContent).toBe(
      `Витягнуто: улов ${uk(6.8)}, +${ducats(Big.from(2000))}.`,
    );
    expect(within(await block()).queryByRole('button', { name: /^Витягти все/u })).toBeNull();

    cleanup();
    mount(withNets(both, { slots: [net('h1', 2.5, 700), { kind: 'idle' }] }));
    await card(1);
    expect(within(await block()).queryByRole('button', { name: /^Витягти все/u })).toBeNull();
  });

  it('a hauled net comes back free with its тоні folded: the choice made before the set does not reopen', async () => {
    const s0 = moved(7);
    const { store } = mount({ ...s0, story: { seen: [...s0.story.seen, ...LUH_BEATS] } });
    fireEvent.click(within(await card(1)).getByRole('button', { name: 'Сіть 1: обрати тоню' }));
    fireEvent.click(within(await card(1)).getByRole('button', { name: /^Поставити сіть 1: Тоня на 1 год/u }));
    const slot = netsOf(store.getState()).slots[0];
    if (slot?.kind !== 'set') throw new Error('net not set');
    act(() => {
      store.tick(slot.net.until + SEC);
    });
    fireEvent.click(within(await card(1)).getByRole('button', { name: /^Витягти сіть 1/u }));
    const free = await card(1);
    expect(free.dataset['net']).toBe('idle');
    expect(within(free).queryByRole('list', { name: 'Тоні для сіті 1' })).toBeNull();
    expect(within(free).getByRole('button', { name: 'Сіть 1: обрати тоню' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
  });

  it('rounds the catch only on screen: a net’s to a tenth, the total down to whole fish', async () => {
    const s = moved(5);
    const net = { tone: 'h2', setAt: s.time.lastSeen, until: s.time.lastSeen + 2 * 3600 * SEC, catch: 3.46 } as const;
    mount(
      withNets(s, {
        catchTotal: 29.9,
        slots: [{ kind: 'set', net: { ...net, ducats: Big.from(120) } }, { kind: 'idle' }],
      }),
    );
    const b = await block();
    expect(within(b).queryByText(/^Улов 29 з 100$/u)).not.toBeNull();
    expect((await card(1)).textContent).toContain('Улов 3,5 · +120 дук.');
  });

  it('«До сітей» (the start beat of land 2) lights the first net’s card and gives it the focus', async () => {
    mount(moved(6), { lead: { kind: 'nets' } });
    const first = await card(1);
    await vi.waitFor(() => {
      expect(first.getAttribute('aria-current')).toBe('true');
    });
    expect(first.dataset['target']).toBe('net.0');
  });
});
