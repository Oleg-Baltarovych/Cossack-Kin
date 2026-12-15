// Addresses the game opens outside itself (M8-17b; Play User Data policy, SPEC §4.3, §15). One place for each.

/**
 * The marker a placeholder address carries: `pnpm check:dist --release` and the Android release tasks refuse a build
 * that still holds it (`tools/lib/dist-leaks.ts` `POLICY_TODO_MARKER`, `android/app/build.gradle` — keep in sync).
 */
export const POLICY_PLACEHOLDER_MARKER = '__CK_POLICY_TODO__';

/**
 * The public privacy policy (`docs/release/privacy-policy.md`, hosted by the owner). TODO(owner): the hosted URL —
 * until then a placeholder on the reserved `.invalid` domain (never resolves) that no release may ship.
 */
export const PRIVACY_POLICY_URL = `https://privacy-policy.invalid/${POLICY_PLACEHOLDER_MARKER}`;
