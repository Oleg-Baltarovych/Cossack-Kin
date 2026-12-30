// Binds Capacitor Preferences to the phone's storage (ADR 034, M9-03). A lazy chunk: main.tsx asks for it only when the
// Capacitor bridge says native; the web never loads it (`check:dist` `nativeInStart`). Never `clear()`: other plugins'
// keys may live in the same file.
import { Preferences } from '@capacitor/preferences';
import { openStore, type PreferencesLike } from './nativeStore.ts';

// The installed 8.0.2 typings are the check that the subset matches the plugin.
const plugin: PreferencesLike = Preferences;

export const openPreferences = (): ReturnType<typeof openStore> => openStore(plugin);
