import { airPars } from './air.glsl';
import { paintPars } from './paint.glsl';

export const terrainVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 morph;
attribute vec4 coarse;
attribute float height;
attribute vec4 climate;
/** Which edges a vertex lies on: low a, high a, low b, high b. */
attribute vec4 rim;
uniform vec3 uCenter;
uniform float uMorphUnit;
/** Distances over which a patch takes the shape of the next coarser level. */
uniform vec2 uMorphRange;
uniform float uFloor;
uniform vec4 uEdges;
/** 0 a smooth ball, 1 the full terrain. */
uniform float uRise;
varying vec3 vRel;
varying vec3 vNormalB;
varying vec3 vLocal;
varying float vHeight;
varying vec3 vClimate;

void main() {
  vec3 far = (modelMatrix * vec4(position, 1.0)).xyz;
  float m = max(uFloor, smoothstep(uMorphRange.x, uMorphRange.y, length(far)));
  // Both sides of a shared edge must choose the same shape.
  for (int i = 0; i < 4; i++) {
    if (rim[i] > 0.5) m = uEdges[i] < 0.0 ? 0.0 : max(m, uEdges[i]);
  }
  vec3 p = position + morph.xyz * uMorphUnit * m;
  vec3 out3 = normalize(uCenter + p);
  #ifdef SEA
    float top = max(height, 0.0);
  #else
    float top = height;
  #endif
  p -= out3 * top * (1.0 - uRise);
  vNormalB = mix(out3, mix(normal, coarse.xyz, m), uRise);
  vHeight = height;
  vClimate = climate.xyz;
  vLocal = p;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vRel = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}
`;

export const terrainFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#ifdef AIR
${airPars}
#endif
${paintPars}
uniform sampler2D uNoise;
uniform sampler2D uMap;
uniform sampler2D uNight;
uniform sampler2D uClouds;
uniform float uHasMap;
uniform float uHasExtras;
uniform vec3 uColor;
uniform vec3 uSunDir;
uniform vec3 uStar;
uniform vec3 uCenter;
uniform vec3 uRadii;
/** Centre of the patch within a repeating block, so fine patterns stay sharp. */
uniform vec3 uBlock;
uniform float uBlockSize;
uniform mat3 uTurn;
uniform float uSeconds;
uniform float uRise;
/** Pixels per radian. */
uniform float uFocal;
uniform float uRough;
uniform float uCloudShade;
varying vec3 vRel;
varying vec3 vNormalB;
varying vec3 vLocal;
varying float vHeight;
varying vec3 vClimate;

/** Equirectangular place of a unit direction. */
vec2 globeUv(vec3 q) {
  return vec2(atan(-q.z, q.x) / 6.28318531 + 0.5, asin(clamp(q.y, -1.0, 1.0)) / PI + 0.5);
}
/** A map read, without a seam where longitude wraps. */
vec4 readGlobe(sampler2D map, vec2 uv) {
  float other = fract(uv.x + 0.5) - 0.5;
  float u = fwidth(uv.x) <= fwidth(other) + 1e-6 ? uv.x : other;
  return texture2D(map, vec2(u, uv.y));
}

/** How the pattern moves from pixel to pixel. Kept apart, as sizes jump between pixels. */
vec3 stepX;
vec3 stepY;
/** Bumps on all sides of a shape. xyz slope along the world's axes, w height 0..1. */
vec4 bumps(vec3 p, vec3 w, float size) {
  p /= size;
  vec3 dx = stepX / size;
  vec3 dy = stepY / size;
  #ifdef LOW
    vec3 a = step(w.yzx, w) * step(w.zxy, w);
    vec2 at = a.x > 0.5 ? p.yz : a.y > 0.5 ? p.zx : p.xy;
    vec2 ax = a.x > 0.5 ? dx.yz : a.y > 0.5 ? dx.zx : dx.xy;
    vec2 ay = a.x > 0.5 ? dy.yz : a.y > 0.5 ? dy.zx : dy.xy;
    vec4 t = textureGrad(uNoise, at, ax, ay);
    vec2 g = t.xy * 2.0 - 1.0;
    return vec4(a.x > 0.5 ? vec3(0.0, g) : a.y > 0.5 ? vec3(g.y, 0.0, g.x) : vec3(g, 0.0), t.z);
  #else
    vec4 a = textureGrad(uNoise, p.yz, dx.yz, dy.yz);
    vec4 b = textureGrad(uNoise, p.zx, dx.zx, dy.zx);
    vec4 c = textureGrad(uNoise, p.xy, dx.xy, dy.xy);
    vec2 ga = a.xy * 2.0 - 1.0;
    vec2 gb = b.xy * 2.0 - 1.0;
    vec2 gc = c.xy * 2.0 - 1.0;
    return vec4(vec3(0.0, ga) * w.x + vec3(gb.y, 0.0, gb.x) * w.y + vec3(gc, 0.0) * w.z, a.z * w.x + b.z * w.y + c.z * w.z);
  #endif
}

void main() {
  #include <logdepthbuf_fragment>
  float dist = length(vRel);
  vec3 eye = vRel / dist;
  vec3 up = normalize((uCenter + vLocal) / uRadii);
  vec3 nB = normalize(vNormalB);
  vec3 sunB = uSunDir * uTurn;
  vec3 weight = pow(abs(nB), vec3(4.0));
  weight /= weight.x + weight.y + weight.z;

  // Bumps sized to the screen: whatever the distance, there is something fine to see.
  vec3 at = uBlock + vLocal;
  stepX = dFdx(vLocal);
  stepY = dFdy(vLocal);
  float ideal = log2(clamp(dist * 420.0 / uFocal, 0.6, uBlockSize * 0.03));
  float step0 = floor(ideal);
  float blend = ideal - step0;
  vec4 fine = mix(bumps(at, weight, exp2(step0)), bumps(at, weight, exp2(step0 + 1.0)), blend);
  float broad = mix(bumps(at, weight, exp2(step0 + 3.0)).w, bumps(at, weight, exp2(step0 + 4.0)).w, blend);
  float n = fine.w * 0.5 + broad * 0.5;
  n = clamp(0.5 + (n - 0.5) * 3.2, 0.0, 1.0);

  float steep = 1.0 - max(dot(nB, up), 0.0);
  steep = sqrt(clamp(steep * 2.0, 0.0, 1.0));
  float t = 100.0 + vClimate.x * 400.0;
  vec2 uv = globeUv(up);
  vec3 mapped = mix(uColor, readGlobe(uMap, uv).rgb, uHasMap);

  float water = 0.0;
  vec3 ground;
  #ifdef MAPPED
    ground = mapped;
    #ifdef EARTH
      float blue = smoothstep(0.015, 0.08, mapped.b - max(mapped.r, mapped.g * 0.97)) * uHasMap;
      float bright = smoothstep(0.25, 0.5, dot(mapped, vec3(0.333)));
      // Below sea level, except dry basins and ice, which the map shows in another colour.
      water = (1.0 - smoothstep(-1.0, 1.0, vHeight)) * max(blue, smoothstep(-40.0, -300.0, vHeight)) * (1.0 - bright);
      vec3 likely = paint(vHeight + 40.0, t, vClimate.y, steep, n);
      ground = mix(mapped, likely, blue * step(0.0, vHeight));
    #endif
    // The map blurs up close. Generated variation takes over.
    float close = 1.0 - smoothstep(3.0e4, 4.0e5, dist);
    ground *= 1.0 + (n - 0.5) * (0.25 + 0.45 * close);
    ground = mix(ground, ground * vec3(0.72, 0.69, 0.67), smoothstep(0.3, 0.6, steep) * close);
  #else
    ground = paint(vHeight, t, vClimate.y, steep, n);
    #ifdef SEA
      water = 1.0 - smoothstep(-0.4, 0.4, vHeight);
    #endif
  #endif

  // Bumpy ground, or waves.
  vec3 slope = fine.xyz - dot(fine.xyz, nB) * nB;
  vec3 bent = normalize(nB - slope * uRough * (0.9 + 0.9 * steep));
  vec3 glow = vec3(0.0);
  vec3 shine = vec3(0.0);
  vec3 normalF = uTurn * bent;
  vec3 upF = uTurn * up;
  #ifdef SEA
    if (water > 0.0) {
      float depth = max(-vHeight, 0.0);
      if (uStyle == LAVA) {
        float flow = bumps(at + vec3(uSeconds * 0.25), weight, exp2(step0 + 1.0)).w;
        ground = mix(ground, vec3(0.03), water);
        glow = molten(mix(flow, broad, 0.35)) * water;
        normalF = mix(normalF, upF, water);
      } else {
        vec3 deep = vec3(0.006, 0.028, 0.062);
        #ifdef EARTH
          deep = mix(deep, mapped, smoothstep(2.0e4, 6.0e5, dist) * 0.85 + 0.1);
        #endif
        vec3 sea = mix(vec3(0.05, 0.19, 0.19), deep, 1.0 - exp(-depth / 28.0));
        float ice = 1.0 - smoothstep(263.0, 267.0, t + (n - 0.5) * 7.0);
        #ifdef EARTH
          ice = 0.0;
        #endif
        sea = mix(sea, vec3(0.72, 0.79, 0.84), ice);
        ground = mix(ground, sea, water);
        // Two sets of waves in different directions, smoothed away with distance.
        vec3 drift = cross(up, vec3(0.36, 0.48, 0.8));
        vec4 w1 = bumps(at + drift * uSeconds * 2.2, weight, min(32.0, exp2(step0)));
        vec4 w2 = bumps(at - drift.zxy * uSeconds * 1.4, weight, min(16.0, exp2(step0)));
        float calm = 0.055 * (1.0 - ice) * (1.0 - smoothstep(4.0e3, 6.0e4, dist));
        vec3 waves = normalize(up + (w1.xyz + w2.xyz) * calm);
        vec3 waveF = uTurn * waves;
        normalF = normalize(mix(normalF, waveF, water));
        vec3 halfway = normalize(uSunDir - eye);
        // Waves too small to draw still spread the glint.
        float tight = mix(500.0, 90.0, smoothstep(300.0, 4.0e4, dist));
        float facing = max(dot(waveF, -eye), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
        shine = vec3(pow(max(dot(waveF, halfway), 0.0), tight) * tight * 0.006 * (0.2 + fresnel * 3.0)) * water * (1.0 - ice);
        #ifdef AIR
          vec3 seen = mix(uAirTint * 0.9, uAirTint * 0.9 + 0.12, 1.0 - facing) * smoothstep(-0.12, 0.3, dot(upF, uSunDir));
          glow += seen * min(fresnel, 0.75) * water * (1.0 - ice);
        #endif
      }
    }
  #endif

  float facingSun = dot(normalF, uSunDir);
  // Hills hide a low Sun, so the ground as a whole must face it too.
  float horizon = smoothstep(-0.02, 0.05, dot(upF, uSunDir));
  float day = max(facingSun, 0.0) * horizon;
  float shade = 1.0;
  #ifdef CLOUDS
    vec3 above = normalize(up + sunB * uCloudShade / max(dot(up, sunB), 0.2));
    #ifdef EARTH
      float cover = readGlobe(uClouds, globeUv(above)).r * uHasExtras;
    #else
      float cover = madeClouds(above);
    #endif
    shade = 1.0 - 0.62 * cover;
  #endif

  vec3 color;
  #ifdef AIR
    float mu = dot(upF, uSunDir);
    vec3 direct = sunThrough(max(vHeight, 0.0), mu) * day * shade;
    vec3 around = skyLight(vHeight, mu) * (0.55 + 0.45 * dot(normalF, upF)) * (0.7 + 0.3 * shade);
    #ifdef DECK
      // Under unbroken cloud the light comes from everywhere.
      direct *= 0.0;
      around = vec3(0.34, 0.22, 0.09) * smoothstep(-0.1, 0.5, mu) * (0.65 + 0.35 * dot(normalF, upF));
    #endif
    color = (ground * (direct + around) * 1.25 + shine * direct) * uStar + glow * mix(vec3(1.0), uStar, 0.5) + ground * 0.006;
  #else
    color = ground * day * 1.25 * uStar + ground * 0.006 + shine * day * uStar + glow;
  #endif
  #ifdef EARTH
    vec3 night = readGlobe(uNight, uv).rgb;
    float dark = 1.0 - smoothstep(-0.12, 0.04, dot(upF, uSunDir));
    color += max(night - vec3(0.02, 0.022, 0.05), 0.0) * vec3(1.0, 0.86, 0.62) * 3.0 * dark * shade * uHasExtras;
  #endif
  #ifdef AIR
    vec3 through;
    vec3 added = airlight(vRel, false, through);
    color = soften((color * through + added) * uAirGain);
  #endif
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

export const cloudFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${airPars}
${paintPars}
uniform sampler2D uNoise;
uniform sampler2D uClouds;
uniform float uHasExtras;
uniform vec3 uSunDir;
uniform mat3 uTurn;
uniform float uCloudHeight;
uniform vec3 uForwardF;
uniform float uRise;
varying vec3 vRel;

vec2 globeUv(vec3 q) {
  return vec2(atan(-q.z, q.x) / 6.28318531 + 0.5, asin(clamp(q.y, -1.0, 1.0)) / PI + 0.5);
}
vec4 readGlobe(sampler2D map, vec2 uv) {
  float other = fract(uv.x + 0.5) - 0.5;
  float u = fwidth(uv.x) <= fwidth(other) + 1e-6 ? uv.x : other;
  return texture2D(map, vec2(u, uv.y));
}
float puffs(vec3 p, vec3 w) {
  return dot(w, vec3(texture2D(uNoise, p.yz).b, texture2D(uNoise, p.zx).b, texture2D(uNoise, p.xy).b));
}

void main() {
  vec3 v = airStretch(vRel);
  float stretch = length(v) / length(vRel);
  vec3 d = normalize(v);
  float R = uAirSize.y;
  float r0 = R + uAirSize.x;
  float along = r0 * dot(uAirUp, d);
  float c = (uAirSize.x - uCloudHeight) * (uAirSize.x + uCloudHeight + 2.0 * R);
  float square = along * along - c;
  if (square < 0.0 || (c > 0.0 && along > 0.0)) discard;
  float t = c > 0.0 ? -along - sqrt(square) : -along + sqrt(square);
  if (t <= 0.0) discard;
  vec3 up = normalize(uAirUp * r0 + d * t);
  vec3 q = normalize(up * uTurn);

  vec3 w = pow(abs(q), vec3(4.0));
  w /= w.x + w.y + w.z;
  float mu = dot(up, uAirSun);
  float below = c < 0.0 ? 1.0 : 0.0;
  float near = t / stretch;
  float blur = smoothstep(3.0e4, 5.0e5, near);
  float grain = puffs(q * R / 60000.0, w) * 0.5 + mix(puffs(q * R / 11000.0, w), 0.5, blur) * 0.32 + mix(puffs(q * R / 2300.0, w), 0.5, smoothstep(1.0e4, 9.0e4, near)) * 0.18;
  #ifdef DECK
    vec3 tint = mix(vec3(0.85, 0.72, 0.5), readGlobe(uClouds, globeUv(q)).rgb, uHasExtras);
    float cover = 1.0;
  #else
    vec3 tint = vec3(0.93);
    #ifdef EARTH
      float base = readGlobe(uClouds, globeUv(q)).r * uHasExtras;
    #else
      float base = madeClouds(q);
    #endif
    // Ragged up close, as on the map from afar.
    float ragged = clamp(base + (grain - 0.5) * 1.5 * smoothstep(0.02, 0.35, base), 0.0, 1.0);
    float cover = mix(smoothstep(0.12, 0.75, ragged), base, 0.35 + 0.65 * blur);
  #endif

  // Fades as the camera passes through.
  float alpha = cover * 0.95 * smoothstep(150.0, 2500.0, near) * uRise;
  #ifdef DECK
    alpha = smoothstep(200.0, 4000.0, near) * uRise;
  #endif
  if (alpha < 0.004) discard;

  vec3 light = sunThrough(uCloudHeight, mu);
  vec3 color;
  if (below > 0.5) {
    float forward = pow(max(dot(d, uAirSun), 0.0), 8.0);
    color = tint * (light * (0.62 - 0.32 * cover + forward * 0.9 * (1.0 - cover)) * smoothstep(-0.05, 0.25, mu) + skyLight(0.0, mu) * 0.8);
    #ifdef DECK
      color = vec3(0.55, 0.34, 0.13) * smoothstep(-0.1, 0.6, mu) * (0.85 + 0.3 * grain);
    #endif
  } else {
    float lumps = 0.86 + 0.28 * mix(grain, 0.5, blur);
    color = tint * (light * max(mu, 0.0) * 1.25 * lumps + skyLight(uCloudHeight, mu) * 0.7) + tint * 0.004;
  }
  vec3 through;
  vec3 added = airlight(normalize(vRel) * near, false, through);
  color = soften((color * (uAirLight / 3.93) * through + added) * uAirGain);
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
  #if defined(USE_LOGARITHMIC_DEPTH_BUFFER)
    gl_FragDepth = log2(1.0 + max(near * dot(normalize(vRel), uForwardF), 0.0)) * logDepthBufFC * 0.5;
  #endif
}
`;
