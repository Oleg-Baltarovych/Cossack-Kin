// Android backup rules (owner decision 3, 2026-12-15; M8-17b; docs/release/data-safety.md): `allowBackup` stays on, and
// both rule files — `dataExtractionRules` (Android 12+: cloud backup and device transfer) and `fullBackupContent`
// (Android 11 and lower) — back up ONLY the WebView's localStorage, where the save and the device prefs live. An
// `<include>` limits a backup to what it lists, so one include per section is the whole policy; no `<exclude>` needed.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const RES = 'android/app/src/main/res/xml';
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
/** Chromium's WebView localStorage (LevelDB) under the app's data dir (Chrome 81+ profile layout). */
const WEBVIEW_LOCAL_STORAGE = 'app_webview/Default/Local Storage/';

/** The rules of an XML file, comments dropped: `[section, element, domain, path]`. */
function rules(file: string): string[][] {
  const xml = readFileSync(`${RES}/${file}`, 'utf8').replace(/<!--[\s\S]*?-->/gu, '');
  const out: string[][] = [];
  let section = '';
  for (const m of xml.matchAll(/<(\/?)([\w-]+)([^>]*)>/gu)) {
    const [, close = '', tag = '', attrs = ''] = m;
    if (tag === 'include' || tag === 'exclude') {
      const domain = /domain="([^"]*)"/u.exec(attrs)?.[1] ?? '';
      const path = /path="([^"]*)"/u.exec(attrs)?.[1] ?? '';
      out.push([section, tag, domain, path]);
    } else if (tag !== 'xml') section = close === '' && !attrs.trim().endsWith('/') ? tag : '';
  }
  return out;
}

describe('Android backup rules (M8-17b)', () => {
  it('the manifest keeps allowBackup on and points at both rule files', () => {
    expect(manifest).toContain('android:allowBackup="true"');
    expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');
    expect(manifest).toContain('android:fullBackupContent="@xml/backup_rules"');
  });

  it('Android 12+: cloud backup and device transfer include only the WebView localStorage', () => {
    expect(rules('data_extraction_rules.xml')).toEqual([
      ['cloud-backup', 'include', 'root', WEBVIEW_LOCAL_STORAGE],
      ['device-transfer', 'include', 'root', WEBVIEW_LOCAL_STORAGE],
    ]);
  });

  it('Android 11 and lower: the same single include', () => {
    expect(rules('backup_rules.xml')).toEqual([['full-backup-content', 'include', 'root', WEBVIEW_LOCAL_STORAGE]]);
  });
});
