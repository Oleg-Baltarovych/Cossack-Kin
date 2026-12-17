// The world on screen, for the sound (M7-09, SPEC §7.1/§7.2, Q7): the audio chunk reads `soundSceneOnScreen()` through
// a lazy import of the render entry (`render/index.ts`) — no start bytes, no DOM. Two worlds overlap during a land
// change or a land view (the new one starts before the old one is gone), so the latest shown wins and a world's
// release clears it only while it is still the one shown.
import { SKY_KEYS } from './atmosphere/skyKeys.ts';
import type { SoundScene, SoundSky } from './scene.ts';

interface Shown {
  soundScene(): SoundScene;
}

let shown: Shown | null = null;

/** Puts `world` on screen for the sound; the returned release clears it unless a later world took its place. */
export function showWorld(world: Shown): () => void {
  shown = world;
  return () => {
    if (shown === world) shown = null;
  };
}

/** The scene of the world on screen; undefined before a world is up or between two worlds. */
export function soundSceneOnScreen(): SoundScene | undefined {
  return shown?.soundScene();
}

const keyAt = (id: 'dusk' | 'night' | 'dawn'): number => {
  const key = SKY_KEYS.find((k) => k.id === id);
  if (!key) throw new Error(`onScreen: no ${id} key`);
  return key.at;
};

/**
 * The sky's keys the sound follows (`SoundScene.sky`): given by the render, so the audio chunk imports nothing of the
 * start code for them (the sky keys live in the start chunk: an import from the audio chunk costs start bytes).
 */
export const SOUND_SKY: SoundSky = { dusk: keyAt('dusk'), night: keyAt('night'), dawn: keyAt('dawn') };
