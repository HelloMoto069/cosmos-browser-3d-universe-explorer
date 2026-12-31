import { datan2, dcos, dexp, dlog, dsin } from '../core/dmath';
import { set, vec3, type Vec3d } from '../core/vec3d';
import { milkyWay, type Arm, type GalaxySpec } from './galaxySpec';

const TAU = Math.PI * 2;
/** Young stars between the arms, compared with inside them. */
const BETWEEN_ARMS = 0.12;
/** Arms fade out over this angle at both ends. */
const TAPER = 0.6;

/** Where the stars, gas and arms of one galaxy are. Used for both single stars and the glow. */
export class GalaxyModel {
  readonly spec: GalaxySpec;
  /** Arm strength at the Sun, so that local star counts come out right there. */
  private readonly youngAtSun: number;
  private readonly barCos: number;
  private readonly barSin: number;

  constructor(spec: GalaxySpec) {
    this.spec = spec;
    this.barCos = dcos(spec.bulge.angle);
    this.barSin = dsin(spec.bulge.angle);
    this.youngAtSun = spec.sun ? this.rawYoung(spec.sun[0], spec.sun[1]) : 0.75;
  }

  /** Scene axes to galaxy axes. Both in parsecs from the galaxy's centre. */
  toGalaxy(out: Vec3d, v: Vec3d): Vec3d {
    const a = this.spec.axes as [number, number, number, number, number, number, number, number, number];
    return set(
      out,
      v.x * a[0] + v.y * a[1] + v.z * a[2],
      v.x * a[3] + v.y * a[4] + v.z * a[5],
      v.x * a[6] + v.y * a[7] + v.z * a[8],
    );
  }

  toScene(out: Vec3d, v: Vec3d): Vec3d {
    const a = this.spec.axes as [number, number, number, number, number, number, number, number, number];
    return set(
      out,
      v.x * a[0] + v.y * a[3] + v.z * a[6],
      v.x * a[1] + v.y * a[4] + v.z * a[7],
      v.x * a[2] + v.y * a[5] + v.z * a[8],
    );
  }

  /** How deep inside a spiral arm a point of the disc is: 1 on its centre line. */
  arm(x: number, y: number): number {
    const r = Math.sqrt(x * x + y * y);
    if (r < 1) return 0;
    // From the Sun's side, rising the way the galaxy turns.
    const angle = datan2(y, -x);
    let total = 0;
    for (const arm of this.spec.arms) {
      const first = arm.knots[0]![0];
      const last = arm.knots[arm.knots.length - 1]![0];
      for (let b = angle + Math.ceil((first - angle) / TAU) * TAU; b <= last; b += TAU) {
        const away = (r - dexp(radiusAt(arm, b))) / arm.width;
        if (Math.abs(away) > 4) continue;
        const end = Math.min(1, Math.min(b - first, last - b) / Math.min(TAPER, (last - first) / 3));
        total += dexp(-0.5 * away * away) * end;
      }
    }
    return Math.min(1.3, total);
  }

  private rawYoung(x: number, y: number): number {
    const { reference, size } = this.spec;
    const r2 = x * x + y * y;
    // Few young stars lie close to the centre, where the bar has swept up the gas.
    const hole = 2200 * size * (2200 * size);
    const opened = (r2 * r2) / (r2 * r2 + hole * hole);
    return (BETWEEN_ARMS + this.arm(x, y)) * opened * dexp((reference - Math.sqrt(r2)) / this.spec.thin.length);
  }

  /** Amounts in the plane of the disc, before thinning out with height. Local value is 1. */
  young(x: number, y: number): number {
    const { spec } = this;
    if (spec.young.amount === 0 || x * x + y * y > spec.radius * spec.radius) return 0;
    return (spec.young.amount * this.rawYoung(x, y)) / this.youngAtSun;
  }

  disc(which: 'thin' | 'thick', x: number, y: number): number {
    const { length, amount } = this.spec[which];
    const r = Math.sqrt(x * x + y * y);
    if (amount === 0 || r > this.spec.radius) return 0;
    return amount * dexp((this.spec.reference - r) / length);
  }

  bulge(x: number, y: number, z: number): number {
    const b = this.spec.bulge;
    const along = (x * this.barCos + y * this.barSin) / b.stretch;
    const across = y * this.barCos - x * this.barSin;
    const up = z / b.flatten;
    const r2 = along * along + across * across + up * up;
    if (r2 > 25 * b.cut * b.cut) return 0;
    const steep = dexp(-1.8 * dlog(1 + Math.sqrt(r2) / b.core));
    return (b.amount * steep * dexp(-r2 / (b.cut * b.cut))) / b.stretch;
  }
}

/** Log radius of an arm's centre line at an angle inside its range. */
function radiusAt(arm: Arm, angle: number): number {
  const { knots } = arm;
  let i = 1;
  while (i < knots.length - 1 && knots[i]![0] < angle) i++;
  const [a, b] = [knots[i - 1]!, knots[i]!];
  return a[1] + ((b[1] - a[1]) * (angle - a[0])) / (b[0] - a[0]);
}

/** The Sun's place in parsecs from the galaxy's centre, along scene axes. The same for every seed. */
export function sunInGalaxy(): Vec3d {
  const spec = milkyWay(0);
  const [x, y, z] = spec.sun!;
  return new GalaxyModel(spec).toScene(vec3(), vec3(x, y, z));
}
