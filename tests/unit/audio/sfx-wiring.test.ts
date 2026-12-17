// @vitest-environment jsdom
// M7-10 review (SPEC §7.3, Q6): what plays the SFX on the page — `ui_click` only on an enabled button whose action made
// no sound of its own, at most once per `SFX.clickGapMs`; the «Звуки» slider's release clicks at its new level (a pref
// set by code does not); the raid chest's lid sounds `chest_open`; a knock is panned by its place in the view; nothing
// plays while the sfx bus is silent.
import { describe, expect, it } from 'vitest';
import { CHEST_OPEN_EVENT, MIX, SFX, type SfxId } from '../../../src/audio/config.ts';
import type { PlayOptions } from '../../../src/audio/sfxVoices.ts';
import { wireSfx } from '../../../src/audio/sfxWiring.ts';
import { Big } from '../../../src/core/big.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { DEFAULT_PREFS, memoryPrefs } from '../../../src/platform/prefs.ts';
import { createPrefsStore } from '../../../src/ui/prefs.ts';

type Batch = (events: readonly GameEvent[], byPlayer: boolean) => void;

function setup() {
  // A fresh document per test: the listeners of earlier tests stay on theirs.
  const doc = document.implementation.createHTMLDocument('t');
  const clock = { currentTime: 1 };
  let on = true;
  const played: { id: SfxId; o: PlayOptions }[] = [];
  const batches: Batch[] = [];
  const pending: (() => void)[] = [];
  const prefs = createPrefsStore(memoryPrefs({ ...DEFAULT_PREFS, sfx: 7 }));
  const wiring = wireSfx({
    clock,
    active: () => on,
    play: (id, o) => played.push({ id, o }),
    doc,
    prefs,
    store: {
      onEvents: (l) => {
        batches.push(l);
        return () => undefined;
      },
    },
    later: (f) => pending.push(f),
  });
  /** The end of the event's dispatch: the queued macrotasks run. */
  const settle = (): void => {
    for (const f of pending.splice(0)) f();
  };
  const emit = (events: readonly GameEvent[], byPlayer = true): void => {
    for (const b of batches) b(events, byPlayer);
  };
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}) => {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    doc.body.append(el);
    return el;
  };
  const click = (el: Element): void => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    settle();
  };
  return {
    doc,
    clock,
    prefs,
    wiring,
    played,
    emit,
    add,
    click,
    settle,
    ids: () => played.map((p) => p.id),
    silence: () => {
      on = false;
    },
  };
}

const tapped: GameEvent = { type: 'Tapped', amount: Big.from(1) };
const hired: GameEvent = { type: 'CossackHired', n: 1, total: 1 };

describe('ui_click (Q6)', () => {
  it('an enabled button clicks; one whose action sounded in the same dispatch does not', () => {
    const s = setup();
    const plain = s.add('button');
    s.click(plain);
    expect(s.ids()).toEqual(['ui_click']);
    s.clock.currentTime += 1;
    const buy = s.add('button');
    // The action's handler runs before the document's listener (React's root): its batch sounds `tap_coin`.
    buy.addEventListener('click', () => {
      s.emit([tapped]);
    });
    s.click(buy);
    expect(s.ids()).toEqual(['ui_click', 'tap_coin']);
    // A batch with no sound of its own does not silence the click.
    s.clock.currentTime += 1;
    const hire = s.add('button');
    hire.addEventListener('click', () => {
      s.emit([hired]);
    });
    s.click(hire);
    expect(s.ids()).toEqual(['ui_click', 'tap_coin', 'ui_click']);
  });

  it('a raid «Забрати»: its chest sounds at the lid, the button gives no click (no double sound)', () => {
    const s = setup();
    const claim = s.add('button');
    claim.addEventListener('click', () => {
      s.emit([
        {
          type: 'RaidClaimed',
          slot: 0,
          tier: 'm5',
          region: 'samara',
          success: true,
          granted: { ducats: Big.from(1), glory: Big.ZERO, pysanky: 0 },
          relic: null,
        },
      ]);
    });
    s.click(claim);
    expect(s.ids()).toEqual([]);
    s.doc.dispatchEvent(new Event(CHEST_OPEN_EVENT));
    expect(s.ids()).toEqual(['chest_open']);
  });

  it('no click on a disabled button, an aria-disabled one, or one in a disabled fieldset', () => {
    const s = setup();
    s.click(s.add('button', { disabled: '' }));
    s.click(s.add('button', { 'aria-disabled': 'true' }));
    const set = s.add('fieldset', { disabled: '' });
    const inner = s.doc.createElement('button');
    set.append(inner);
    // A disabled form control gets no click from the user agent: dispatch on a child to reach the listener anyway.
    const span = s.doc.createElement('span');
    inner.append(span);
    s.click(span);
    s.click(s.add('div'));
    expect(s.ids()).toEqual([]);
    s.click(s.add('button', { 'aria-disabled': 'false' }));
    expect(s.ids()).toEqual(['ui_click']);
  });

  it(`two clicks within SFX.clickGapMs (${String(SFX.clickGapMs)} ms) give one`, () => {
    const s = setup();
    const b = s.add('button');
    s.click(b);
    s.clock.currentTime += (SFX.clickGapMs - 10) / 1000;
    s.click(b);
    expect(s.ids()).toEqual(['ui_click']);
    s.clock.currentTime += 20 / 1000;
    s.click(b);
    expect(s.ids()).toEqual(['ui_click', 'ui_click']);
  });
});

describe('the «Звуки» slider', () => {
  it('its release clicks once, MIX.volumeRampMs later (at the new level); a pref set by code does not', () => {
    const s = setup();
    const range = s.add('input', { type: 'range' });
    // As React's onChange: the input's own `input` sets the pref.
    range.addEventListener('input', () => {
      s.prefs.set({ sfx: 4 });
    });
    range.dispatchEvent(new Event('input', { bubbles: true }));
    s.settle();
    range.dispatchEvent(new Event('change', { bubbles: true }));
    range.dispatchEvent(new Event('change', { bubbles: true }));
    expect(s.ids()).toEqual(['ui_click']);
    expect(s.played[0]?.o.when).toBeCloseTo(s.clock.currentTime + (SFX.leadMs + MIX.volumeRampMs) / 1000);
    // By code (a reset, the perf spec): no release follows, and a later unrelated change clicks nothing.
    s.prefs.set({ sfx: 9 });
    const other = s.add('input', { type: 'range' });
    other.dispatchEvent(new Event('change', { bubbles: true }));
    range.dispatchEvent(new Event('change', { bubbles: true }));
    expect(s.ids()).toEqual(['ui_click']);
  });

  it('the music slider’s release clicks nothing', () => {
    const s = setup();
    const music = s.add('input', { type: 'range' });
    music.addEventListener('input', () => {
      s.prefs.set({ music: 3 });
    });
    music.dispatchEvent(new Event('input', { bubbles: true }));
    s.settle();
    music.dispatchEvent(new Event('change', { bubbles: true }));
    expect(s.ids()).toEqual([]);
  });
});

describe('cues', () => {
  it('a store batch plays its sounds SFX.leadMs ahead of the clock', () => {
    const s = setup();
    s.emit([tapped], false);
    expect(s.played).toEqual([{ id: 'tap_coin', o: { when: s.clock.currentTime + SFX.leadMs / 1000 } }]);
  });

  it('silent while the sfx bus is: no cue, no click, no knock, no chest', () => {
    const s = setup();
    s.silence();
    s.emit([tapped]);
    s.click(s.add('button'));
    s.wiring.knock(165, { camX: 100, viewW: 130 });
    s.doc.dispatchEvent(new Event(CHEST_OPEN_EVENT));
    expect(s.played).toEqual([]);
  });

  it('a knock plays build_hammer panned by its place in the view; none far off or before a scene', () => {
    const s = setup();
    s.wiring.knock(230, { camX: 100, viewW: 130 });
    expect(s.played[0]?.id).toBe('build_hammer');
    expect(s.played[0]?.o.pan).toBeCloseTo(SFX.knockPan);
    s.wiring.knock(1_000, { camX: 100, viewW: 130 });
    s.wiring.knock(165, undefined);
    expect(s.played).toHaveLength(1);
  });
});
