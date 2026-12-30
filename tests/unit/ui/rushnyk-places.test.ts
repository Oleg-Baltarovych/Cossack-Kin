// The рушник in exactly three places (ADR 029, SPEC §6.1): under a window's title, on a section heading's rule,
// along the sheet's top edge. Every strip is `<Rushnyk place=…>`; this lists where each place
// may stand, so a fourth place (or a strip drawn some other way) fails here and goes to ADR 029 first.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RUSHNYK_PLACES } from '../../../src/ui/components/Rushnyk.tsx';

const UI_DIR = join(import.meta.dirname, '../../../src/ui');
const files = readdirSync(UI_DIR, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.(tsx?|css)$/.test(f))
  .map((f) => ({ file: f.replaceAll('\\', '/'), text: readFileSync(join(UI_DIR, f), 'utf8') }));

/** Where each place stands: the components that draw it. */
const ALLOWED: Readonly<Record<keyof typeof RUSHNYK_PLACES, readonly string[]>> = {
  // Place 1: the windows' titles (WindowTitle) and the raid map's head.
  title: ['components/WindowChrome.tsx', 'components/RaidMap.tsx'],
  // Place 2: the section rule, only through SectionHeading.
  section: ['components/Rushnyk.tsx'],
  // Place 3: the sheet's top edge.
  sheet: ['components/Panel.tsx'],
};

describe('the рушник stands in exactly three places (ADR 029)', () => {
  it('the three places of ADR 029, no more', () => {
    expect(Object.keys(RUSHNYK_PLACES).sort()).toEqual(['section', 'sheet', 'title']);
  });

  it('every strip is a <Rushnyk place> in its own place’s components, and every place is drawn', () => {
    const found = new Map<string, Set<string>>();
    for (const { file, text } of files) {
      for (const m of text.matchAll(/<Rushnyk\s+place="(\w+)"/g)) {
        const place = m[1] ?? '';
        const set = found.get(place) ?? new Set<string>();
        set.add(file);
        found.set(place, set);
      }
    }
    // A computed or moved prop (`place={x}`, `className=… place=…`) would slip past the literal match: every opening tag
    // must be one the literal form counted.
    for (const { file, text } of files) {
      const tags = text.match(/<Rushnyk\b/g)?.length ?? 0;
      const literal = text.match(/<Rushnyk\s+place="\w+"/g)?.length ?? 0;
      expect(tags, `${file}: every <Rushnyk> names its place first, as a literal`).toBe(literal);
    }
    expect([...found.keys()].sort()).toEqual(Object.keys(ALLOWED).sort());
    for (const [place, at] of Object.entries(ALLOWED))
      expect([...(found.get(place) ?? [])].sort(), place).toEqual([...at].sort());
  });

  it('the рушник piece is drawn nowhere else', () => {
    for (const { file, text } of files) {
      // Every FrameArt names its piece as a literal (`id={x}` would hide a рушник), and only Rushnyk.tsx draws this one.
      const arts = text.match(/<FrameArt\b/g)?.length ?? 0;
      const literal = text.match(/<FrameArt\s+id="[\w-]+"/g)?.length ?? 0;
      // The debug `?frames` page draws every piece by its id (dev/test only, compiled out of dist/).
      if (file !== 'components/FrameArt.tsx' && file !== 'debug/FramesPage.tsx')
        expect(arts, `${file}: <FrameArt id="…"> as a literal`).toBe(literal);
      if (file !== 'components/Rushnyk.tsx') expect(text, file).not.toMatch(/<FrameArt\s+id="rushnyk"/);
    }
  });
});
