void main() {
  vec4 sum = vec4(0.0);
  vec2 reach = (center - vUv) * (amount * 0.01);
  for (int i = 0; i < 24; ++i) {
    vec4 tap = texture2D(imageTexture, vUv + reach * (float(i) / 23.0));
    sum += vec4(tap.rgb * tap.a, tap.a);
  }
  gl_FragColor = vec4(sum.rgb / max(sum.a, 0.0001), sum.a / 24.0);
}
