import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import master from '../../../assets-src/palettes/master.json';
import own from '../../../src/ui/palette.json';
import { DEFAULT_PREFS, type LookChoice } from '../../../src/platform/prefs.ts';
import {
  applyPalette,
  applyRoles,
  roleColors,
  themeOf,
  trackScale,
  UI_RECIPES,
  UI_ROLES,
  uiScale,
  type UiRole,
} from '../../../src/ui/theme.ts';

const UI_DIR = join(import.meta.dirname, '../../../src/ui');
const THEMES = ['day', 'night'] as const;

describe('uiScale (M1-17)', () => {
  it('390 css px at DPR 3: one logical px = 1 css px, row text 14 px, HUD amounts 20 px', () => {
    const s = uiScale(390, 844, 3);
    expect(s.px).toBe(1);
    expect([s.fontS, s.fontM]).toEqual([14, 20]);
  });

  it('tap targets: at least 44 css px and a whole number of logical px', () => {
    for (const [w, h, dpr] of [
      [390, 844, 3],
      [360, 800, 3],
      [412, 915, 3.5],
      [390, 844, 2],
    ] as const) {
      const s = uiScale(w, h, dpr);
      expect(s.tap).toBeGreaterThanOrEqual(44);
      expect(Math.abs(s.tap / s.px - Math.round(s.tap / s.px))).toBeLessThan(1e-9);
      expect(s.tap - s.px).toBeLessThan(44);
    }
    expect(uiScale(412, 915, 3.5).tap).toBeCloseTo((39 * 4) / 3.5, 9);
  });
});

describe('uiScale larger text (UI-03, Q2)', () => {
  it.each([
    [360, 800, 3],
    [390, 844, 3],
    [412, 915, 3.5],
  ] as const)('%i×%i@%s: both sizes grow; --px and --tap unchanged; row text never under 14 css px', (w, h, dpr) => {
    const normal = uiScale(w, h, dpr, 'normal');
    const large = uiScale(w, h, dpr, 'large');
    expect(uiScale(w, h, dpr)).toEqual(normal);
    expect(normal.fontS).toBeGreaterThanOrEqual(14);
    expect(large.fontS / normal.fontS).toBeGreaterThan(1.15);
    expect(large.fontM).toBeGreaterThan(normal.fontM);
    expect(large.px).toBe(normal.px);
    expect(large.tap).toBe(normal.tap);
  });
});

describe('trackScale follows the text pref live (UI-03)', () => {
  it('writes html[data-text] and the font vars, and rewrites them when the pref changes', () => {
    const vars = new Map<string, string>();
    const dataset: Record<string, string> = {};
    const root = {
      dataset,
      style: { setProperty: (k: string, v: string) => vars.set(k, v) },
    } as unknown as HTMLElement; // a stub: only dataset + setProperty are read
    const win = {
      innerWidth: 390,
      innerHeight: 844,
      devicePixelRatio: 3,
      addEventListener() {},
      removeEventListener() {},
    };
    let text: 'normal' | 'large' = 'normal';
    const listeners = new Set<() => void>();
    const prefs = {
      get: () => ({ ...DEFAULT_PREFS, text }),
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    const stop = trackScale(root, win, prefs);
    expect(dataset['text']).toBe('normal');
    expect(vars.get('--font-s')).toBe(`${String(uiScale(390, 844, 3).fontS)}px`);
    text = 'large';
    for (const l of listeners) l();
    expect(dataset['text']).toBe('large');
    expect(vars.get('--font-s')).toBe(`${String(uiScale(390, 844, 3, 'large').fontS)}px`);
    expect(vars.get('--font-m')).toBe(`${String(uiScale(390, 844, 3, 'large').fontM)}px`);
    expect(vars.get('--px')).toBe('1px');
    stop();
    expect(listeners.size).toBe(0);
  });
});

/** WCAG relative luminance and contrast ratio of two #rrggbb colours. */
const lum = (hex: string): number => {
  const c = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe('colour roles (ADR 029)', () => {
  const palette = new Set([...Object.values(master.ramps), ...Object.values(own.ramps)].flat());
  const css = readdirSync(UI_DIR, { recursive: true, encoding: 'utf8' })
    // The loading screen is drawn before any variable exists: loading.test holds its two colours to the palette.
    .filter((f) => f.endsWith('.css') && f !== 'loading.css')
    .map((f) => ({ file: f, text: readFileSync(join(UI_DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }));

  it('every role resolves into a colour of master.json or ui/palette.json', () => {
    expect(Object.keys(UI_ROLES).length).toBeGreaterThan(0);
    for (const theme of THEMES)
      for (const [role, hex] of Object.entries(roleColors(theme)))
        expect(palette.has(hex), `${theme} --ui-${role} = ${hex}`).toBe(true);
  });

  it('applyPalette writes one --ui-<role> variable per role, next to the ramps', () => {
    const vars = new Map<string, string>();
    const dataset: Record<string, string> = {};
    const root = {
      dataset,
      style: { setProperty: (k: string, v: string) => vars.set(k, v) },
    } as unknown as HTMLElement; // a stub: only dataset + setProperty are read
    applyPalette(root);
    // The default look is the dark one (owner 2026-12-30).
    for (const [role, hex] of Object.entries(roleColors('night'))) expect(vars.get(`--ui-${role}`)).toBe(hex);
    expect(dataset['look']).toBe('night');
    expect(vars.get('--c-wood-0')).toBe(master.ramps.wood[0]);
    // The other look rewrites every role in place.
    applyRoles(root, 'day');
    for (const [role, hex] of Object.entries(roleColors('day'))) expect(vars.get(`--ui-${role}`)).toBe(hex);
    expect(dataset['look']).toBe('day');
  });

  it('the look is the player’s; «Авто» follows the phase: white by day, black from dusk (ADR 030)', () => {
    const over = (look: LookChoice) => (['day', 'dusk', 'night'] as const).map((p) => themeOf(look, p));
    expect(over('auto')).toEqual(['day', 'night', 'night']);
    expect(over('light')).toEqual(['day', 'day', 'day']);
    expect(over('dark')).toEqual(['night', 'night', 'night']);
    expect(lum(roleColors('day').frame)).toBeGreaterThan(0.6);
    expect(lum(roleColors('night').frame)).toBeLessThan(0.05);
  });

  it('UI CSS holds no colour literals and no slate (stone) ramp', () => {
    expect(css.length).toBeGreaterThan(10);
    for (const { file, text } of css) {
      expect(text, file).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(text, file).not.toMatch(/\b(rgba?|hsla?)\(/i);
      expect(text, file).not.toMatch(/--c-stone-/);
    }
  });

  it('every --ui-* variable the CSS reads is a role or a recipe', () => {
    const known = new Set([...Object.keys(UI_ROLES), ...UI_RECIPES]);
    for (const { file, text } of css) {
      for (const [, name] of text.matchAll(/var\(--ui-([a-z0-9-]+)/g))
        expect(known.has(name ?? ''), `${file}: --ui-${String(name)}`).toBe(true);
    }
  });
});

// SPEC §6.8: text reads at ≥ 4.5:1 (WCAG AA) on every surface it sits on, in both looks; a focus ring, a picker's chosen
// face and a bar's share at ≥ 3:1 (1.4.11).
describe.each(THEMES)('contrast of the %s look (ADR 029)', (theme) => {
  const colors = roleColors(theme);
  type Pair = readonly [fg: UiRole, bg: UiRole];
  const low = (pairs: readonly Pair[], min: number): string[] =>
    pairs
      .map(([fg, bg]) => ({ name: `${fg} on ${bg}`, r: ratio(colors[fg], colors[bg]) }))
      .filter(({ r }) => r < min)
      .map(({ name, r }) => `${name}: ${r.toFixed(2)}`);
  const on = (surfaces: readonly UiRole[], texts: readonly UiRole[]): Pair[] =>
    surfaces.flatMap((bg) => texts.map((fg): Pair => [fg, bg]));

  it('every text tier and accent on the sheet, a panel and a card', () => {
    const texts = ['name', 'body', 'desc', 'meta', 'title', 'heading', 'gain', 'short', 'calm'] as const;
    expect(low(on(['frame', 'panel', 'card'], texts), 4.5)).toEqual([]);
  });

  it('words on buttons, tabs, the picker, documents, danger and warnings', () => {
    expect(
      low(
        [
          ['buy-text', 'buy'],
          ['name', 'control'],
          ['title', 'control'],
          ['off-text', 'disabled'],
          ['nav-text', 'nav'],
          ['nav-on-text', 'nav-on'],
          ['on-text', 'on'],
          ['doc-text', 'doc'],
          ['doc-soft', 'doc'],
          ['doc-head', 'doc'],
          ['doc-gain', 'doc'],
          ['danger-text', 'danger'],
          ['danger-soft-text', 'card'],
          ['warn-ink', 'warn-plaque'],
          ['warn-text', 'card'],
        ],
        4.5,
      ),
    ).toEqual([]);
  });

  it('the focus ring, what is chosen and a bar’s share against what they stand on', () => {
    expect(
      low(
        [
          ...on(['frame', 'panel', 'card', 'control'], ['focus']),
          ['on', 'card'],
          ['progress', 'track'],
          ['nav-on', 'nav'],
        ],
        3,
      ),
    ).toEqual([]);
  });

  it('gold is for buying and claiming only: a bar never fills with it', () => {
    expect(UI_ROLES.progress.map(([ramp]) => ramp)).not.toContain('gold');
  });
});
