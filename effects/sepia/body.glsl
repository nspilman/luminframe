void main() {
  vec4 src = texture2D(imageTexture, vUv);
  vec3 sepia = vec3(
    dot(src.rgb, vec3(0.393, 0.769, 0.189)),
    dot(src.rgb, vec3(0.349, 0.686, 0.168)),
    dot(src.rgb, vec3(0.272, 0.534, 0.131))
  );
  gl_FragColor = vec4(clamp(sepia, 0.0, 1.0), src.a);
}
