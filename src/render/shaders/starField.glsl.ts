/**
 * Real stars as points, in parsecs, in the background pass. Magnitudes are astronomers' brightness
 * steps: each step down is about 2.5 times brighter.
 */
export const starFieldVertex = /* glsl */ `
/** Magnitude seen from 10 parsecs. */
attribute float magnitude;
attribute vec3 tint;
#ifdef MOVING
/** Tenths of a kilometre per second, and the parsecs each has covered since 2000. */
attribute vec3 velocity;
uniform float uDrift;
#endif
uniform float uPixelRatio;
/** Faintest magnitude shown. */
uniform float uLimit;
uniform float uFade;
varying vec3 vColor;

void main() {
#ifdef MOVING
  vec4 mv = modelViewMatrix * vec4(position + velocity * uDrift, 1.0);
#else
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
#endif
  // Scaled first, so squares of tiny or huge distances stay inside the float range.
  float reach = max(max(abs(mv.x), abs(mv.y)), max(abs(mv.z), 1e-12));
  float parsecs = reach * length(mv.xyz / reach);
  float apparent = magnitude + 5.0 * log2(parsecs) * 0.30103 - 5.0;
  float steps = uLimit - apparent;
  if (steps < 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    vColor = vec3(0.0);
    return;
  }
  // A screen cannot show the true range of brightness, so bright stars also grow.
  float size = min(2.0 + 0.5 * steps + 0.07 * steps * steps, 14.0);
  vColor = tint * min(0.1 + 0.08 * steps * steps, 1.0) * uFade;
  gl_PointSize = size * uPixelRatio;
  // Points only need a direction, and dividing here keeps far stars away from the clip planes.
  gl_Position = projectionMatrix * vec4(mv.xyz / reach, 1.0);
}
`;

export const starFieldFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float core = 1.0 - smoothstep(0.15, 0.95, r);
  gl_FragColor = vec4(vColor * core, 1.0);
  #include <colorspace_fragment>
}
`;

export const lineVertex = /* glsl */ `
attribute vec3 velocity;
uniform float uDrift;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + velocity * uDrift, 1.0);
}
`;

export const lineFragment = /* glsl */ `
uniform float uFade;
void main() {
  gl_FragColor = vec4(vec3(0.42, 0.55, 0.75) * 0.5 * uFade, 1.0);
}
`;
