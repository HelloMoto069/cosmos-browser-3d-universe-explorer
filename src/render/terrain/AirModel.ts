import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, Vector2, Vector3 } from 'three';
import { addScaled, dot, length, normalize, scale, vec3, type Vec3d } from '../../engine/core/vec3d';
import type { Air } from '../../engine/terrain/surface';
import type { ResourceTracker } from '../ResourceTracker';

const WIDTH = 256;
const HEIGHT = 32;
/** Gives white ground in full sunlight the same brightness as on airless worlds. */
const SUN = 3.93;

/** Air of one world as numbers for the shaders. The uniforms are shared by all that draws it. */
export class AirModel {
  readonly air: Air;
  readonly uniforms;
  /** How much the sky outshines the stars where the camera is, 0 to 1. */
  veil = 0;
  /** Strength of the star's light, 1 as usual. */
  private strength = 1;
  private readonly up = vec3();
  private readonly sun = vec3();
  private readonly pole = vec3();

  constructor(air: Air, light: readonly [number, number, number], resources: ResourceTracker, radius: number) {
    this.air = air;
    const all = air.haze.map((v, i) => v + air.hazeAbsorbs[i]!);
    // How strongly each colour is scattered on the way down, for the colour of the sky's own light.
    const thick = air.rayleigh.map((v, i) => v * air.rayleighHeight + air.haze[i]! * air.hazeHeight * 0.5);
    this.uniforms = {
      uAirSize: { value: new Vector3() },
      uAirUp: { value: new Vector3() },
      uAirPole: { value: new Vector3() },
      uAirStretch: { value: 0 },
      uAirSun: { value: new Vector3() },
      uAirRay: { value: new Vector3(...air.rayleigh) },
      uAirHaze: { value: new Vector3(...air.haze) },
      uAirHazeAll: { value: new Vector3(...all) },
      uAirScale: { value: new Vector2(air.rayleighHeight, air.hazeHeight) },
      uAirForward: { value: air.forward },
      uAirOzone: { value: air.ozone ? 1 : 0 },
      uAirLight: { value: new Vector3(...light).multiplyScalar(SUN) },
      uAirTint: { value: new Vector3(...thick.map((t) => 0.45 * (1 - Math.exp(-1.6 * t)))) },
      uAirGain: { value: 1 },
      uAirTable: { value: resources.add(sunTable(air, all, radius), WIDTH * HEIGHT * 8) },
    };
  }

  setLight(light: readonly [number, number, number]): void {
    this.uniforms.uAirLight.value.set(...light).multiplyScalar(SUN);
    this.strength = Math.max(...light);
  }

  /**
   * `center` runs from the camera to the world's centre and `toSun` to its star, along the camera
   * frame's axes. `radii` are the world's semi-axes, pole in the middle.
   */
  update(center: Vec3d, poleAxis: Vec3d, toSun: Vec3d, radii: readonly [number, number, number]): void {
    const { uniforms: u, up, sun, pole, air } = this;
    const [radius, polar] = radii;
    const stretch = radius / polar - 1;
    normalize(pole, poleAxis);
    scale(up, center, -1);
    addScaled(up, up, pole, dot(up, pole) * stretch);
    const away = length(up);
    normalize(up, up);
    addScaled(sun, toSun, pole, dot(toSun, pole) * stretch);
    normalize(sun, sun);
    const height = away - radius;
    u.uAirSize.value.set(height, radius, air.top);
    u.uAirUp.value.set(up.x, up.y, up.z);
    u.uAirPole.value.set(pole.x, pole.y, pole.z);
    u.uAirStretch.value = stretch;
    u.uAirSun.value.set(sun.x, sun.y, sun.z);

    const depth = Math.exp(-Math.max(0, height) / air.rayleighHeight);
    const elevation = dot(up, sun);
    const dusk = 1 - Math.min(1, Math.max(0, (elevation + 0.12) / 0.45));
    u.uAirGain.value = 1 + depth * (0.25 + 1.9 * dusk);
    const thick = air.rayleigh.reduce((a, v, i) => a + v * air.rayleighHeight + (air.haze[i]! * air.hazeHeight) / 2, 0) / 3;
    const day = Math.min(1, Math.max(0, (elevation + 0.14) / 0.2));
    this.veil = this.strength * day * (1 - Math.exp(-depth * thick * 130));
  }
}

/** Share of sunlight that reaches each height at each angle of the Sun. */
function sunTable(air: Air, hazeAll: number[], radius: number): DataTexture {
  const data = new Uint16Array(WIDTH * HEIGHT * 4);
  const ozone = [0.65e-6, 1.881e-6, 0.085e-6];
  const steps = 24;
  for (let j = 0, k = 0; j < HEIGHT; j++) {
    const h0 = air.top * ((j + 0.5) / HEIGHT) ** 2;
    const r0 = radius + h0;
    for (let i = 0; i < WIDTH; i++, k += 4) {
      const x = ((i + 0.5) / WIDTH) * 2 - 1;
      const mu = Math.sign(x) * x * x;
      const miss = r0 * Math.sqrt(1 - mu * mu);
      const clear = mu >= 0 || miss > radius;
      const end = -r0 * mu + Math.sqrt(Math.max(0, (radius + air.top) ** 2 - miss * miss));
      const depth = [0, 0, 0];
      // Sunlight that would pass through the world itself never arrives.
      const count = clear ? steps : 0;
      for (let s = 0; s < count; s++) {
        const [a, b] = [(s / steps) ** 2 * end, ((s + 1) / steps) ** 2 * end];
        const t = (a + b) / 2;
        const h = Math.sqrt(r0 * r0 + 2 * r0 * mu * t + t * t) - radius;
        depth[0]! += Math.exp(-h / air.rayleighHeight) * (b - a);
        depth[1]! += Math.exp(-h / air.hazeHeight) * (b - a);
        if (air.ozone) depth[2]! += Math.max(0, 1 - Math.abs(h - 25_000) / 15_000) * (b - a);
      }
      for (let c = 0; c < 3; c++) {
        const loss = air.rayleigh[c]! * depth[0]! + hazeAll[c]! * depth[1]! + ozone[c]! * depth[2]!;
        data[k + c] = DataUtils.toHalfFloat(clear ? Math.exp(-loss) : 0);
      }
      data[k + 3] = DataUtils.toHalfFloat(1);
    }
  }
  const table = new DataTexture(data, WIDTH, HEIGHT, RGBAFormat, HalfFloatType);
  table.minFilter = LinearFilter;
  table.magFilter = LinearFilter;
  table.wrapS = ClampToEdgeWrapping;
  table.wrapT = ClampToEdgeWrapping;
  table.needsUpdate = true;
  return table;
}
