void main() {
  vec4 color = texture2D(imageTexture, vUv);
  float gray = dot(color.rgb, vec3(0.299, 0.587, 0.114));

  // At the highest black point only pure white survives.
  gray = blackPoint < 1.0 ? smoothstep(blackPoint, 1.0, gray) : step(1.0, gray);
  gray = (gray - 0.5) * contrast + 0.5;
  gl_FragColor = vec4(vec3(clamp(gray, 0.0, 1.0)), color.a);
}
