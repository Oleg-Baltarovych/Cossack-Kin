// M7-09: the world on screen for the sound (`render/onScreen.ts`, read by the audio chunk through a lazy import of the
// render entry). Two worlds overlap during a land change or a land view: the latest shown wins, and the old one's
// release (after the new one is up) leaves the new one on screen.
import { describe, expect, it } from 'vitest';
import { SKY_KEYS } from '../../../src/render/atmosphere/skyKeys.ts';
import { SOUND_SKY, showWorld, soundSceneOnScreen } from '../../../src/render/onScreen.ts';
import type { SoundScene } from '../../../src/render/scene.ts';

const scene = (land: SoundScene['land']): SoundScene => ({
  land,
  camX: 0,
  viewW: 130,
  minutes: 780,
  sky: SOUND_SKY,
  weather: 'clear',
  wind: 0.5,
  water: undefined,
  zones: [],
  river: null,
});

const world = (land: SoundScene['land']) => ({ soundScene: () => scene(land) });

describe('the world on screen (soundSceneOnScreen)', () => {
  it('none before a world is up; the world shown after; none once it is released', () => {
    expect(soundSceneOnScreen()).toBeUndefined();
    const release = showWorld(world('khortytsia'));
    expect(soundSceneOnScreen()?.land).toBe('khortytsia');
    release();
    expect(soundSceneOnScreen()).toBeUndefined();
  });

  it('a new world (land change, land view) takes the screen; the old one’s release afterwards leaves it', () => {
    const old = showWorld(world('khortytsia'));
    const next = showWorld(world('velykyi-luh'));
    old();
    expect(soundSceneOnScreen()?.land).toBe('velykyi-luh');
    next();
    expect(soundSceneOnScreen()).toBeUndefined();
  });

  it('reads the scene on every call (the camera and the clock move)', () => {
    let camX = 10;
    const release = showWorld({ soundScene: () => ({ ...scene('khortytsia'), camX }) });
    expect(soundSceneOnScreen()?.camX).toBe(10);
    camX = 400;
    expect(soundSceneOnScreen()?.camX).toBe(400);
    release();
  });

  it('SOUND_SKY carries the sky keys’ dusk, night and dawn', () => {
    const at = (id: string) => SKY_KEYS.find((k) => k.id === id)?.at;
    expect(SOUND_SKY).toEqual({ dusk: at('dusk'), night: at('night'), dawn: at('dawn') });
  });
});
