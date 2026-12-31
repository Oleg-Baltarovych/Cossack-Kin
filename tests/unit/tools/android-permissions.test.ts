// The permissions of the Android app. Vibration (M9-04): the WebView's `navigator.vibrate` is silent without VIBRATE,
// and no plugin asks for it. Notifications (ADR 027, M6-12): the plugin's own manifest brings POST_NOTIFICATIONS
// and declares an exact-alarm permission, which Play keeps for clocks and calendars — ours takes it out of the merged
// manifest. Read from both sources (no Gradle here), so a plugin upgrade that declares another one fails this test.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const permissions = (path: string): readonly (readonly [name: string, removed: boolean])[] => {
  const xml = readFileSync(path, 'utf8').replace(/<!--[\s\S]*?-->/gu, '');
  return [...xml.matchAll(/<uses-permission[^>]*android:name="android\.permission\.(\w+)"[^>]*>/gu)].map(
    ([tag, name = '']) => [name, tag.includes('tools:node="remove"')] as const,
  );
};

describe('Android permissions', () => {
  const plugin = permissions('node_modules/@capacitor/local-notifications/android/src/main/AndroidManifest.xml');
  const app = permissions('android/app/src/main/AndroidManifest.xml');
  const removed = app.filter(([, gone]) => gone).map(([name]) => name);
  const merged = [...plugin, ...app.filter(([, gone]) => !gone)]
    .map(([name]) => name)
    .filter((n) => !removed.includes(n));

  it('the plugin’s, less every exact alarm', () => {
    expect(merged).toContain('POST_NOTIFICATIONS');
    expect(merged).toContain('RECEIVE_BOOT_COMPLETED');
    expect(merged.filter((n) => n.includes('EXACT_ALARM'))).toEqual([]);
  });

  it('the app asks for vibration itself', () => {
    expect(merged).toContain('VIBRATE');
  });

  it('both exact-alarm permissions are taken out, whoever declares them', () => {
    expect([...removed].sort()).toEqual(['SCHEDULE_EXACT_ALARM', 'USE_EXACT_ALARM']);
  });
});
