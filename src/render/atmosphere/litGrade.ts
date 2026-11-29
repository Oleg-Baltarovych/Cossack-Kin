// The world grade with night light (M4-15a, ADR 015; replaces pixi-filters `ColorMapFilter`): the same 16³ LUT
// lookup — the same un-premultiply, the same lattice maths, output alpha = input alpha — plus a second LUT «under
// fire» and a light map (logical worldRT px, level in alpha): out = mix(grade(c), fire(c), L). Where L = 0 the fire
// branch is skipped, so the output is the old filter's bit for bit (day and dawn frames do not move).
// The light map is read at the px the filter writes: vTextureCoord · uInputSize.xy + uOutputFrame.xy is the px in the
// filter's output target (worldRT for the graded world and the boats, M4-15a step 4 checks it at the frame edge).
// GLSL only (like `moonRim`): a WGSL program is needed once WebGPU is enabled. Pixi compiles filter GLSL in the
// WebGL1 dialect (no `#version 300 es`): no texelFetch/textureSize — the map is sampled nearest at the px centre.
import { BufferImageSource, Filter, GlProgram, UniformGroup, defaultFilterVert, type TextureSource } from 'pixi.js';

// The lookup is pixi-filters' `color-map.frag` (v6.1.5, MIT — THIRD_PARTY.md) line for line, with the fire LUT and the
// light map added.
const FRAGMENT = `
in highp vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform sampler2D uMapTexture;
uniform sampler2D uFireTexture;
uniform sampler2D uLightMap;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform highp vec2 uLightSize;
uniform float uLit;
uniform float uMix;
uniform float uSize;
uniform float uSliceSize;
uniform float uSlicePixelSize;
uniform float uSliceInnerSize;

void main() {
    vec4 color = texture(uTexture, vTextureCoord.xy);
    vec4 adjusted;

    if (color.a > 0.0) {
        color.rgb /= color.a;
        float innerWidth = uSize - 1.0;
        float zSlice0 = min(floor(color.b * innerWidth), innerWidth);
        float zSlice1 = min(zSlice0 + 1.0, innerWidth);
        float xOffset = uSlicePixelSize * 0.5 + color.r * uSliceInnerSize;
        float s0 = xOffset + (zSlice0 * uSliceSize);
        float s1 = xOffset + (zSlice1 * uSliceSize);
        float yOffset = uSliceSize * 0.5 + color.g * (1.0 - uSliceSize);
        vec4 slice0Color = texture(uMapTexture, vec2(s0,yOffset));
        vec4 slice1Color = texture(uMapTexture, vec2(s1,yOffset));
        float zOffset = fract(color.b * innerWidth);
        adjusted = mix(slice0Color, slice1Color, zOffset);

        // By day no map is bound (uLit 0): no light read at all.
        if (uLit > 0.5) {
            highp vec2 px = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
            float light = texture(uLightMap, (floor(px) + 0.5) / uLightSize).a;
            if (light > 0.0) {
                vec4 fire0 = texture(uFireTexture, vec2(s0,yOffset));
                vec4 fire1 = texture(uFireTexture, vec2(s1,yOffset));
                adjusted = mix(adjusted, mix(fire0, fire1, zOffset), light);
            }
        }

        color.rgb *= color.a;
    }

    finalColor = vec4(mix(color, adjusted, uMix).rgb, color.a);

}`;

export interface LitGradeFilter {
  readonly filter: Filter;
  /** The light map the grade reads (a logical-size render target), or `null` for none (L = 0 everywhere). */
  setLightMap(map: TextureSource | null): void;
  destroy(): void;
}

/**
 * `grade` and `fire` are 256×16 LUT strips (16³, x = b·16 + r, y = g) sampled linearly between the lattice steps; the
 * caller owns both sources. With no light map an empty 1×1 texture stands in.
 */
export function createLitGrade(grade: TextureSource, fire: TextureSource): LitGradeFilter {
  for (const lut of [grade, fire]) {
    lut.scaleMode = 'linear';
    lut.autoGenerateMipmaps = false;
  }
  const size = grade.height;
  const sliceSize = 1 / size;
  const slicePixelSize = sliceSize / size;
  const uniforms = new UniformGroup({
    uMix: { value: 1, type: 'f32' },
    uLightSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
    uLit: { value: 0, type: 'f32' },
    uSize: { value: size, type: 'f32' },
    uSliceSize: { value: sliceSize, type: 'f32' },
    uSlicePixelSize: { value: slicePixelSize, type: 'f32' },
    uSliceInnerSize: { value: slicePixelSize * (size - 1), type: 'f32' },
  });
  const empty = new BufferImageSource({
    resource: new Uint8Array(4),
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    scaleMode: 'nearest',
    autoGenerateMipmaps: false,
  });
  const filter = new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: 'lit-grade' }),
    resources: {
      litGradeUniforms: uniforms,
      uMapTexture: grade,
      uFireTexture: fire,
      uLightMap: empty,
    },
    resolution: 1,
    antialias: 'off',
  });
  let current: TextureSource = empty;
  return {
    filter,
    setLightMap(map) {
      const next = map ?? empty;
      const size = uniforms.uniforms.uLightSize;
      const on = map ? 1 : 0;
      if (size[0] !== next.width || size[1] !== next.height || uniforms.uniforms.uLit !== on) {
        size[0] = next.width;
        size[1] = next.height;
        uniforms.uniforms.uLit = on;
        uniforms.update();
      }
      if (next === current) return;
      current = next;
      filter.resources.uLightMap = next;
    },
    destroy() {
      filter.destroy();
      empty.destroy();
    },
  };
}
