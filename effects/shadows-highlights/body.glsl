void main() {
  vec4 source = texture2D(imageTexture, vUv);
  float y = dot(source.rgb, vec3(0.2126, 0.7152, 0.0722));
  float low = 1.0 - smoothstep(0.0, 0.65, y);
  float high = smoothstep(0.35, 1.0, y);
  // Anchor pure black and white while opening the adjacent midtones.
  float lift = (low * shadows + high * highlights) * 0.01;
  vec3 adjusted = source.rgb + lift * source.rgb * (1.0 - source.rgb);
  gl_FragColor = vec4(adjusted, source.a);
}
