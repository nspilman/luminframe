/** Keep effect coordinates relative to the photo while render targets include its gutters. */
export function extendEffectSampling(shader: string): string {
  const body = shader
    .replace(/varying\s+vec2\s+vUv\s*;/, '')
    .replace(/\bvUv\b/g, 'lfEffectUV')
    .replace(/\btexture2D\s*\(\s*imageTexture\s*,/g, 'lfSampleImage(imageTexture,')
    .replace(/\btexture2D\s*\(\s*prevFrame\s*,/g, 'lfSampleHistory(prevFrame,');
  return `
varying vec2 vUv;
uniform vec2 lfCanvasScale;
// Continue the displacement at the nearest photo edge instead of evaluating
// nonlinear effects arbitrarily far outside their authored coordinate domain.
#define lfEffectUV (lfExpanded ? clamp(vUv, vec2(0.0), vec2(1.0)) : vUv)
uniform bool lfExpanded;
uniform bool lfInputIsSurface;
vec4 lfSampleBounds(sampler2D tex, vec2 photoUV, bool surface, float bias) {
  if (!lfExpanded) return texture2D(tex, photoUV, bias);
  photoUV += vUv - clamp(vUv, vec2(0.0), vec2(1.0));
  vec2 uv = surface ? (photoUV - 0.5) / lfCanvasScale + 0.5 : photoUV;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec4(0.0);
  return texture2D(tex, uv, bias);
}
vec4 lfSampleImage(sampler2D tex, vec2 uv, float bias) { return lfSampleBounds(tex, uv, lfInputIsSurface, bias); }
vec4 lfSampleImage(sampler2D tex, vec2 uv) { return lfSampleImage(tex, uv, 0.0); }
vec4 lfSampleHistory(sampler2D tex, vec2 uv, float bias) { return lfSampleBounds(tex, uv, true, bias); }
vec4 lfSampleHistory(sampler2D tex, vec2 uv) { return lfSampleHistory(tex, uv, 0.0); }
${body}`;
}
