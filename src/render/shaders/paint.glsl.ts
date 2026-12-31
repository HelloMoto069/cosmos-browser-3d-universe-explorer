/** Colours of generated ground, shared by the ball seen from afar and the terrain up close. */
export const paintPars = /* glsl */ `
#define ROCK 0
#define LIVING 1
#define LAVA 2
#define ICY 3
uniform int uStyle;
uniform vec3 uLow;
uniform vec3 uHigh;
uniform vec3 uCap;
/** Metres that count as high ground. */
uniform float uSpan;
uniform float uCloudCover;
uniform vec3 uCloudShift;

float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float soft3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
/** Cloud cover of a generated world above a unit direction. */
float madeClouds(vec3 q) {
  vec3 p = q * vec3(3.0, 5.0, 3.0) + uCloudShift;
  p += 0.7 * vec3(soft3(p * 1.3), soft3(p * 1.3 + 7.0), soft3(p * 1.3 + 13.0));
  float sum = 0.0;
  float weight = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += weight * soft3(p);
    p = p * 2.03 + 17.0;
    weight *= 0.5;
  }
  return smoothstep(0.62 - 0.28 * uCloudCover, 0.80 - 0.28 * uCloudCover, sum);
}

/**
 * Ground colour. \`h\` metres above the sea or reference level, \`t\` kelvin, \`wet\` 0..1,
 * \`steep\` 0 flat to 1 sheer, \`n\` fine variation around 0.5.
 */
vec3 paint(float h, float t, float wet, float steep, float n) {
  float v = n - 0.5;
  if (uStyle == LIVING) {
    float c = t - 273.0 + v * 6.0;
    float w = wet + v * 0.25;
    vec3 sand = vec3(0.47, 0.35, 0.20);
    vec3 grass = mix(vec3(0.24, 0.24, 0.09), uHigh * 0.8, 0.45);
    vec3 forest = mix(vec3(0.045, 0.095, 0.035), uHigh * 0.3, 0.35);
    vec3 tundra = vec3(0.24, 0.21, 0.15);
    vec3 rock = vec3(0.22, 0.195, 0.17);
    vec3 g = mix(sand, grass, smoothstep(0.22, 0.45, w));
    g = mix(g, forest, smoothstep(0.42, 0.62, w) * smoothstep(3.0, 9.0, c));
    g = mix(g, tundra, 1.0 - smoothstep(0.0, 8.0, c));
    g = mix(sand * 1.1, g, smoothstep(3.0, 22.0, h + v * 14.0));
    g = mix(g, rock * (0.8 + 0.5 * n), smoothstep(0.28, 0.5, steep + v * 0.15));
    float snow = (1.0 - smoothstep(-7.0, -2.0, c)) * (1.0 - smoothstep(0.35, 0.6, steep));
    return mix(g, uCap * 0.85, snow);
  }
  float high = smoothstep(-0.7, 0.9, h / uSpan + v * 0.7);
  vec3 g = mix(uLow, uHigh, high) * (0.82 + 0.36 * n);
  g = mix(g, uLow * 0.75, smoothstep(0.35, 0.65, steep) * 0.6);
  if (uStyle == LAVA) return g;
  // Frost gathers where it is coldest.
  float frost = uStyle == ICY ? smoothstep(-0.2, 0.5, h / uSpan + v) * 0.5 : 1.0 - smoothstep(170.0, 195.0, t + v * 20.0);
  return mix(g, uCap, frost * (1.0 - smoothstep(0.4, 0.7, steep)));
}

/** Glow of molten rock, brightest in moving cracks. \`n\` fine variation 0..1. */
vec3 molten(float n) {
  float crack = 1.0 - smoothstep(0.0, 0.09, abs(n - 0.5));
  return mix(vec3(0.16, 0.022, 0.006), vec3(1.6, 0.55, 0.1), crack);
}
`;
