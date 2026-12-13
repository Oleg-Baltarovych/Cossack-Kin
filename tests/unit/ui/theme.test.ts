import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import master from '../../../assets-src/palettes/master.json';
import { DEFAULT_PREFS } from '../../../src/platform/prefs.ts';
import { applyPalette, roleColors, trackScale, UI_RECIPES, UI_ROLES, uiScale } from '../../../src/ui/theme.ts';

const UI_DIR = join(import.meta.dirname, '../../../src/ui');

describe('uiScale (M1-17)', () => {
  it('one font px is a whole number of device px at every common DPR (the pixel font stays crisp)', () => {
    for (const dpr of [1, 1.5, 2, 2.625, 3, 3.5]) {
      const s = uiScale(390, 844, dpr);
      for (const size of [s.fontS, s.fontM]) {
        const devicePerFontPx = (size * dpr) / 8;
        expect(Math.abs(devicePerFontPx - Math.round(devicePerFontPx))).toBeLessThan(1e-9);
      }
      expect(s.fontM).toBeGreaterThan(s.fontS);
    }
  });

  it('390 css px at DPR 3: one logical px = 1 css px, row text 10.67 px, HUD counters 16 px', () => {
    const s = uiScale(390, 844, 3);
    expect(s.px).toBe(1);
    expect(s.fontS).toBeCloseTo(32 / 3, 9);
    expect(s.fontM).toBe(16);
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
  /** Device px per font px of a font size in css px. */
  const device = (size: number, dpr: number): number => (size * dpr) / 8;

  it.each([
    // css w, h, dpr → normal small/medium device px per font px → large
    [360, 800, 3, 4, 6, 5, 7],
    [390, 844, 3, 4, 6, 5, 7],
    [412, 915, 3.5, 5, 8, 6, 9],
  ] as const)('%i×%i@%s: %i/%i → %i/%i device px; --px and --tap unchanged', (w, h, dpr, s, m, ls, lm) => {
    const normal = uiScale(w, h, dpr, 'normal');
    const large = uiScale(w, h, dpr, 'large');
    expect(uiScale(w, h, dpr)).toEqual(normal);
    expect(device(normal.fontS, dpr)).toBeCloseTo(s, 9);
    expect(device(normal.fontM, dpr)).toBeCloseTo(m, 9);
    expect(device(large.fontS, dpr)).toBeCloseTo(ls, 9);
    expect(device(large.fontM, dpr)).toBeCloseTo(lm, 9);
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

describe('colour roles (M4-16a, ADR 014)', () => {
  const palette = new Set(Object.values(master.ramps).flat());
  const css = readdirSync(UI_DIR, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.css'))
    .map((f) => ({ file: f, text: readFileSync(join(UI_DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }));

  it('every role resolves into a colour of master.json', () => {
    expect(Object.keys(UI_ROLES).length).toBeGreaterThan(0);
    for (const [role, hex] of Object.entries(roleColors())) {
      expect(palette.has(hex), `--ui-${role} = ${hex}`).toBe(true);
    }
  });

  it('text on parchment (UI-11 «Про гру») and on the UI-12 danger/warning surfaces: ≥ 4.5:1 on its fill (WCAG AA)', () => {
    const colors = roleColors();
    // UI-13: document windows (story beats, the return window, the relic's legend) add a gain and a quiet line.
    for (const role of ['parch-ink', 'parch-soft', 'parch-head', 'parch-gain'] as const)
      expect(ratio(colors[role], colors.parchment), role).toBeGreaterThanOrEqual(4.5);
    // UI-13: the road bar's fill is its own role, never the buy gold, and reads against the bar's ink (≥ 3:1, a graphic).
    expect(UI_ROLES.progress[0]).not.toBe('gold');
    expect(ratio(colors.progress, colors.edge)).toBeGreaterThanOrEqual(3);
    // UI-12: the dangerous buttons' words on their faces, the future-save value on the summary card, the plaque's «!».
    for (const [text, fill] of [
      ['danger-text', 'danger'],
      ['danger-soft-text', 'card'],
      ['warn-text', 'card'],
      ['plate-ink', 'warn-plaque'],
    ] as const)
      expect(ratio(colors[text], colors[fill]), `${text} on ${fill}`).toBeGreaterThanOrEqual(4.5);
  });

  it('applyPalette writes one --ui-<role> variable per role, next to the ramps', () => {
    const vars = new Map<string, string>();
    const root = { style: { setProperty: (k: string, v: string) => vars.set(k, v) } } as unknown as HTMLElement; // a stub: only setProperty is read
    applyPalette(root);
    for (const [role, hex] of Object.entries(roleColors())) expect(vars.get(`--ui-${role}`)).toBe(hex);
    expect(vars.get('--c-wood-0')).toBe(master.ramps.wood[0]);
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

// M4.5 AC 6 (UI-16): text on the new shell's surfaces reads at ≥ 4.5:1 (WCAG AA); a focus ring and the picture parts
// at ≥ 3:1 (1.4.11). The pairs are the ones theme.ts documents: text tiers on the surface each sits on.
describe('contrast on the M4.5 shell (AC 6)', () => {
  const colors = roleColors();
  const AA = 4.5;
  const check = (pairs: readonly (readonly [keyof typeof colors, keyof typeof colors])[], min: number): void => {
    for (const [fg, bg] of pairs) expect(ratio(colors[fg], colors[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
  };

  it('tab labels: the others (desc) on the beam planks, the chosen one (title) on the sheet wood', () => {
    check(
      [
        ['desc', 'panel'],
        ['title', 'frame'],
      ],
      AA,
    );
  });

  it('name, body and desc on the frame, panels and cards; meta and a shortage only on the wood-0 surfaces', () => {
    for (const surface of ['frame', 'panel', 'card'] as const)
      check(
        [
          ['name', surface],
          ['body', surface],
          ['desc', surface],
          ['heading', surface],
          ['title', surface],
        ],
        AA,
      );
    // meta / short pass on wood 0 only (theme.ts): a panel takes desc.
    check(
      [
        ['meta', 'frame'],
        ['meta', 'card'],
        ['short', 'frame'],
        ['short', 'card'],
      ],
      AA,
    );
    check(
      [
        ['gain', 'panel'],
        ['gain', 'card'],
      ],
      AA,
    );
    // M8-08: an ad's reason line («Ліміт вичерпано», the countdown, «Реклама недоступна») and the fair's line sit on
    // the sheet's wood, a row and the gift's card.
    check(
      [
        ['calm', 'frame'],
        ['calm', 'panel'],
        ['calm', 'card'],
      ],
      AA,
    );
  });

  it('buy and claim words on gold (rest and pressed), the name-plate on brass, a disabled price on its flat face', () => {
    check(
      [
        ['buy-text', 'buy'],
        ['buy-text', 'buy-lo'],
        ['plate-ink', 'brass'],
        ['off-price', 'disabled'],
      ],
      AA,
    );
  });

  it('the focus ring against every surface a control sits on (≥ 3:1)', () => {
    check(
      [
        ['focus', 'frame'],
        ['focus', 'panel'],
        ['focus', 'card'],
        ['focus', 'control'],
      ],
      3,
    );
  });
});
