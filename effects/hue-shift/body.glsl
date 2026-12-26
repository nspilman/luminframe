void main() {
  vec4 source = texture2D(imageTexture, vUv);
  vec3 c = source.rgb;
  float hi = max(c.r, max(c.g, c.b));
  float lo = min(c.r, min(c.g, c.b));
  float span = hi - lo;
  float sector = 0.0;
  if (span > 0.0) {
    if (hi == c.r) sector = (c.g - c.b) / span;
    else if (hi == c.g) sector = (c.b - c.r) / span + 2.0;
    else sector = (c.r - c.g) / span + 4.0;
  }
  vec3 wheel = mod(sector + degreesOffset / 60.0 + vec3(0.0, 4.0, 2.0), 6.0);
  vec3 rgb = lo + span * clamp(abs(wheel - 3.0) - 1.0, 0.0, 1.0);
  gl_FragColor = vec4(rgb, source.a);
}
