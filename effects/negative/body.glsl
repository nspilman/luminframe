void main() {
  vec4 source = texture2D(imageTexture, vUv);
  gl_FragColor = vec4(1.0 - source.rgb, source.a);
}
