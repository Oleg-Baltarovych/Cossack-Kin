/** `true` in dev and `--mode test` builds, `false` in production (vite.config.ts `define`). */
declare const __CK_DEBUG__: boolean;
/** The game's version from `package.json` (vite.config.ts `define`; «Про гру», UI-11). */
declare const __CK_VERSION__: string;

/** Build config for the native ads (plan M8-07, `.env.example`); unset in dev and in the web build. */
interface ImportMetaEnv {
  /** `1`: the debug shell's opt-in to Google's test rewarded unit (and the UMP debug geography). */
  readonly VITE_ADMOB_TEST?: string;
  /** The release AdMob rewarded unit id; unset without the opt-in → no ads. */
  readonly VITE_ADMOB_REWARDED_ID?: string;
  /** `EEA`: UMP debug geography for the consent-form device check (read only with the opt-in). */
  readonly VITE_UMP_DEBUG_GEOGRAPHY?: string;
}
