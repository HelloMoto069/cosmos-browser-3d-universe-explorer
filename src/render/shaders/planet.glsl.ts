/** Made-up planets. The pattern is decoration: real terrain comes with Phase 5. */
export const planetFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSunDir;
uniform vec3 uLow;
uniform vec3 uHigh;
uniform vec3 uCap;
/** Shift into the noise, so no two planets look the same. */
uniform vec3 uShift;
/** Bands 0..1, molten glow 0..1, cloud cover 0..1, haze 0..1. */
uniform vec4 uTraits;
/** Colour of the starlight. */
uniform vec3 uStar;
varying vec3 vNormalF;
varying vec3 vToEye;
varying vec3 vLocal;

float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float clouds(vec3 p) {
  float sum = 0.0;
  float weight = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += weight * noise(p);
    p = p * 2.03 + 17.0;
    weight *= 0.5;
  }
  return sum;
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalF);
  vec3 q = normalize(vLocal);
  float day = max(dot(n, uSunDir), 0.0);

  float rough = clouds(q * 2.6 + uShift);
  float swirl = clouds(vec3(q.x * 2.0, q.y * 9.0, q.z * 2.0) + uShift);
  float bands = 0.5 + 0.5 * sin(q.y * 17.0 + swirl * 5.0 + uShift.x);
  float t = mix(smoothstep(0.38, 0.62, rough), bands * 0.8 + swirl * 0.25, uTraits.x);
  vec3 surface = mix(uLow, uHigh, t) * (0.8 + 0.4 * clouds(q * 11.0 + uShift));
  float cap = smoothstep(0.80, 0.88, abs(q.y) + (rough - 0.5) * 0.25);
  surface = mix(surface, uCap, cap * (1.0 - uTraits.x) * (1.0 - uTraits.y));
  float cover = smoothstep(0.52, 0.72, clouds(q * vec3(3.0, 5.0, 3.0) + uShift.zxy)) * uTraits.z;
  surface = mix(surface, vec3(0.92), cover);

  vec3 color = surface * day * uStar * 1.2 + surface * 0.006;
  float cracks = 1.0 - smoothstep(0.0, 0.05, abs(rough - 0.47));
  color += vec3(1.0, 0.28, 0.05) * cracks * uTraits.y * 0.8;
  float rim = pow(1.0 - max(dot(n, normalize(vToEye)), 0.0), 3.0);
  color += mix(uHigh, vec3(0.5, 0.7, 1.0), 0.5) * rim * uTraits.w * smoothstep(-0.15, 0.4, dot(n, uSunDir)) * 0.7;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

export const planetVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vNormalF;
varying vec3 vToEye;
varying vec3 vLocal;
void main() {
  vLocal = position;
  vNormalF = mat3(modelMatrix) * position;
  vToEye = -(modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;
