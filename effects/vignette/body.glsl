void main() {
  vec4 color = texture2D(imageTexture, vUv);
  // Normalize distance to the frame's corners. Smoothness changes only
  // the width of the falloff, so even the hardest setting reaches the frame.
  float d = distance(vUv, vec2(0.5)) * sqrt(2.0);
  float falloff = smoothstep(mix(0.9, 0.25, smoothness), 1.0, d);
  gl_FragColor = vec4(color.rgb * (1.0 - falloff), color.a);
}
