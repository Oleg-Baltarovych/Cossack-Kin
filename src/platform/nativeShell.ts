// Binds the Capacitor plugins the start needs on the phone: Preferences for the storage (ADR 034, M9-03) and App for
// «Назад» (M9-04). One lazy chunk: main.tsx asks for it only when the Capacitor bridge says native; the web never loads
// it (`check:dist` `nativeInStart`). Never `Preferences.clear()`: other plugins' keys may live in the same file.
import { App } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';
import type { BackButton } from './back.ts';
import { nativeBack, type AppLike } from './nativeBack.ts';
import { openStore, type PreferencesLike } from './nativeStore.ts';

// The installed typings (App 8.1.3, Preferences 8.0.2) are the check that the subsets match the plugins.
const app: AppLike = App;
const preferences: PreferencesLike = Preferences;

export const openPreferences = (): ReturnType<typeof openStore> => openStore(preferences);
export const openBackButton = (): BackButton => nativeBack(app);
