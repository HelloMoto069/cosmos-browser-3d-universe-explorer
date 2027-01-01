/**
 * A black hole that does not spin, in front of a captured all-round picture of the sky. Each
 * pixel's light is followed backwards round the hole. The formulas, and tests of them, are in
 * engine/sim/blackHole.ts. Lengths are in horizon radii, along the camera frame's axes.
 */
export const blackHoleFragment = /* glsl */ `
uniform samplerCube uSky;
/** Colours of glowing gas from 1,000 K to 20,000 K. */
uniform sampler2D uHeat;
uniform highp sampler3D uClouds;
uniform vec3 uEye;
uniform mat3 uTurn;
uniform vec2 uSpan;
uniform vec3 uAxis;
uniform vec3 uAcross;
/** 0 without a disc. */
uniform float uDisc;
/** How often the gas at the inner edge has gone round. */
uniform float uRound;
/** Bending fades out towards this distance, where the ordinary sky takes over. */
uniform float uReach;
varying vec2 vNdc;

const float INNER = 3.0;
const float OUTER = 13.0;

float heatAt(float r) {
  float x = INNER / r;
  return 2.0494 * pow(x, 0.75) * pow(max(1.0 - sqrt(x), 0.0), 0.25);
}

/** Streaks of gas, drawn out along their orbits. Two sets take turns, so they never wind up. */
float streaks(float r, float angle) {
  float sum = 0.0;
  for (int i = 0; i < 2; i++) {
    float cycle = uRound / 6.0 + 0.5 * float(i);
    float age = fract(cycle);
    float turn = angle - 6.2831853 * (age - 0.5) * 6.0 * pow(INNER / r, 1.5);
    vec3 p = vec3(cos(turn) * 0.22, sin(turn) * 0.22, r * 0.17 + floor(cycle) * 0.37 + 0.19 * float(i));
    vec3 fine = vec3(cos(turn) * 0.5, sin(turn) * 0.5, r * 0.62 + 0.31);
    float n = 0.6 * texture(uClouds, p).r + 0.4 * texture(uClouds, fine).r;
    sum += n * (1.0 - abs(2.0 * age - 1.0));
  }
  return sum;
}

vec4 gas(vec3 x, vec3 v, float energy) {
  float r = length(x);
  float edge = smoothstep(INNER, INNER + 0.25, r) * (1.0 - smoothstep(OUTER * 0.62, OUTER, r));
  if (edge <= 0.0) return vec4(0.0);
  // The light runs the other way than we trace it.
  float turn = -dot(cross(x, v), uAxis) / energy;
  float shift = sqrt(1.0 - 1.5 / r) / (1.0 - sqrt(0.5 / (r * r * r)) * turn) / sqrt(1.0 - 1.0 / length(uEye));
  float heat = heatAt(r) * shift;
  float angle = atan(dot(x, cross(uAxis, uAcross)), dot(x, uAcross));
  float n = streaks(r, angle);
  vec3 color = texture2D(uHeat, vec2(clamp(heat * 6500.0 / 20000.0, 0.0, 1.0), 0.5)).rgb;
  float glow = min(pow(heat, 4.0) * 0.75, 2.6) * (0.3 + 1.5 * n * n * 1.8);
  return vec4(color * glow, edge * clamp(0.45 + 0.9 * n, 0.0, 0.97));
}

void main() {
  vec3 look = normalize(uTurn * vec3(vNdc * uSpan, -1.0));
  float away = length(uEye);
  float along = -dot(uEye, look);
  float miss = length(uEye + look * along);
  // Nothing bends much out there, or behind us.
  if (away > uReach && (along < 0.0 || miss > uReach)) discard;
  float keep = 1.0 - smoothstep(0.55, 0.97, min(along < 0.0 ? away : miss, max(away, miss)) / uReach);

  vec3 v = look + uEye * ((sqrt(1.0 - 1.0 / away) - 1.0) * dot(look, uEye) / (away * away));
  vec3 x = uEye;
  float energy = sqrt(1.0 - 1.0 / away);
  // From afar, skip ahead to where the path starts to curve.
  if (away > uReach) x += look * (along - sqrt(max(uReach * uReach - miss * miss, 0.0)));
  vec3 h = cross(x, v);
  float pull = -1.5 * dot(h, h);
  // Light aimed closer than this to the middle falls in: the edge of the shadow, kept smooth.
  float aim = length(h) / energy;
  float lit = dot(look, uEye) < 0.0 ? smoothstep(-1.0, 1.0, (aim - 2.598) / max(fwidth(aim), 1e-4)) : 1.0;
  float limit = max(uReach, away * 1.01);
  vec3 light = vec3(0.0);
  float clear = 1.0;
  int crossed = 0;
  for (int i = 0; i < STEPS; i++) {
    float r = length(x);
    if (r < 1.02) break;
    if ((r > limit && dot(x, v) > 0.0) || clear < 0.02) break;
    float dt = r * (r < 6.0 ? SHARE * 0.55 : SHARE) / length(v);
    float side = dot(x, uAxis);
    vec3 before = x;
    v += x * (pull / pow(r, 5.0) * dt * 0.5);
    x += v * dt;
    float now = length(x);
    v += x * (pull / pow(now, 5.0) * dt * 0.5);
    float other = dot(x, uAxis);
    // Third and later images of the disc are far thinner than a pixel and would only sparkle.
    if (uDisc > 0.5 && side * other < 0.0 && crossed++ < 2) {
      vec4 g = gas(mix(before, x, side / (side - other)), v, energy);
      light += clear * g.a * g.rgb;
      clear *= 1.0 - g.a;
    }
  }
  if (lit > 0.0) {
    vec3 from = normalize(mix(look, normalize(v), keep));
    light += clear * lit * texture(uSky, from).rgb;
  }
  // Very bright gas runs towards white instead of clipping.
  vec3 over = max(light - 0.7, 0.0);
  light = min(light, 0.7) + 0.3 * (1.0 - exp(-over / 1.1));
  gl_FragColor = vec4(light, smoothstep(0.0, 0.05, keep));
  #include <colorspace_fragment>
}
`;
