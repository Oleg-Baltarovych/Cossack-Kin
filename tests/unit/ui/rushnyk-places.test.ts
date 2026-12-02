// The рушник in exactly three places (ADR 014, SPEC §6.1; plan M4.5 UI-13 AC): a window's title plaque, a section
// heading's rule, the middle of the HUD's lower edge. Every strip is `<Rushnyk place=…>`; this lists where each place
// may stand, so a fourth place (or a strip drawn some other way) fails here and goes to ADR 014 first.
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
  // Place 1: the windows' title board (WindowTitle) and the raid map's head, the same board across the screen.
  title: ['components/WindowChrome.tsx', 'components/RaidMap.tsx'],
  // Place 2: the section rule, only through SectionHeading.
  section: ['components/Rushnyk.tsx'],
  // Place 3: the HUD's lower edge.
  hud: ['components/Hud.tsx'],
};

describe('the рушник stands in exactly three places (ADR 014)', () => {
  it('the three places of ADR 014, no more', () => {
    expect(Object.keys(RUSHNYK_PLACES).sort()).toEqual(['hud', 'section', 'title']);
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
    expect([...found.keys()].sort()).toEqual(Object.keys(ALLOWED).sort());
    for (const [place, at] of Object.entries(ALLOWED))
      expect([...(found.get(place) ?? [])].sort(), place).toEqual([...at].sort());
  });

  it('the рушник piece and the stitch colour are drawn nowhere else', () => {
    for (const { file, text } of files) {
      if (file !== 'components/Rushnyk.tsx') expect(text, file).not.toMatch(/<FrameArt\s+id="rushnyk"/);
      // The crimson stitch is the HUD strip's fringe only; the section's old running stitch is gone.
      if (file.endsWith('.css') && file !== 'components/Hud.module.css')
        expect(text, file).not.toMatch(/--ui-stitch\b/);
    }
  });
});
