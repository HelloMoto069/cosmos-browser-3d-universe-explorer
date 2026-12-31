import { airPars } from './air.glsl';
import { paintPars } from './paint.glsl';

/** Made-up planets from afar. Solid ones show the same ground as up close, from a small picture. */
export const planetFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#ifdef AIR
${airPars}
#endif
${paintPars}
uniform vec3 uSunDir;
/** Shift into the noise, so no two planets look the same. */
uniform vec3 uShift;
uniform float uBands;
uniform float uHaze;
/** Colour of the starlight. */
uniform vec3 uStar;
/** Height, temperature, wetness and steepness. */
uniform sampler2D uGlobe;
uniform float uHasGlobe;
varying vec3 vNormalF;
varying vec3 vToEye;
varying vec3 vLocal;
varying vec2 vUv;

float clouds(vec3 p) {
  float sum = 0.0;
  float weight = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += weight * soft3(p);
    p = p * 2.03 + 17.0;
    weight *= 0.5;
  }
  return sum;
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalF);
  vec3 q = normalize(vLocal);
  float facing = dot(n, uSunDir);
  float day = max(facing, 0.0);
  vec3 glow = vec3(0.0);
  vec3 surface;
  if (uBands > 0.5) {
    float rough = clouds(q * 2.6 + uShift);
    float swirl = clouds(vec3(q.x * 2.0, q.y * 9.0, q.z * 2.0) + uShift);
    float bands = 0.5 + 0.5 * sin(q.y * 17.0 + swirl * 5.0 + uShift.x);
    surface = mix(uLow, uHigh, bands * 0.8 + swirl * 0.25) * (0.8 + 0.4 * clouds(q * 11.0 + uShift));
    surface *= 0.92 + 0.16 * rough;
  } else {
    // Plain until the picture is ready.
    surface = mix(uLow, uHigh, 0.5);
    vec4 g = texture2D(uGlobe, vUv);
    float h = (g.r * 255.0 - 128.0) / 127.0 * uSpan;
    float grain = clouds(q * 24.0 + uShift);
    vec3 land = paint(h, 100.0 + g.g * 400.0, g.b, g.a, 0.5 + (grain - 0.48) * 0.8);
    #ifdef SEA
      float water = 1.0 - smoothstep(-0.006, 0.006, h / uSpan);
      if (uStyle == LAVA) {
        land = mix(land, vec3(0.03), water);
        glow = molten(grain) * water * uHasGlobe;
      } else {
        vec3 sea = mix(vec3(0.05, 0.19, 0.19), vec3(0.006, 0.028, 0.062), 1.0 - exp(h / uSpan * 14.0));
        sea = mix(sea, vec3(0.72, 0.79, 0.84), 1.0 - smoothstep(263.0, 267.0, 100.0 + g.g * 400.0 + (grain - 0.5) * 7.0));
        land = mix(land, sea, water);
      }
    #endif
    surface = mix(surface, land, uHasGlobe);
  }
  #ifdef CLOUDS
    surface = mix(surface, vec3(0.93), madeClouds(q) * 0.95);
  #endif

  #ifdef AIR
    vec3 light = sunThrough(0.0, facing) * day + skyLight(0.0, facing) * 0.85;
    vec3 color = surface * light * uStar * 1.25 + surface * 0.006 + glow;
    vec3 through;
    vec3 added = airlightBall(-vToEye, 0.0, through);
    color = soften((color * through + added) * uAirGain);
  #else
    vec3 color = surface * day * uStar * 1.25 + surface * 0.006 + glow;
    float rim = pow(1.0 - max(dot(n, normalize(vToEye)), 0.0), 3.0);
    color += mix(uHigh, vec3(0.5, 0.7, 1.0), 0.5) * rim * uHaze * smoothstep(-0.15, 0.4, facing) * 0.7;
  #endif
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
varying vec2 vUv;
void main() {
  vUv = uv;
  vLocal = position;
  vNormalF = mat3(modelMatrix) * position;
  vToEye = -(modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;
