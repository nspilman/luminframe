void main() {
  float theta = radians(angleDeg);
  vec2 stepUV = vec2(cos(theta), sin(theta)) * (distancePx / 20.0) / resolution;
  vec4 sum = vec4(0.0);
  for (int i = -10; i <= 10; ++i) {
    vec4 tap = texture2D(imageTexture, clamp(vUv + float(i) * stepUV, 0.0, 1.0));
    sum += vec4(tap.rgb * tap.a, tap.a);
  }
  gl_FragColor = vec4(sum.rgb / max(sum.a, 0.0001), sum.a / 21.0);
}
