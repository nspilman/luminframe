void main() {
  // A fractional radius moves symmetric pairs of taps together. Zero
  // leaves the source untouched before brightness and saturation.
  vec4 color = texture2D(imageTexture, vUv);
  if (blurAmount > 0.0) {
    vec2 strideUV = (blurAmount / 3.0) / resolution;
    vec4 blur = vec4(0.0);
    float total = 0.0;
    for (float i = -3.0; i <= 3.0; i += 1.0) {
      for (float j = -3.0; j <= 3.0; j += 1.0) {
        vec4 tap = texture2D(imageTexture, vUv + vec2(i, j) * strideUV);
        float w = exp(-(i * i + j * j) / 6.0);
        blur += vec4(tap.rgb * tap.a, tap.a) * w;
        total += w;
      }
    }
    color.rgb = blur.a > 0.0 ? blur.rgb / blur.a : vec3(0.0);
    color.a = blur.a / total;
  }
  float gray = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  color.rgb = mix(vec3(gray), color.rgb, saturation) * brightness;
  gl_FragColor = vec4(clamp(color.rgb, 0.0, 1.0), color.a);
}
