void main() {
  vec4 source = texture2D(imageTexture, vUv);
  // The radius spreads a fixed, centered kernel from zero to 20 pixels.
  // Normalizing it keeps the glow's brightness independent of its size.
  vec2 strideUV = (glowRadius * 20.0 / 3.0) / resolution;
  vec3 glow = vec3(0.0);
  float total = 0.0;
  for (float i = -3.0; i <= 3.0; i += 1.0) {
    for (float j = -3.0; j <= 3.0; j += 1.0) {
      vec4 tap = texture2D(imageTexture, vUv + vec2(i, j) * strideUV);
      float w = exp(-(i * i + j * j) / 6.0);
      glow += tap.rgb * tap.a * w;
      total += w;
    }
  }
  glow = glow / total * glowColor;
  gl_FragColor = vec4(source.rgb + (1.0 - source.rgb) * glow, source.a);
}
