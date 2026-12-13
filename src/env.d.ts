/** `true` in dev and `--mode test` builds, `false` in production (vite.config.ts `define`). */
declare const __CK_DEBUG__: boolean;
/** The game's version from `package.json` (vite.config.ts `define`; «Про гру», UI-11). */
declare const __CK_VERSION__: string;

/** Build config for the native ads (plan M8-07, `.env.example`); unset in dev and in the web build. */
interface ImportMetaEnv {
  /** The release AdMob rewarded unit id; unset → Google's test unit. */
  readonly VITE_ADMOB_REWARDED_ID?: string;
  /** `EEA`: UMP debug geography for the consent-form device check (debug shell only). */
  readonly VITE_UMP_DEBUG_GEOGRAPHY?: string;
}
