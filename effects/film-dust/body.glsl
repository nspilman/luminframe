float dustHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.11369, 0.13787));
  q += dot(q, q.yzx + 19.19);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec4 source = texture2D(imageTexture, vUv);
  vec2 p = vUv * resolution / min(resolution.x, resolution.y);
  vec2 grid = p * 36.0;
  vec2 cell = floor(grid) + seed;
  float chance = dustHash(cell);
  vec2 offset = vec2(dustHash(cell + 8.0), dustHash(cell + 29.0)) * 0.8 + 0.1;
  float speck = 1.0 - smoothstep(0.01, 0.075, length(fract(grid) - offset));
  speck *= 1.0 - step(density * 0.01, chance);
  float column = p.x * 20.0;
  vec2 id = vec2(floor(column), seed);
  float x = 0.1 + dustHash(id + 7.0) * 0.8;
  float line = 1.0 - smoothstep(0.0, 0.023, abs(fract(column) - x));
  line *= (1.0 - step(scratches * 0.01, dustHash(id))) * (0.35 + 0.15 * sin(23.0 * p.y + seed));
  float dust = max(line, 0.85 * speck);
  gl_FragColor = vec4(mix(source.rgb, vec3(1.0, 0.97, 0.9), dust), source.a);
}
