// Android's «Назад» (M9-04, SPEC §9.4) behind the same `BackButton` as the browser's (back.ts). The press is the game's
// only while something is open: `guard` turns the plugin's handler on and off, and with it off Android does its own
// thing — the game goes to the background, with the system's back animation. The app plugin 8.1.3 swallows a press while
// its handler is on and nobody listens, so it starts off (`disableBackButtonHandler`, capacitor.config.ts), and a new
// page turns it off again: the page before a reload may have left it on.
// Lazy: only nativeShell.ts imports it, and only on native.
import type { BackButton } from './back.ts';

/** The subset of `@capacitor/app` used here (checked against the installed typings in nativeShell.ts). */
export interface AppLike {
  addListener(event: 'backButton', cb: () => void): Promise<unknown>;
  toggleBackButtonHandler(options: { enabled: boolean }): Promise<void>;
  minimizeApp(): Promise<void>;
}

/** A refused bridge call leaves the button as it was: nothing better to do, and never an unhandled rejection. */
const send = (call: Promise<unknown>): void => {
  call.catch(() => undefined);
};

export function nativeBack(app: AppLike): BackButton {
  const listeners = new Set<() => void>();
  let on = false;
  send(app.toggleBackButtonHandler({ enabled: false }));
  send(
    app.addListener('backButton', () => {
      // Pressed just as the last window closed, before the phone heard `guard(false)`: what Android would have done.
      if (!on) send(app.minimizeApp());
      else for (const cb of [...listeners]) cb();
    }),
  );
  return {
    onBack(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    guard(next) {
      if (next === on) return;
      on = next;
      send(app.toggleBackButtonHandler({ enabled: next }));
    },
  };
}
