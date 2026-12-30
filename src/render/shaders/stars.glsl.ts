/** GPU points in parsecs. Drawn in the background pass, which has no depth. */
export const starVertex = /* glsl */ `
attribute float luminosity;
attribute float tint;
uniform float uPixelRatio;
varying vec3 vColor;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d2 = max(dot(mv.xyz, mv.xyz), 1e-6);
  float flux = 45.0 * luminosity / d2;
  // Dim stars keep a minimum size and lose brightness instead, so they do not flicker.
  float size = clamp(1.4 + 1.1 * log2(1.0 + flux), 1.4, 7.0);
  float brightness = clamp(sqrt(flux), 0.0, 1.0);
  vColor = mix(vec3(1.0, 0.80, 0.62), vec3(0.72, 0.83, 1.0), tint) * brightness;
  gl_PointSize = size * uPixelRatio;
  gl_Position = projectionMatrix * mv;
}
`;

export const starFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float falloff = 1.0 - smoothstep(0.15, 1.0, r);
  gl_FragColor = vec4(vColor * falloff, 1.0);
  #include <colorspace_fragment>
}
`;
