void main() {
  float theta = radians(directionDeg);
  vec2 d = vec2(cos(theta), sin(theta)) * widthPx * 0.5 / resolution;
  vec3 lit = texture2D(imageTexture, clamp(vUv + d, 0.0, 1.0)).rgb;
  vec3 dark = texture2D(imageTexture, clamp(vUv - d, 0.0, 1.0)).rgb;
  float relief = 0.5 + dot(lit - dark, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor = vec4(vec3(clamp(relief, 0.0, 1.0)), texture2D(imageTexture, vUv).a);
}
