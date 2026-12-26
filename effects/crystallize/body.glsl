float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 grid = vUv * resolution / cellSize;
  vec2 base = floor(grid);

  // Track the two closest seeds. A tie marks the edge between cells.
  float d1 = 4.0, d2 = 4.0;
  vec2 nearest = base;
  for (float y = -1.0; y <= 1.0; y += 1.0) {
    for (float x = -1.0; x <= 1.0; x += 1.0) {
      vec2 cell = base + vec2(x, y);
      vec2 seed = cell + vec2(hash(cell), hash(cell + 7.3));
      float d = length(grid - seed);
      if (d < d1) { d2 = d1; d1 = d; nearest = seed; }
      else if (d < d2) { d2 = d; }
    }
  }

  vec4 color = texture2D(imageTexture, nearest * cellSize / resolution);
  if (border > 0.0) color.rgb *= smoothstep(0.0, border, d2 - d1);
  gl_FragColor = color;
}
