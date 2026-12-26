void main() {
  gl_FragColor = vec4(tintColor, texture2D(imageTexture, vUv).a);
}
