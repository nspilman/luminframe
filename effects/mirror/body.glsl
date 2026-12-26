void main() {
  vec2 uv = vUv;
  float pivot = seam * 0.01;
  float axis = horizontalSeam ? uv.y : uv.x;
  float reflected = pivot + (reverseSide ? 1.0 : -1.0) * abs(axis - pivot);
  // Mirror at the image edge too, so an off-center seam never smears.
  reflected = 1.0 - abs(mod(reflected, 2.0) - 1.0);
  if (horizontalSeam) uv.y = reflected;
  else uv.x = reflected;
  gl_FragColor = texture2D(imageTexture, uv);
}
