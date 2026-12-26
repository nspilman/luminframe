void main() {
  vec2 delta = vUv - center;
  float radiusPx = 0.01 * radius * min(resolution.x, resolution.y);
  float d = clamp(length(delta * resolution) / radiusPx, 0.0, 1.0);
  float scale = 1.0 - amount * (1.0 - d) * (1.0 - d);
  gl_FragColor = texture2D(imageTexture, clamp(center + delta * scale, 0.0, 1.0));
}
