import { airPars } from './air.glsl';

/** Planets and moons. Everything is relative to the camera, along the camera frame's axes. */
export const bodyVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
/** Largest semi-axis divided by each semi-axis, for normals on a squashed sphere. */
uniform vec3 uFlatten;
varying vec3 vNormalF;
varying vec3 vFromCenter;
varying vec3 vToEye;
varying vec2 vUv;

void main() {
  vUv = uv;
  mat3 turn = mat3(modelMatrix);
  vFromCenter = turn * position;
  vNormalF = turn * (position * uFlatten * uFlatten);
  vToEye = -(vFromCenter + modelMatrix[3].xyz);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const bodyFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#ifdef AIR
${airPars}
/** Height of what the map shows, such as cloud tops. */
uniform float uBase;
#endif
uniform sampler2D uMap;
uniform vec3 uColor;
/** 0 until the map has loaded. */
uniform float uHasMap;
uniform vec3 uSunDir;
/** Colour and strength of sunlight: 1 for the real Sun. */
uniform vec3 uSunLight;
varying vec3 vNormalF;
varying vec3 vFromCenter;
varying vec3 vToEye;
varying vec2 vUv;

#ifdef EARTH
uniform sampler2D uNight;
uniform sampler2D uClouds;
uniform float uHasExtras;
#endif

#ifdef RINGED
uniform sampler2D uRing;
uniform vec3 uRingNormal;
/** Radii covered by the ring map, in metres. */
uniform vec2 uRingSpan;
#endif

void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalF);
  float facing = dot(n, uSunDir);
  float day = max(facing, 0.0);
  vec3 surface = mix(uColor, texture2D(uMap, vUv).rgb, uHasMap);
  #ifdef AIR
    vec3 light = sunThrough(uBase, facing) * day + skyLight(uBase, facing) * 0.85;
  #else
    vec3 light = vec3(day);
  #endif
  light *= uSunLight;

  #ifdef EARTH
    vec3 night = texture2D(uNight, vUv).rgb;
    float cloud = texture2D(uClouds, vUv).r * uHasExtras;
    // The map has no water mask. Open sea is where blue clearly leads.
    float water = smoothstep(0.02, 0.10, surface.b - max(surface.r, surface.g)) * uHasMap;
    vec3 halfway = normalize(uSunDir + normalize(vToEye));
    float glint = pow(max(dot(n, halfway), 0.0), 90.0) * water * (1.0 - cloud);
    vec3 color = mix(surface, vec3(0.92), cloud * 0.9) * light + glint * 0.35 * light;
    // City lights fade in through twilight. The map's faint blue base is removed.
    float dark = 1.0 - smoothstep(-0.12, 0.04, facing);
    vec3 lights = max(night - vec3(0.02, 0.022, 0.05), 0.0) * vec3(1.0, 0.86, 0.62);
    color += lights * 3.0 * dark * (1.0 - 0.8 * cloud) * uHasExtras;
  #else
    vec3 color = surface * light;
  #endif

  #ifdef RINGED
    float slope = dot(uSunDir, uRingNormal);
    float along = -dot(vFromCenter, uRingNormal) / (abs(slope) < 1e-4 ? 1e-4 : slope);
    float r = length(vFromCenter + uSunDir * along);
    float u = (r - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
    // Sampled for every pixel: blur levels are undefined inside a branch and show as speckles.
    float cover = texture2D(uRing, vec2(clamp(u, 0.0, 1.0), 0.5)).a;
    color *= 1.0 - 0.85 * cover * step(0.0, along) * step(0.0, u) * step(u, 1.0);
  #endif

  color = color * 1.25 + surface * 0.006;
  #ifdef AIR
    vec3 through;
    vec3 added = airlightBall(-vToEye, uBase, through);
    color = soften((color * through + added) * uAirGain);
  #endif
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

export const ringVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vFromCenter;
varying vec3 vToEye;
void main() {
  vFromCenter = mat3(modelMatrix) * position;
  vToEye = -(vFromCenter + modelMatrix[3].xyz);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const ringFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uRing;
uniform float uHasMap;
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uRingNormal;
uniform vec2 uRingSpan;
/** Equatorial radius, and equatorial over polar. */
uniform vec2 uPlanet;
varying vec3 vFromCenter;
varying vec3 vToEye;

void main() {
  #include <logdepthbuf_fragment>
  float u = (length(vFromCenter) - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
  if (u < 0.0 || u > 1.0) discard;
  vec4 ring = texture2D(uRing, vec2(u, 0.5));

  // Stretch space along the pole so the planet becomes a sphere, then test the ray to the Sun.
  vec3 p = vFromCenter / uPlanet.x;
  vec3 s = uSunDir;
  p += uRingNormal * dot(p, uRingNormal) * (uPlanet.y - 1.0);
  s += uRingNormal * dot(s, uRingNormal) * (uPlanet.y - 1.0);
  s = normalize(s);
  float toward = dot(p, s);
  float miss = length(p - s * toward);
  float shadow = toward < 0.0 ? smoothstep(0.985, 1.005, miss) : 1.0;

  // From the unlit side you only see light that filters through.
  float sameSide = step(0.0, dot(uSunDir, uRingNormal) * dot(vToEye, uRingNormal));
  float light = mix(0.35 * (1.0 - 0.7 * ring.a), 1.0, sameSide);
  gl_FragColor = vec4(ring.rgb * uSunLight * light * (0.03 + 0.97 * shadow), ring.a * uHasMap);
  #include <colorspace_fragment>
}
`;

export const sunFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uHasMap;
/** Added light, so the Sun's map reads as glowing. */
uniform vec3 uLift;
/** How much each colour darkens towards the edge. */
uniform vec3 uLimb;
varying vec3 vNormalF;
varying vec3 vToEye;
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  float mu = max(dot(normalize(vNormalF), normalize(vToEye)), 0.0);
  vec3 surface = mix(uColor, texture2D(uMap, vUv).rgb, uHasMap);
  vec3 limb = 1.0 - uLimb * (1.0 - mu);
  gl_FragColor = vec4((surface * 0.9 + uLift) * limb * 1.15, 1.0);
  #include <colorspace_fragment>
}
`;

export const glowVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uSize;
varying vec2 vAt;
void main() {
  vAt = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
  // From far out, w is about 1e13 and its products overflow 32-bit interpolation. The glow is flat,
  // so it can be divided here instead. Behind the camera it is moved out of view.
  gl_Position = gl_Position.w > 0.0 ? gl_Position / gl_Position.w : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const glowFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
/** The disc's share of the glow's half-width. */
uniform float uDisc;
uniform vec3 uTint;
varying vec2 vAt;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vAt);
  float beyond = max(r - uDisc, 0.0) / (1.0 - uDisc);
  float glow = pow(max(1.0 - beyond, 0.0), 5.0) * 0.7;
  gl_FragColor = vec4(uTint * glow, 1.0);
}
`;

export const orbitVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float trail;
varying float vTrail;
void main() {
  vTrail = trail;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const orbitFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uAlpha;
/** 1 if the body goes round too fast to show. The whole orbit is then equally bright. */
uniform float uHeld;
varying float vTrail;
void main() {
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(uColor, uAlpha * mix(vTrail, 0.85, uHeld));
}
`;

export const dotVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 tone;
uniform float uSize;
varying vec4 vTone;
void main() {
  vTone = tone;
  gl_PointSize = uSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const dotFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec4 vTone;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float alpha = vTone.a * (1.0 - smoothstep(0.6, 1.0, r));
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(vTone.rgb, alpha);
  #include <colorspace_fragment>
}
`;
