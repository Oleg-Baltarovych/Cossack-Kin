// DOM UI theme (SPEC §5.3, §6.1; ADR 029 «Біла хата»; .claude/rules/ui.md). Colours come from the master palette, so the
// UI CSS holds no hex of its own. Components read colour ROLES (`--ui-<role>`): one meaning per role, each a pair of
// palette refs — whitewash and blue by day, navy at dusk and at night (`applyRoles`, driven by ui/components/
// DocumentPhase.tsx). The recipes that combine roles live in global.css (UI_RECIPES).
// Sizes: `--px` is one logical px of the world in CSS px (a whole number of device px), the unit of every box, gap and
// icon. Text is a smooth font (Rubik), so its two sizes need no pixel grid: `--font-s` (row text) and `--font-m` (the
// HUD's amounts, window titles). `--tap` is the tap-target side: at least 44 css px, in whole logical px. Button juice
// (plan M2-26, content BUTTON): `--press-y` is the pressed offset and `--hop-y` the affordable hop, both in whole
// logical px; `--hop-ms` its length.
import master from '../../assets-src/palettes/master.json';
import { BUTTON } from '../content/juice.ts';
import type { Prefs, TextSize } from '../platform/prefs.ts';
import type { SkyPhase } from '../render/atmosphere/skyKeys.ts';
import { computeViewport } from '../render/viewport.ts';

/** Text sizes in logical px (≈ css px on the phones); «Більший текст» takes the second column. */
const FONT_S_PX: Record<TextSize, number> = { normal: 14, large: 17 };
const FONT_M_PX: Record<TextSize, number> = { normal: 20, large: 23 };
/** Minimum tap target, css px (SPEC §6.8: 44×44 pt). */
const TAP_MIN_CSS_PX = 44;

type Ramp = keyof typeof master.ramps;
type Ref = readonly [ramp: Ramp, index: number];
/** The UI's two looks: `day`, and `night` from dusk to dawn. */
export type UiTheme = 'day' | 'night';

/**
 * Colour roles (ADR 029): role → [day, night]. Surfaces: `frame` (the sheet, a window), `panel` (a block or a head on
 * it), `card` (raised a step off it), `control` (a button that neither buys nor claims), `disabled` (flat), `nav` (the
 * tab bar). Accents: gold = buy or claim now and nothing else, blue = levels, headings and what is chosen, crimson =
 * embroidery, the lit row, a shortage and danger, green = a gain. Text tiers: name > body > desc > meta; each reads at
 * ≥ 4.5:1 on every surface it sits on in both looks (theme.test).
 */
export const UI_ROLES = {
  // Surfaces.
  frame: [
    ['plaster', 5],
    ['cloth', 0],
  ],
  panel: [
    ['plaster', 5],
    ['cloth', 0],
  ],
  card: [
    ['plaster', 6],
    ['cloth', 1],
  ],
  control: [
    ['water', 6],
    ['cloth', 2],
  ],
  disabled: [
    ['plaster', 4],
    ['cloth', 0],
  ],
  // A picture's tile (a building, a hero, a relic, an entry's icon): sky by day, deep water at night.
  tile: [
    ['water', 6],
    ['water', 2],
  ],
  // Lines: a card's outline, a control's and a window's outline, a disabled box's rim and a plain rule.
  line: [
    ['plaster', 3],
    ['cloth', 2],
  ],
  edge: [
    ['cloth', 1],
    ['cloth', 3],
  ],
  'edge-off': [
    ['plaster', 3],
    ['cloth', 2],
  ],
  rule: [
    ['plaster', 3],
    ['cloth', 2],
  ],
  // Culture-tree prerequisite lines: plain, and a learned path.
  link: [
    ['plaster', 2],
    ['cloth', 3],
  ],
  'link-on': [
    ['cloth', 2],
    ['water', 6],
  ],
  // A control's lit top and shaded foot.
  'control-hi': [
    ['water', 7],
    ['cloth', 3],
  ],
  'control-lo': [
    ['water', 5],
    ['cloth', 1],
  ],
  // The tab bar: its ground and words; the chosen tab's face and words.
  nav: [
    ['cloth', 2],
    ['water', 0],
  ],
  'nav-text': [
    ['water', 7],
    ['plaster', 3],
  ],
  'nav-on': [
    ['plaster', 6],
    ['cloth', 3],
  ],
  'nav-on-text': [
    ['cloth', 1],
    ['plaster', 6],
  ],
  // Accents.
  // What is chosen (a picker's option, a switch that is on) and its words.
  on: [
    ['cloth', 2],
    ['water', 6],
  ],
  'on-text': [
    ['plaster', 6],
    ['cloth', 0],
  ],
  // A row lit by a tap or a quest, an opened node; keyboard focus has its own `focus` ring (≥ 3:1 on every surface).
  select: [
    ['crimson', 3],
    ['crimson', 5],
  ],
  focus: [
    ['cloth', 1],
    ['plaster', 6],
  ],
  buy: [
    ['gold', 4],
    ['gold', 4],
  ],
  'buy-hi': [
    ['gold', 5],
    ['gold', 5],
  ],
  'buy-lo': [
    ['gold', 2],
    ['gold', 2],
  ],
  'buy-text': [
    ['ink', 0],
    ['ink', 0],
  ],
  heading: [
    ['cloth', 2],
    ['water', 6],
  ],
  title: [
    ['cloth', 1],
    ['plaster', 6],
  ],
  gain: [
    ['grass', 2],
    ['grass', 6],
  ],
  short: [
    ['crimson', 3],
    ['crimson', 5],
  ],
  calm: [
    ['water', 3],
    ['water', 6],
  ],
  dot: [
    ['crimson', 4],
    ['crimson', 4],
  ],
  'dot-rim': [
    ['plaster', 6],
    ['plaster', 6],
  ],
  // A bar's groove and its share: never the buy gold — nothing on a bar can be bought.
  track: [
    ['plaster', 4],
    ['cloth', 0],
  ],
  progress: [
    ['cloth', 3],
    ['water', 5],
  ],
  // A scroller's foot over a window's footer (UI-13 art review: the chest).
  'scroll-shade': [
    ['plaster', 3],
    ['water', 0],
  ],
  // A document (a story beat, the return window, a relic's legend, «Про гру»): linen by day, a navy page at night.
  doc: [
    ['plaster', 6],
    ['cloth', 1],
  ],
  'doc-text': [
    ['ink', 0],
    ['plaster', 6],
  ],
  'doc-soft': [
    ['plaster', 0],
    ['plaster', 3],
  ],
  'doc-head': [
    ['crimson', 3],
    ['crimson', 5],
  ],
  'doc-gain': [
    ['grass', 2],
    ['grass', 6],
  ],
  // Dangerous actions (UI-12 art review): the final «Так, скинути прогрес» is a filled crimson button; a step that only
  // leads there is a card-coloured face with crimson words.
  danger: [
    ['crimson', 3],
    ['crimson', 3],
  ],
  'danger-hi': [
    ['crimson', 4],
    ['crimson', 4],
  ],
  'danger-lo': [
    ['crimson', 2],
    ['crimson', 2],
  ],
  'danger-text': [
    ['plaster', 6],
    ['plaster', 6],
  ],
  'danger-soft-text': [
    ['crimson', 3],
    ['crimson', 5],
  ],
  // A save «from the future» in the import summary: a small gold «!» plaque with ink words, the value in crimson.
  'warn-plaque': [
    ['gold', 3],
    ['gold', 3],
  ],
  'warn-ink': [
    ['ink', 0],
    ['ink', 0],
  ],
  'warn-text': [
    ['crimson', 3],
    ['crimson', 5],
  ],
  /** «Товар дня»'s mark: the world's own pennant (M6-15). */
  pennant: [
    ['gold', 3],
    ['gold', 3],
  ],
  // Text tiers.
  name: [
    ['ink', 0],
    ['plaster', 6],
  ],
  body: [
    ['ink', 1],
    ['plaster', 5],
  ],
  desc: [
    ['plaster', 0],
    ['plaster', 3],
  ],
  meta: [
    ['plaster', 0],
    ['plaster', 2],
  ],
  'off-text': [
    ['plaster', 0],
    ['plaster', 2],
  ],
  // The ground strip under a portrait's feet.
  ground: [
    ['grass', 4],
    ['grass', 1],
  ],
  // Window scrims.
  scrim: [
    ['cloth', 0],
    ['water', 0],
  ],
} as const satisfies Record<string, readonly [day: Ref, night: Ref]>;

export type UiRole = keyof typeof UI_ROLES;

/** `--ui-*` recipes defined in global.css: not colours themselves. */
export const UI_RECIPES: readonly string[] = ['corner', 'corner-s'];

/** Each role's hex from the master palette in `theme`. */
export function roleColors(theme: UiTheme): Record<UiRole, string> {
  // An empty object typed as the full record: the loop below assigns every key of UI_ROLES before it is returned.
  const out = {} as Record<UiRole, string>;
  // Object.entries loses the key type; the keys are exactly UiRole by construction.
  for (const [role, [day, night]] of Object.entries(UI_ROLES) as [UiRole, readonly [Ref, Ref]][]) {
    const [ramp, i] = theme === 'day' ? day : night;
    const hex = master.ramps[ramp][i];
    if (hex === undefined) throw new Error(`theme: --ui-${role} → ${ramp} ${String(i)} is not in the palette`);
    out[role] = hex;
  }
  return out;
}

/** The look of a phase of the day: navy from dusk, so a bright sheet never glares over the evening. */
export const themeOf = (phase: SkyPhase): UiTheme => (phase === 'day' ? 'day' : 'night');

/** Writes the colour roles of `theme` on `root`. */
export function applyRoles(root: HTMLElement, theme: UiTheme): void {
  for (const [role, hex] of Object.entries(roleColors(theme))) root.style.setProperty(`--ui-${role}`, hex);
}

/** Writes the palette variables (once) and the day's roles: the look until the game's clock is known. */
export function applyPalette(root: HTMLElement): void {
  for (const [ramp, colors] of Object.entries(master.ramps)) {
    colors.forEach((hex, i) => {
      root.style.setProperty(`--c-${ramp}-${String(i)}`, hex);
    });
  }
  applyRoles(root, 'day');
}

export interface UiScale {
  /** One logical px in CSS px. */
  readonly px: number;
  readonly fontS: number;
  readonly fontM: number;
  /** A tap target's side: ≥ 44 css px and a whole number of logical px (the pixel grid). */
  readonly tap: number;
}

/** The UI sizes in CSS px for a `cssW` × `cssH` viewport at `dpr`. */
export function uiScale(cssW: number, cssH: number, dpr: number, text: TextSize = 'normal'): UiScale {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const px = computeViewport(cssW, cssH, ratio).scale / ratio;
  // 1e-9: 44 / (4 / 3.5) is 38.5000…01 in floats, not 39 logical px.
  const tap = Math.ceil(TAP_MIN_CSS_PX / px - 1e-9) * px;
  return { px, fontS: FONT_S_PX[text] * px, fontM: FONT_M_PX[text] * px, tap };
}

type ScaleWindow = Pick<
  Window,
  'innerWidth' | 'innerHeight' | 'devicePixelRatio' | 'addEventListener' | 'removeEventListener'
>;

/** The text pref source (ui/prefs.ts `PrefsStore`); without one the text is `normal`. */
export interface TextPrefSource {
  get(): Pick<Prefs, 'text'>;
  subscribe(listener: () => void): () => void;
}

/**
 * Keeps `--px` (+ unitless `--px-n`), `--font-s` and `--font-m` on `root` in step with the viewport and the text pref
 * (`root[data-text]`, UI-03: a change applies live, no reload); returns the stop function.
 */
export function trackScale(root: HTMLElement, win: ScaleWindow = window, prefs?: TextPrefSource): () => void {
  const apply = (): void => {
    const text = prefs?.get().text ?? 'normal';
    const s = uiScale(win.innerWidth, win.innerHeight, win.devicePixelRatio, text);
    root.dataset['text'] = text;
    root.style.setProperty('--px', `${String(s.px)}px`);
    // The same as a bare number, for `transform: scale()` (UI icons, M2-14).
    root.style.setProperty('--px-n', String(s.px));
    root.style.setProperty('--font-s', `${String(s.fontS)}px`);
    root.style.setProperty('--font-m', `${String(s.fontM)}px`);
    // The big size at normal text: the HUD's amounts keep it under larger text (row 1 has no room, UI-08 review).
    root.style.setProperty(
      '--font-m-n',
      `${String(uiScale(win.innerWidth, win.innerHeight, win.devicePixelRatio).fontM)}px`,
    );
    root.style.setProperty('--tap', `${String(s.tap)}px`);
    root.style.setProperty('--press-y', `${String(BUTTON.pressPx * s.px)}px`);
    root.style.setProperty('--hop-y', `${String(BUTTON.hopPx * s.px)}px`);
    root.style.setProperty('--hop-ms', `${String(BUTTON.hopMs)}ms`);
  };
  apply();
  win.addEventListener('resize', apply);
  const stopPrefs = prefs?.subscribe(apply);
  return () => {
    win.removeEventListener('resize', apply);
    stopPrefs?.();
  };
}
