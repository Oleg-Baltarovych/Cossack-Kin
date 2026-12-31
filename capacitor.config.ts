// The native shell (ADR 003, 021; plan M8-07): Android debug shell for the device checks of ads, UMP and billing.
// Icons and start screen: tools/build-icon.ts; release signing — M9. The web build (`pnpm build` → dist/) is the app; `pnpm exec cap sync android`
// copies it into the shell. No server URL and no allowNavigation (security.md: the app never leaves its own bundle).
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.cossackkin.game',
  appName: 'Cossack Kin',
  webDir: 'dist',
  // The start screen's night blue (cloth 0, res/values/ic_launcher_background.xml): no white flash before the page.
  backgroundColor: '#151c3a',
  android: {
    // Mixed (http) content never loads in the https://localhost WebView.
    allowMixedContent: false,
  },
  plugins: {
    // «Назад» is Android's until the game has something open (src/platform/nativeBack.ts, M9-04).
    App: { disableBackButtonHandler: true },
    // The mill's white shape (res/drawable-*, `pnpm icon`), coloured crimson 3 in the shade (M9-02).
    LocalNotifications: { smallIcon: 'ic_stat_mill', iconColor: '#b8203f' },
  },
};

export default config;
