/** Covers the whole target with one triangle. */
export const screenVertex = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Light along a line of sight through a galaxy, from the same model that places its stars. Lengths
 * in kiloparsecs, along the galaxy's own axes. Stored as a square root, for finer dark tones.
 */
export const marchFragment = /* glsl */ `
precision highp sampler3D;
/** Scene axes to galaxy axes. */
uniform mat3 uToGalaxy;
uniform vec3 uEye;
uniform float uRadius;
uniform float uSize;
uniform float uReference;
/** Scale length, scale height and amount. */
uniform vec3 uThin;
uniform vec3 uThick;
uniform vec2 uYoung;
/** Amount, core, cut and flattening. */
uniform vec4 uBulge;
/** Stretch, and the bar's direction. */
uniform vec3 uBar;
uniform float uGas;
uniform sampler2D uMap;
uniform sampler3D uClouds;
uniform vec3 uOldLight;
uniform vec3 uMiddleLight;
uniform vec3 uYoungLight;
uniform float uExposure;
#ifdef CUBE
uniform int uFace;
#else
uniform mat3 uTurn;
/** Half the view's width and height at distance 1. */
uniform vec2 uSpan;
#endif
varying vec2 vNdc;

float sech2(float x) {
  float c = exp(min(abs(x), 20.0));
  float s = 2.0 / (c + 1.0 / c);
  return s * s;
}

void main() {
  #ifdef CUBE
    vec2 q = vNdc;
    vec3 ray = uFace == 0 ? vec3(1.0, -q.y, -q.x)
      : uFace == 1 ? vec3(-1.0, -q.y, q.x)
      : uFace == 2 ? vec3(q.x, 1.0, q.y)
      : uFace == 3 ? vec3(q.x, -1.0, -q.y)
      : uFace == 4 ? vec3(q.x, -q.y, 1.0)
      : vec3(-q.x, -q.y, -1.0);
  #else
    vec3 ray = uTurn * vec3(vNdc * uSpan, -1.0);
  #endif
  ray = normalize(uToGalaxy * ray);

  // The part of the line inside a ball round the galaxy.
  float b = dot(uEye, ray);
  float disc = b * b - dot(uEye, uEye) + uRadius * uRadius;
  if (disc <= 0.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  float from = max(0.0, -b - sqrt(disc));
  float to = -b + sqrt(disc);
  if (to <= 0.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  // The disc is thin: from outside it, most of the line is empty.
  float lid = 3.2 * uSize;
  if (uBulge.w < 0.545 || uThin.z > 0.0) {
    float down = abs(ray.z) < 1e-5 ? 1e-5 : ray.z;
    float t0 = (-lid - uEye.z) / down;
    float t1 = (lid - uEye.z) / down;
    from = max(from, min(t0, t1));
    to = min(to, max(t0, t1));
  }
  if (to <= from) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Fine steps close by, longer ones far away. The start is shifted per pixel, which hides bands.
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float near = max(from, 0.03 * uSize);
  float growth = min(log((to + near) / (from + near)), 6.0);
  vec3 light = vec3(0.0);
  vec3 clear = vec3(1.0);
  float before = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float s = (float(i) + jitter) / float(STEPS);
    float grown = growth < 0.05 ? s : (exp(growth * s) - 1.0) / (exp(growth) - 1.0);
    float t = from + (to - from) * grown;
    float step_ = (to - from) * (growth < 0.05 ? 1.0 : growth * exp(growth * s) / (exp(growth) - 1.0)) / float(STEPS);
    vec3 p = uEye + ray * t;
    float r = length(p.xy);
    float z = abs(p.z);
    float edge = 1.0 - smoothstep(0.75, 1.0, length(p) / uRadius);
    vec4 map = texture(uMap, p.xy / (2.0 * uRadius) + 0.5) * 4.0;

    float thin = uThin.z * exp((uReference - r) / uThin.x - z / uThin.y);
    float thick = uThick.z * exp((uReference - r) / uThick.x - z / uThick.y);
    vec3 m = vec3(p.x * uBar.y + p.y * uBar.z, p.y * uBar.y - p.x * uBar.z, p.z / uBulge.w);
    m.x /= uBar.x;
    float m2 = dot(m, m);
    float bulge = uBulge.x / uBar.x * pow(1.0 + sqrt(m2) / uBulge.y, -1.8) * exp(-m2 / (uBulge.z * uBulge.z));
    float r4 = r * r * r * r;
    float hole = 2.2 * uSize;
    float open = r4 / (r4 + hole * hole * hole * hole);
    float young = uYoung.y * open * exp((uReference - r) / uThin.x - z / uYoung.x) * map.r;

    // Gas from McMillan (2017): neutral hydrogen, then molecular. 1 is the amount at the Sun.
    float a = max(r / uSize, 0.05);
    float h = z / uSize;
    float gas = uGas * (3.7 * exp(-4.0 / a - a / 7.0) * sech2(h / 0.17)
      + 287.0 * exp(-12.0 / a - a / 1.5) * sech2(h / 0.09));
    float puffs = texture(uClouds, p / (1.7 * uSize)).r * 0.5 + texture(uClouds, p / (0.53 * uSize)).r * 0.4
      + texture(uClouds, p / (0.16 * uSize)).r * 0.3;
    float dust = gas * map.g * puffs * puffs * 2.6;

    // Arms are drawn stronger than counted near the Sun, where we sit between two large ones.
    vec3 glow = uOldLight * (thin * (0.55 + 0.4 * map.r) + thick + bulge) + uMiddleLight * thin * (0.3 + 0.9 * map.r)
      + uYoungLight * vec3(0.8, 0.95, 1.25) * young * 5.0 + vec3(0.16, 0.030, 0.055) * map.b * open * exp((uReference - r) / uThin.x - z / uYoung.x);
    // About 2 magnitudes per kiloparsec at the Sun, from its gas density and the usual ratio of
    // gas to dust (Bohlin et al. 1978, ApJ 224, 132). Blue light is lost faster than red.
    vec3 lost = vec3(1.45, 1.9, 2.5) * dust * step_ / uSize;
    vec3 through = exp(-lost);
    light += clear * glow * edge * step_ * (0.5 + 0.5 * through);
    clear *= through;
  }
  vec3 shown = 1.0 - exp(-light * uExposure / uSize);
  // More contrast, as in a photograph of the night sky.
  shown *= smoothstep(-0.05, 0.45, max(shown.r, max(shown.g, shown.b)));
  // A touch of noise below one brightness step stops smooth areas from banding.
  gl_FragColor = vec4(sqrt(shown) + (jitter - 0.5) / 255.0, 1.0);
}
`;

/** Puts the glow on screen: from the stored cube when the view is still, else from the live image. */
export const glowScreenFragment = /* glsl */ `
uniform samplerCube uCube;
uniform sampler2D uLive;
uniform mat3 uTurn;
uniform vec2 uSpan;
uniform float uStill;
uniform float uStrength;
varying vec2 vNdc;
void main() {
  vec3 ray = uTurn * vec3(vNdc * uSpan, -1.0);
  vec3 c = mix(texture2D(uLive, vNdc * 0.5 + 0.5).rgb, textureCube(uCube, ray).rgb, uStill);
  gl_FragColor = vec4(c * c * uStrength, 1.0);
  #include <colorspace_fragment>
}
`;

/** Far galaxies as flat pictures, each turned the way the galaxy lies. Positions in megaparsecs. */
export const spriteVertex = /* glsl */ `
attribute vec3 center;
attribute vec3 pole;
/** Radius in megaparsecs, kind, random number and strength. */
attribute vec4 shape;
uniform float uFocal;
uniform float uFade;
uniform float uReach;
/** Angle the Milky Way has turned through since 2000, and its drawn radius in megaparsecs. */
uniform float uTurn;
uniform float uUnit;
/** The two axes in the disc that its arms are measured from. */
varying vec3 vAcross;
varying vec3 vAlong;
varying vec2 vAt;
varying vec3 vPole;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vAway;
varying vec4 vShape;

void main() {
  vec3 c = (modelMatrix * vec4(center, 1.0)).xyz;
  float far = length(c);
  vec3 away = c / far;
  float size = shape.x / far;
  float pixels = size * uFocal;
  float shown = max(pixels, 2.4);
  float power = pixels > 2.4 ? 1.0 : clamp(pow(pixels / 2.4, 0.8), 0.14, 1.0);
  float strength = shape.w * power * (uReach > 0.0 ? uFade * (1.0 - smoothstep(0.8, 1.0, far / uReach)) : 1.0);
  if (strength < 0.01 || size > 1.2) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vRight = normalize(cross(away, abs(away.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vUp = cross(vRight, away);
  vAt = position.xy;
  mat3 axes = mat3(modelMatrix);
  vPole = axes * pole;
  vec3 e1 = normalize(cross(pole, abs(pole.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 e2 = cross(pole, e1);
  // Clockwise seen from the pole, smaller galaxies faster.
  float angle = uTurn * uUnit / shape.x;
  vAcross = axes * (e1 * cos(angle) - e2 * sin(angle));
  vAlong = axes * (e1 * sin(angle) + e2 * cos(angle));
  vAway = away;
  vShape = vec4(pixels, shape.yz, strength);
  vec3 p = away + (vRight * position.x + vUp * position.y) * shown / uFocal;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const spriteFragment = /* glsl */ `
varying vec2 vAt;
varying vec3 vPole;
varying vec3 vAcross;
varying vec3 vAlong;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vAway;
varying vec4 vShape;
void main() {
  float across = length(vAt);
  if (across > 1.0) discard;
  float rim = 1.0 - smoothstep(0.7, 1.0, across);
  vec3 old = vec3(1.0, 0.80, 0.60);
  vec3 color;
  if (vShape.y > 1.5) {
    color = old * (1.6 * exp(-across * 9.0) + 0.35 * exp(-across * 4.0));
  } else {
    // Where the line of sight meets the disc.
    vec3 q = vRight * vAt.x + vUp * vAt.y;
    float tilt = dot(vAway, vPole);
    tilt = tilt < 0.0 ? min(tilt, -0.13) : max(tilt, 0.13);
    vec3 p = q - vAway * dot(q, vPole) / tilt;
    float r = length(p);
    float turn = atan(dot(p, vAlong), dot(p, vAcross));
    float arms = 2.0 + floor(vShape.z * 3.0);
    float wave = 0.5 + 0.5 * cos(arms * (turn - log(max(r, 0.02)) * (3.0 + 2.0 * vShape.z)) + vShape.z * 40.0);
    float spiral = vShape.y < 0.5 ? pow(wave, 2.5) * smoothstep(0.08, 0.22, r) : 0.0;
    float disc = exp(-r * 5.6) / max(abs(tilt), 0.3);
    color = disc * (old * 0.9 + vec3(0.65, 0.8, 1.15) * spiral * 1.5) + old * 1.5 * exp(-across * 15.0);
    color *= 1.0 - smoothstep(0.8, 1.0, r) * step(0.15, across);
  }
  // A dot of a few pixels has no room for detail, so it shows its average.
  color = 1.5 * mix(old * 0.75 * (1.0 - smoothstep(0.2, 1.0, across)), color, smoothstep(2.0, 7.0, vShape.x));
  gl_FragColor = vec4(color * rim * vShape.w, 1.0);
  #include <colorspace_fragment>
}
`;
