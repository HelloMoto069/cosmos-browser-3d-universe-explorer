/**
 * Made-up gas inside a ball of radius 1, stretched to the real size on the sky. The colours follow
 * the usual long exposures: red hydrogen, blue-green oxygen, blue dust. Stored as a square root.
 */
export const nebulaFragment = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uClouds;
uniform vec3 uEye;
/** From the picture's axes to the ball's. */
uniform mat3 uTurn;
uniform vec2 uSpan;
/** Made from the seed: where in the noise, the star's place, and the long axis. */
uniform vec3 uSeed;
uniform vec3 uHeart;
uniform vec3 uAxis;
/** More than one shell. */
uniform float uNested;
varying vec2 vNdc;

float noise(vec3 p) { return texture(uClouds, p).r; }
float layers(vec3 p) {
  return noise(p) * 0.5 + noise(p * 2.03 + 0.31) * 0.27 + noise(p * 4.1 + 0.57) * 0.15 + noise(p * 8.3 + 0.11) * 0.08;
}

const vec3 HYDROGEN = vec3(1.0, 0.20, 0.27);
const vec3 DEEP = vec3(0.85, 0.10, 0.10);
const vec3 OXYGEN = vec3(0.16, 0.82, 0.72);
const vec3 DUST_LIGHT = vec3(0.24, 0.42, 1.0);

/** Light given off in rgb, and how much is blocked. */
vec4 sampleGas(vec3 p) {
  float r = length(p);
  vec3 q = p * 0.30 + uSeed;
  #if SHAPE == 0
    vec3 bend = vec3(noise(q * 0.9), noise(q * 0.9 + 0.37), noise(q * 0.9 + 0.71)) - 0.5;
    float n = layers(q + bend * 0.22);
    float fine = layers(q * 2.7 + bend * 0.4 + 0.2);
    float far = length(p - uHeart);
    float edge = (1.0 - smoothstep(0.35, 0.95, r + (0.5 - n) * 1.6)) * (1.0 - smoothstep(0.62, 0.98, r));
    float hollow = smoothstep(0.05, 0.42, far + (n - 0.5) * 0.6);
    float gas = pow(clamp(n * 1.9 - 0.52, 0.0, 1.0), 1.7) * edge;
    float ridges = pow(clamp(1.0 - abs(2.0 * fine - 1.0) * 1.7, 0.0, 1.0), 3.0);
    float lit = 1.0 / (1.0 + 9.0 * far * far);
    vec3 tint = mix(mix(HYDROGEN, OXYGEN, 0.55 * lit), DEEP, smoothstep(0.35, 0.9, far));
    vec3 glow = tint * gas * (0.35 + 0.65 * hollow) * (0.5 + 1.5 * ridges) * (0.35 + 2.6 * lit) * 3.4;
    glow += DUST_LIGHT * edge * pow(clamp(noise(q * 0.7 + 0.5) * 1.7 - 0.7, 0.0, 1.0), 2.0) * 0.55;
    float lanes = smoothstep(0.50, 0.66, layers(q * 1.35 + 0.63)) * edge * hollow;
    return vec4(glow * (1.0 - 0.75 * lanes), lanes * 5.0 + gas * 0.5);
  #elif SHAPE == 1
    float up = dot(p, uAxis);
    float out_ = length(p - uAxis * up);
    float n = layers(q * 1.6);
    vec3 ray = p / max(r, 0.05);
    float spokes = layers(ray * 0.62 + uSeed);
    float e = sqrt(out_ * out_ / 0.42 + up * up / 0.80) + (n - 0.5) * 0.34;
    float waist = mix(0.03, 1.0, exp(-up * up * 7.0));
    float rim = exp(-pow((e - 0.86) / 0.17, 2.0)) * waist;
    float inside = smoothstep(1.0, 0.35, e);
    vec3 glow = mix(OXYGEN, HYDROGEN, smoothstep(0.72, 0.98, e)) * rim * (0.25 + 2.6 * spokes * spokes) * 1.9;
    glow += mix(OXYGEN, vec3(0.25, 0.5, 1.0), 0.35) * inside * 0.17 * (0.6 + 0.8 * n);
    // Faint outer gas, thrown off earlier.
    float halo = exp(-pow((r - 0.88 + (n - 0.5) * 0.2) / 0.08, 2.0)) * 0.05 * (1.0 - smoothstep(0.9, 1.0, r));
    glow += DEEP * halo * (0.4 + spokes);
    if (uNested > 0.5) {
      vec3 side = normalize(cross(uAxis, vec3(0.37, 0.61, -0.70)));
      float a = dot(p, side);
      float e2 = sqrt((dot(p, p) - a * a) / 0.14 + a * a / 0.34) + (n - 0.5) * 0.25;
      float e3 = sqrt(out_ * out_ / 0.05 + up * up / 0.40) + (n - 0.5) * 0.2;
      glow += mix(OXYGEN, HYDROGEN, 0.35) * (exp(-pow((e2 - 0.9) / 0.10, 2.0)) * 0.9 + exp(-pow((e3 - 0.9) / 0.14, 2.0)) * 1.8) * (0.5 + spokes);
    }
    return vec4(glow, rim * 0.5);
  #else
    float n = layers(q * 1.3);
    float reach = r + (n - 0.5) * 0.45;
    vec3 bend = vec3(noise(q), noise(q + 0.4), noise(q + 0.7)) - 0.5;
    // Threads where two sheets of noise cross.
    float one = 1.0 - abs(2.0 * layers(q * 1.9 + bend * 0.25) - 1.0);
    float two = 1.0 - abs(2.0 * layers(q * 2.3 + bend * 0.3 + 0.43) - 1.0);
    float threads = pow(clamp(one * two, 0.0, 1.0), 9.0) * smoothstep(0.2, 0.5, r) * (1.0 - smoothstep(0.72, 0.93, reach));
    vec3 tint = mix(vec3(1.0, 0.30, 0.14), vec3(0.42, 0.85, 0.45), smoothstep(0.45, 0.62, noise(q * 1.1 + 0.2)));
    vec3 glow = tint * threads * 7.5;
    glow += vec3(0.50, 0.66, 1.0) * exp(-reach * reach * 5.5) * (0.4 + 0.9 * n) * 1.15;
    return vec4(glow, threads * 1.5);
  #endif
}

void main() {
  vec3 ray = normalize(uTurn * vec3(vNdc * uSpan, -1.0));
  // Worked out from the closest point, which stays exact from far away.
  float toward = -dot(uEye, ray);
  vec3 closest = uEye + ray * toward;
  float half_ = 1.0 - dot(closest, closest);
  if (half_ <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  half_ = sqrt(half_);
  float from = max(-half_, -toward);
  if (from >= half_) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float step_ = (half_ - from) / float(STEPS);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 light = vec3(0.0);
  float clear = 1.0;
  for (int i = 0; i < STEPS; i++) {
    vec4 g = sampleGas(closest + ray * (from + (float(i) + jitter) * step_));
    float through = exp(-g.a * step_ * 2.0);
    light += clear * g.rgb * step_;
    clear *= through;
  }
  // Brightness runs out gently while the colour stays.
  float most = max(light.r, max(light.g, light.b)) * 1.1;
  light *= 1.1 * (1.0 - exp(-most)) / max(most, 1e-5);
  light = mix(light, vec3(dot(light, vec3(0.3, 0.5, 0.2))), 0.25 * smoothstep(1.0, 3.5, most));
  gl_FragColor = vec4(sqrt(light), 1.0 - clear);
}
`;

/** Shows a finished picture of a nebula on a flat sheet one unit in front of the camera. */
export const sheetVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
export const sheetFragment = /* glsl */ `
uniform sampler2D uPicture;
uniform float uFade;
varying vec2 vUv;
void main() {
  vec4 p = texture2D(uPicture, vUv);
  gl_FragColor = vec4(p.rgb * p.rgb * uFade, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.a = p.a * uFade;
}
`;
