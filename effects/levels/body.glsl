void main() {
  vec4 source = texture2D(imageTexture, vUv);
  vec3 inputRange = (source.rgb * 100.0 - blackPoint) / (whitePoint - blackPoint);
  vec3 mapped = pow(clamp(inputRange, 0.0, 1.0), vec3(1.0 / gammaValue));
  gl_FragColor = vec4(mapped, source.a);
}
