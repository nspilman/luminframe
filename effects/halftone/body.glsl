void main() {
  vec4 color = texture2D(imageTexture, vUv);
  float lum = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  mat2 rot = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
  vec2 grid = rot * (vUv * resolution) / dotSize;
  vec2 cell = fract(grid) - 0.5;

  // Invert the ramp to put ink inside the dot.
  float radius = (1.0 - lum) * 0.75;
  float ink = 1.0 - smoothstep(radius - 0.05, radius + 0.05, length(cell));
  gl_FragColor = vec4(mix(vec3(1.0), inkColor, ink), color.a);
}
