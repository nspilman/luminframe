void main() {
  vec4 source = texture2D(imageTexture, vUv);
  float y = dot(source.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 chroma = source.rgb - y;
  // Stop at the first gamut boundary so strong colors keep their hue.
  float high = max(chroma.r, max(chroma.g, chroma.b));
  float low = -min(chroma.r, min(chroma.g, chroma.b));
  float limit = min((1.0 - y) / max(high, 0.0001), y / max(low, 0.0001));
  float scale = min(1.0 + saturation * 0.01, max(1.0, limit));
  gl_FragColor = vec4(clamp(y + scale * chroma, 0.0, 1.0), source.a);
}
