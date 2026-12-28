// Layer 6 — effects (parallax 1.0, graded, SPEC §6.2). Chimney smoke (plan M2-11): every prop with a `smoke` vent
// (khatas, the potter, the tavern, the smithy, the Sich's kurins) whose plot stands puffs `QUALITY_TIERS[q].smoke`
// particles (render/fx/smoke.ts) that drift with the game's wind; «менше руху» shows a still plume instead (no
// particles). The puffs are binary-alpha frames of the scene atlas, so the layer batches with the ground and the
// world's night grade darkens them like the roofs (no glow over the sky). In autumn (M6-14) leaves fall from the oaks
// and willows here too (render/fx/leaves.ts). Weather particles live in the light layer.
import { Container, Sprite, Texture } from 'pixi.js';
import type { Prop, SmokeVent, WorldLayout } from '../../content/villages/khortytsia.layout.ts';
import { LEAVES, QUALITY_TIERS } from '../atmosphere/config.ts';
import { createLeafWinds, leafAt, leafCount, leafCrowns } from '../fx/leaves.ts';
import { claimParticles } from '../fx/registry.ts';
import { smokePuffs, stillPlume, type Puff } from '../fx/smoke.ts';
import { plotShown } from '../scene.ts';
import type { SeasonLook } from '../season.ts';
import type { Quality } from '../settings.ts';
import { createLayer, type LessMotion, type WorldLayer } from './Layer.ts';

/**
 * A chimney is drawn while its mouth is within this many px of the view: a puff is ≤ 9 px wide and a gale bends the
 * plume ≲ 50 px downwind (SMOKE.rise × lean.gale).
 */
const CULL_MARGIN = 56;
/** Puffs a chimney holds in the high tier: made once. A season with more smoke adds its own when it comes. */
const MAX_PUFFS = Math.max(...Object.values(QUALITY_TIERS).map((t) => t.smoke));

export interface FxLayerOptions {
  readonly layout: WorldLayout;
  readonly frame: (name: string) => Texture;
  /** A piece only the season has (render/season.ts): the falling leaves. */
  readonly extra: (name: string) => Texture | null;
  readonly lessMotion: LessMotion;
  /** `null` = auto, starts at med. */
  readonly quality: Quality | null;
}

interface Chimney {
  readonly prop: Prop;
  readonly vent: SmokeVent;
  /** World column of the mouth; also the chimney's puff seed (stable when props are inserted before it). */
  readonly x: number;
  readonly sprites: Sprite[];
}

export function createFxLayer({ layout, frame, extra, lessMotion, quality }: FxLayerOptions): WorldLayer {
  return createLayer('fx', 1, (container) => {
    const young = frame('smoke/idle/00');
    const frames: readonly Texture[] = [young, frame('smoke/idle/01'), frame('smoke/idle/02')];
    const smoke = new Container({ label: 'smoke' });
    container.addChild(smoke);
    const grow = (sprites: Sprite[], count: number): void => {
      while (sprites.length < count) {
        const s = new Sprite({ texture: young, roundPixels: true });
        // Every generated frame carries its anchor; the default is the generator's (bottom centre).
        s.anchor.copyFrom(young.defaultAnchor ?? { x: 0.5, y: 1 });
        s.visible = false;
        smoke.addChild(s);
        sprites.push(s);
      }
    };
    const chimneys: Chimney[] = [];
    for (const prop of layout.props) {
      const vent = prop.smoke;
      if (!vent) continue;
      const sprites: Sprite[] = [];
      grow(sprites, MAX_PUFFS);
      chimneys.push({ prop, vent, x: prop.x + vent.dx, sprites });
    }
    const claim = claimParticles();
    const leafLayer = new Container({ label: 'leaves' });
    container.addChild(leafLayer);
    const crowns = leafCrowns(layout.props);
    const leaves: Sprite[] = [];
    const windOf = createLeafWinds();
    /** The leaf frames of the season `worn`: per colour, flat and on edge. */
    let leafFrames: readonly (readonly (Texture | null)[])[] = [];
    let worn: SeasonLook | null = null;
    /** Another season: its sheet's leaves, and none of the last one's held. */
    const wearLeaves = (season: SeasonLook | null): void => {
      worn = season;
      const own = season?.leaves
        ? LEAVES.colours.map((c) => ['00', '01'].map((n) => extra(`leaf.${c}/idle/${n}`)))
        : [];
      // A sheet without them: no leaves, and none claimed.
      leafFrames = own.every((pair) => pair.every((t): t is Texture => t !== null)) ? own : [];
      if (leafFrames.length > 0) return;
      for (const s of leaves) s.destroy();
      leaves.length = 0;
    };
    let tier: Quality = quality ?? 'med';
    let horizon = 0;
    let viewW = 0;
    const hide = (sprites: readonly Sprite[], from: number): void => {
      for (let i = from; i < sprites.length; i++) {
        const s = sprites[i];
        if (s) s.visible = false;
      }
    };
    return {
      resize: (size) => {
        horizon = size.horizon;
        viewW = size.viewW;
      },
      setQuality: (q) => {
        tier = q;
      },
      dispose: () => {
        claim.release();
      },
      update: ({ ambient, scene, camX, season, sky }) => {
        if (season !== worn) wearLeaves(season);
        const plume = season?.smoke ?? undefined;
        const perChimney = plume ? plume.puffs[tier] : QUALITY_TIERS[tier].smoke;
        // The claim counts every standing chimney's puffs, on screen or not: like the campfire sparks, a particle
        // claim is the world-wide worst case (`.claude/rules/render.md` «World and scene»), so the budget reading does not jump with
        // the camera — only the drawing is culled.
        let live = 0;
        const still = lessMotion();
        for (const { prop, vent, x, sprites } of chimneys) {
          const shown = plotShown(prop.plot, scene.tiers, scene.variants);
          if (shown && !still) live += perChimney;
          if (!shown || x < camX - CULL_MARGIN || x > camX + viewW + CULL_MARGIN) {
            hide(sprites, 0);
            continue;
          }
          const at = { x, y: horizon + prop.ground - vent.lift, seed: x };
          const puffs: readonly Puff[] = still
            ? stillPlume(at, scene.wind, plume)
            : smokePuffs(ambient, at, scene.wind, perChimney, plume);
          grow(sprites, puffs.length);
          for (let i = 0; i < puffs.length; i++) {
            const p = puffs[i];
            const s = sprites[i];
            if (!p || !s) continue;
            s.visible = true;
            s.position.set(p.x, p.y);
            const texture = frames[p.frame];
            if (texture && s.texture !== texture) s.texture = texture;
          }
          hide(sprites, puffs.length);
        }
        const falling = still || leafFrames.length === 0 || crowns.length === 0 ? 0 : leafCount(tier, sky.mix);
        while (leaves.length < falling) {
          const s = new Sprite({ texture: Texture.EMPTY, roundPixels: true });
          leafLayer.addChild(s);
          leaves.push(s);
        }
        leaves.forEach((s, i) => {
          const leaf = i < falling ? leafAt(crowns, i, ambient, windOf(i, ambient, scene.wind)) : null;
          const texture = leaf ? leafFrames[leaf.colour]?.[leaf.frame] : null;
          s.visible = !!leaf && !!texture && leaf.x >= camX - 2 && leaf.x <= camX + viewW;
          if (!leaf || !texture || !s.visible) return;
          s.position.set(leaf.x, horizon + leaf.y);
          if (s.texture !== texture) s.texture = texture;
        });
        claim.set(live + falling);
      },
    };
  });
}
