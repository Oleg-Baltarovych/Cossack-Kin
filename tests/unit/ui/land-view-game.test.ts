// What the world of a viewed land reads (plan M5-19 review): `viewGame` over a real store hears none of the game's
// events, follows its clock, and keeps the land at its Bloom levels.
import { describe, expect, it } from 'vitest';
import { landOf } from '../../../src/content/lands.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { createStore } from '../../../src/core/store.ts';
import { viewGame } from '../../../src/ui/landViewGame.ts';
import { bloomed, moved } from '../core/prestige-states.ts';

const LAND2 = landOf('velykyi-luh');

describe('viewGame (M5-19)', () => {
  it('a purchase in the game: nothing reaches a listener of the view', () => {
    const store = createStore(moved(1));
    const view = viewGame(store, 'khortytsia');
    if (!view) throw new Error('a view expected');
    const heard: GameEvent[] = [];
    let batches = 0;
    view.onEvent((e) => heard.push(e));
    view.onEvents(() => {
      batches += 1;
    });
    const first = LAND2.buildingIds[0];
    if (!first) throw new Error('setup: land 2 has buildings');
    const events = store.dispatch({ type: 'buyBuilding', id: first, mode: 1 }, store.getState().time.lastSeen);
    expect(events.some((e) => e.type === 'BuildingUpgraded')).toBe(true);
    expect(heard).toEqual([]);
    expect(batches).toBe(0);
  });

  it('a minute later: the clock moves in the view, the land stays at its Bloom levels', () => {
    const seed = 2;
    const store = createStore(moved(seed));
    const view = viewGame(store, 'khortytsia');
    if (!view) throw new Error('a view expected');
    const t0 = view.getState().time.lastSeen;
    store.resume(t0 + 60_000);
    expect(view.getState().time.lastSeen).toBe(t0 + 60_000);
    const bloom = bloomed(seed).village;
    for (const id of landOf('khortytsia').buildingIds)
      expect(levelOf(view.getState().village, id)).toBe(levelOf(bloom, id));
    // The same object while the game stands (render reads it every frame).
    expect(view.getState()).toBe(view.getState());
  });

  it('tells the world it is a land on view (M5-21 Б3: the night framing)', () => {
    expect(viewGame(createStore(moved(1)), 'khortytsia')?.view).toBe(true);
  });

  it('null for a land that is not a land of the kin', () => {
    expect(viewGame(createStore(moved(1)), 'velykyi-luh')).toBeNull();
  });
});
