// Photo samples are sRGB. A stop doubles linear light before contrast.
vec3 linearLight(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec3 displayColor(vec3 c) {
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
void main() {
  vec4 source = texture2D(imageTexture, vUv);
  vec3 exposed = displayColor(linearLight(source.rgb) * exp2(exposure));
  vec3 result = (exposed - 0.5) * (1.0 + contrast / 100.0) + 0.5;
  gl_FragColor = vec4(clamp(result, 0.0, 1.0), source.a);
}
