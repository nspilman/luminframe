/** Keep effect coordinates relative to the photo while render targets include its gutters. */
export function extendEffectSampling(shader: string): string {
  const body = shader
    .replace(/\btexture2D\s*\(\s*imageTexture\s*,/g, 'lfSampleImage(imageTexture,')
    .replace(/\btexture2D\s*\(\s*prevFrame\s*,/g, 'lfSampleHistory(prevFrame,');
  return `
uniform vec2 lfCanvasScale;
uniform bool lfExpanded;
uniform bool lfInputIsSurface;
vec4 lfSampleBounds(sampler2D tex, vec2 photoUV, bool surface, float bias) {
  if (!lfExpanded) return texture2D(tex, photoUV, bias);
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
