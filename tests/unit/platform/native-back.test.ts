// The phone's «Назад» (M9-04, SPEC §9.4): the game takes the press only while something is open; otherwise the handler
// is off and Android does its own thing (to the background).
import { describe, expect, it, vi } from 'vitest';
import { nativeBack, type AppLike } from '../../../src/platform/nativeBack.ts';

function phone() {
  const calls: string[] = [];
  let press = (): void => undefined;
  const app: AppLike = {
    addListener: (_event, cb) => {
      press = cb;
      return Promise.resolve();
    },
    toggleBackButtonHandler: ({ enabled }) => {
      calls.push(enabled ? 'on' : 'off');
      return Promise.resolve();
    },
    minimizeApp: () => {
      calls.push('minimize');
      return Promise.resolve();
    },
  };
  return {
    app,
    calls,
    press: () => {
      press();
    },
  };
}

describe('nativeBack', () => {
  it('starts with the handler off: a reloaded page may have left it on', () => {
    const { app, calls } = phone();
    nativeBack(app);
    expect(calls).toEqual(['off']);
  });

  it('takes the press while something is open and hands it back once nothing is', () => {
    const { app, calls, press } = phone();
    const back = nativeBack(app);
    const heard = vi.fn();
    back.onBack(heard);
    back.guard(true);
    press();
    expect(heard).toHaveBeenCalledTimes(1);
    back.guard(false);
    expect(calls).toEqual(['off', 'on', 'off']);
  });

  it('a press that was on its way as the last window closed sends the game to the background, never nowhere', () => {
    const { app, calls, press } = phone();
    const back = nativeBack(app);
    const heard = vi.fn();
    back.onBack(heard);
    back.guard(true);
    back.guard(false);
    press();
    expect(heard).not.toHaveBeenCalled();
    expect(calls.at(-1)).toBe('minimize');
  });

  it('says nothing to the phone when nothing changed; a removed listener hears no more', () => {
    const { app, calls, press } = phone();
    const back = nativeBack(app);
    const heard = vi.fn();
    const off = back.onBack(heard);
    back.guard(true);
    back.guard(true);
    expect(calls).toEqual(['off', 'on']);
    off();
    press();
    expect(heard).not.toHaveBeenCalled();
  });
});
