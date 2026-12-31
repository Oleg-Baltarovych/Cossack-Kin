// @vitest-environment jsdom
// The loading screen (M9-20): there until the world's first frame, then out of the page for good.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import master from '../../../assets-src/palettes/master.json';
import capacitor from '../../../capacitor.config.ts';
import { endLoading, trackLoading } from '../../../src/ui/loading.ts';
import { LOADING_FRAMES } from '../../../tools/build-icon.ts';

const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/ui/loading.css', 'utf8');
const screen = (): HTMLElement | null => document.getElementById('loading');

describe('the loading screen', () => {
  beforeEach(() => {
    document.body.innerHTML =
      new DOMParser().parseFromString(html, 'text/html').querySelector('#loading')?.outerHTML ?? '';
    delete document.body.dataset['ready'];
    document.documentElement.dataset['motion'] = 'full';
  });

  it('is in index.html itself and names the game', () => {
    expect(screen()?.textContent.trim()).toBe('Cossack Kin');
  });

  it.each(['1', 'error'])('fades at the world’s answer (data-ready=%s), then leaves the page', async (ready) => {
    trackLoading();
    document.body.dataset['other'] = 'x';
    await Promise.resolve();
    expect(screen()?.dataset['done']).toBeUndefined();
    document.body.dataset['ready'] = ready;
    await Promise.resolve();
    expect(screen()?.dataset['done']).toBe('');
    screen()?.dispatchEvent(new Event('transitionend'));
    expect(screen()).toBeNull();
    expect(() => {
      endLoading();
    }).not.toThrow();
  });

  it('goes at once under «менше руху»', () => {
    document.documentElement.dataset['motion'] = 'reduced';
    endLoading();
    expect(screen()).toBeNull();
  });

  it('has only the palette’s colours, on the night blue of Android’s start screen', () => {
    const night = master.ramps.cloth[0];
    expect(css.match(/#[0-9a-f]{3,8}\b/gi)).toEqual([night, master.ramps.plaster[5]]);
    expect(css).not.toMatch(/\b(rgba?|hsla?)\(/i);
    expect(capacitor.backgroundColor).toBe(night);
    const android = readFileSync('android/app/src/main/res/values/ic_launcher_background.xml', 'utf8');
    expect(android.toLowerCase()).toContain(night);
  });

  it('plays as many frames as the picture has', () => {
    expect(css).toContain(`steps(${String(LOADING_FRAMES)})`);
    expect(css).toContain(`width: ${String(LOADING_FRAMES * 100)}%`);
  });
});
