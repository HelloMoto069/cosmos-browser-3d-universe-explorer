/**
 * Air around a world: single scattering along the line of sight, with sunlight already dimmed by a
 * table worked out once per world. Space is stretched along the pole first, so a squashed world
 * becomes a ball. All vectors run along the camera frame's axes; lengths are metres.
 */
export const airPars = /* glsl */ `
/** Height of the camera, radius of the world, top of the air. */
uniform vec3 uAirSize;
uniform vec3 uAirUp;
uniform vec3 uAirPole;
uniform float uAirStretch;
uniform vec3 uAirSun;
uniform vec3 uAirRay;
uniform vec3 uAirHaze;
/** Scattered and absorbed together. */
uniform vec3 uAirHazeAll;
/** Heights over which gas and haze thin to a third. */
uniform vec2 uAirScale;
uniform float uAirForward;
uniform float uAirOzone;
uniform vec3 uAirLight;
/** Colour of light from the whole sky. */
uniform vec3 uAirTint;
/** Brightening for low light, as eyes adapt. */
uniform float uAirGain;
uniform sampler2D uAirTable;

vec3 airStretch(vec3 v) {
  return v + uAirPole * (dot(v, uAirPole) * uAirStretch);
}

/** Sunlight left at a height, for a cosine of the Sun's angle from straight up. */
vec3 sunThrough(float h, float mu) {
  float u = 0.5 + 0.5 * sign(mu) * sqrt(abs(clamp(mu, -1.0, 1.0)));
  return texture2D(uAirTable, vec2(u, sqrt(clamp(h / uAirSize.z, 0.0, 1.0)))).rgb;
}

/** Light from the sky as a whole, falling on flat ground. */
vec3 skyLight(float h, float mu) {
  return uAirTint * smoothstep(-0.18, 0.35, mu) * exp(-max(h, 0.0) / uAirScale.x);
}

/** Light the air adds between the camera and a point \`rel\` away, or the end of the air. */
vec3 airlight(vec3 rel, bool endless, out vec3 through) {
  through = vec3(1.0);
  vec3 v = airStretch(rel);
  float len = length(v);
  vec3 d = v / len;
  float R = uAirSize.y;
  float r0 = R + uAirSize.x;
  float along = r0 * dot(uAirUp, d);
  float p = r0 * length(cross(uAirUp, d));
  float rim = R + uAirSize.z;
  if (p >= rim) return vec3(0.0);
  float reach = sqrt((rim - p) * (rim + p));
  float from = max(0.0, -along - reach);
  float to = reach - along;
  if (!endless) to = min(to, len);
  if (to <= from) return vec3(0.0);

  bool inside = uAirSize.x < uAirSize.z;
  float facing = dot(d, uAirSun);
  float camSun = r0 * dot(uAirUp, uAirSun);
  float g = uAirForward;
  float phaseRay = 0.0597 * (1.0 + facing * facing);
  float phaseHaze = 0.1194 * (1.0 - g * g) * (1.0 + facing * facing) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * facing, 1e-3), 1.5));
  vec3 sum = vec3(0.0);
  float before = 0.0;
  for (int i = 0; i < AIR_STEPS; i++) {
    float x = float(i + 1) / float(AIR_STEPS);
    // Looking up, the air is thickest close by.
    if (endless && inside) x *= x;
    float at = from + (to - from) * (before + x) * 0.5;
    float dt = (to - from) * (x - before);
    before = x;
    float q = uAirSize.x * (2.0 * R + uAirSize.x) + at * (2.0 * along + at);
    float s = along + at;
    float h = inside ? q / (sqrt(max(q + R * R, 1.0)) + R) : sqrt(p * p + s * s) - R;
    float mu = (camSun + at * facing) / (R + h);
    vec3 ray = uAirRay * exp(-max(h, -9000.0) / uAirScale.x);
    float hazy = exp(-max(h, -9000.0) / uAirScale.y);
    vec3 loss = ray + uAirHazeAll * hazy + uAirOzone * vec3(0.65e-6, 1.881e-6, 0.085e-6) * max(0.0, 1.0 - abs(h - 25000.0) / 15000.0);
    vec3 light = (ray * phaseRay + uAirHaze * hazy * phaseHaze) * sunThrough(h, mu) * 1.3;
    // Light scattered more than once, roughly.
    light += (ray + uAirHaze * hazy) * 0.095 * smoothstep(-0.2, 0.35, mu);
    vec3 left = exp(-loss * dt);
    sum += through * light * (1.0 - left) / max(loss, vec3(1e-12));
    through *= left;
  }
  return sum * uAirLight;
}

/** The same, up to a perfect ball \`base\` above the ground. A drawn ball has flat faces, which would show. */
vec3 airlightBall(vec3 rel, float base, out vec3 through) {
  vec3 v = airStretch(rel);
  vec3 d = normalize(v);
  float r0 = uAirSize.y + uAirSize.x;
  float R = uAirSize.y + base;
  float p = min(r0 * length(cross(uAirUp, d)), R);
  float hit = -r0 * dot(uAirUp, d) - sqrt((R - p) * (R + p));
  return airlight(rel * (hit / length(v)), false, through);
}

/** Keeps bright skies from turning flat white. */
vec3 soften(vec3 c) {
  vec3 over = max(c - 0.55, 0.0);
  return min(c, 0.55) + 0.45 * (1.0 - exp(-over / 0.45));
}
`;

export const skyVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vRel;
void main() {
  vRel = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const skyFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${airPars}
/** Cosine of the star's half-width in the sky. */
uniform float uDisc;
uniform float uDiscShown;
uniform vec3 uSunDir;
varying vec3 vRel;
void main() {
  #include <logdepthbuf_fragment>
  vec3 through;
  vec3 color = airlight(vRel, true, through) * uAirGain;
  float toSun = dot(normalize(vRel), uSunDir);
  // Only inside the air: from space the star itself is drawn.
  if (uAirSize.x < uAirSize.z) color += through * uAirLight * 6.0 * uDiscShown * smoothstep(uDisc - (1.0 - uDisc) * 0.15, uDisc, toSun);
  color = soften(color);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  // Blended over what is behind, which shines through where the air is clear.
  gl_FragColor.a = 1.0 - dot(through, vec3(0.3333));
}
`;

export const veilVertex = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
export const veilFragment = /* glsl */ `
uniform float uVeil;
void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uVeil); }
`;
