// The intro (plan M9-05, SPEC §10): the welcome beat «Берег Дніпра» told in three pictures. One still sheet,
// `atlases/intro.png`, a scene under a scene; the generator (assets-src/gen/intro/scenes) and the window read this one
// table, so the start loads no JSON for it. Pure.
import type { StoryBeatId } from '../content/story.ts';

/** The beat whose window is the intro: it comes once, on a new game's first tick (also after a reset). */
export const INTRO_BEAT: StoryBeatId = 'khortytsia.shore';

/** A scene's size and the rows from one scene to the next, px of the sheet (the gap keeps a scaled edge clean). */
export const INTRO = { w: 308, h: 150, pitch: 158 } as const;

/** The scenes in order: the last one is the beat's own title and text (`storyKeys`), so it needs no words of its own. */
export const INTRO_SCENES = ['road', 'rapids', 'shore'] as const;
