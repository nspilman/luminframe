void main() {
  // Radius measures the reach in source pixels. Weight colors by coverage
  // so a transparent neighbor cannot introduce a dark fringe.
  vec2 strideUV = (radius / 3.0) / resolution;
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
  vec3 color = blur.a > 0.0 ? blur.rgb / blur.a : vec3(0.0);
  gl_FragColor = vec4(color, blur.a / total);
}
