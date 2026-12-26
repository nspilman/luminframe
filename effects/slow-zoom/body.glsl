void main() {
  float phase = time * speed * (6.2831853 / 60.0);
  float scale = 1.0 + zoom * 0.005 * (1.0 - cos(phase));
  gl_FragColor = texture2D(imageTexture, center + (vUv - center) / scale);
}
