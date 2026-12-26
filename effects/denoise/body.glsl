void main() {
  vec4 source = texture2D(imageTexture, vUv);
  float sigma = tolerance / 255.0;
  vec3 sum = vec3(0.0);
  float weights = 0.0;
  for (int y = -2; y <= 2; ++y) {
    for (int x = -2; x <= 2; ++x) {
      vec2 d = vec2(float(x), float(y));
      vec4 tap = texture2D(imageTexture, clamp(vUv + d / resolution, 0.0, 1.0));
      vec3 delta = (tap.rgb - source.rgb) / sigma;
      float w = tap.a * exp(-0.32 * dot(d, d) - 0.5 * dot(delta, delta));
      sum += w * tap.rgb;
      weights += w;
    }
  }
  gl_FragColor = vec4(sum / max(weights, 0.0001), source.a);
}
