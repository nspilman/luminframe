void main() {
  vec4 source = texture2D(imageTexture, vUv);
  vec4 background = texture2D(backgroundImage, vUv);
  float distanceFromKey = length(source.rgb - keyColor) / sqrt(3.0);
  float keep = smoothstep(tolerance * 0.01, (tolerance + feather) * 0.01, distanceFromKey);
  gl_FragColor = mix(background, source, keep);
}
