void main() {
  vec4 source = texture2D(imageTexture, vUv);
  vec3 shift = vec3(temperature, 0.0, -temperature) + tint * vec3(0.5, -1.0, 0.5);
  // Weight the midtones so the endpoints stay neutral.
  vec3 adjusted = source.rgb + 0.005 * shift * source.rgb * (1.0 - source.rgb);
  gl_FragColor = vec4(adjusted, source.a);
}
