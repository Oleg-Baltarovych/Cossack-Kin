// The native shell (ADR 003, 021; plan M8-07): Android debug shell for the device checks of ads, UMP and billing.
// Icon, splash, release signing — M9. The web build (`pnpm build` → dist/) is the app; `pnpm exec cap sync android`
// copies it into the shell. No server URL and no allowNavigation (security.md: the app never leaves its own bundle).
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.cossackkin.game',
  appName: 'Козацький хутір',
  webDir: 'dist',
  android: {
    // Mixed (http) content never loads in the https://localhost WebView.
    allowMixedContent: false,
  },
};

export default config;
