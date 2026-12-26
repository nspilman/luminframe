void main() {
  vec4 source = texture2D(imageTexture, vUv);
  float d = length((vUv - center) * resolution) / (0.01 * radius * min(resolution.x, resolution.y));
  float mask = 1.0 - smoothstep(1.0 - feather * 0.01, 1.0, d);
  vec3 lit = source.rgb + (1.0 - source.rgb) * lightColor * mask * 0.65;
  gl_FragColor = vec4(lit, source.a);
}
