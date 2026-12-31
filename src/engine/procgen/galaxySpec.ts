import { hashInts, SeedPurpose } from '../core/hash';
import { dcos, dexp, dlog, dsin } from '../core/dmath';
import { Rng } from '../core/rng';
import { set, vec3, type Vec3d } from '../core/vec3d';

const DEG = Math.PI / 180;

/** One spiral arm: the log of its radius against the angle round the centre, as straight pieces. */
export interface Arm {
  /** [angle in radians, natural log of the radius in parsecs], by rising angle. */
  knots: [number, number][];
  /** Half-width in parsecs, where the arm has faded to 60%. */
  width: number;
}

export type GalaxyKind = 'spiral' | 'lenticular' | 'elliptical';

/**
 * Everything needed to rebuild a galaxy, as plain data for the worker. Lengths in parsecs, star
 * densities compared with the thin disc at the Sun. X, Y in the disc, Z towards its north.
 */
export interface GalaxySpec {
  key: string;
  seed: number;
  kind: GalaxyKind;
  /** Rotation from galaxy axes to scene axes: the galaxy's X, Y and Z, as nine numbers. */
  axes: number[];
  /** Nothing is drawn further out than this. */
  radius: number;
  /** Size compared with the Milky Way. */
  size: number;
  thin: { length: number; height: number; amount: number };
  thick: { length: number; height: number; amount: number };
  young: { height: number; amount: number };
  bulge: { amount: number; core: number; cut: number; flatten: number; stretch: number; angle: number };
  /** Gas and dust compared with the Milky Way's. */
  gas: number;
  arms: Arm[];
  /** Radius at which disc densities equal the amounts above. */
  reference: number;
  /** The Sun, if this is the Milky Way. No made-up star may outshine the real sky seen from here. */
  sun: [number, number, number] | null;
}

/**
 * Milky Way. Discs and bulge: McMillan (2017), MNRAS 465, 76, as coded in galpy. Distance to the
 * centre: 8,122 pc, GRAVITY Collaboration (2018), A&A 615, L15. Sun's height: 20.8 pc, Bennett and
 * Bovy (2019), MNRAS 482, 1417. Both as used by Astropy.
 */
export const SUN_RADIUS_PC = 8122;
const SUN_HEIGHT = 20.8;
/** McMillan's discs at the Sun, in solar masses per cubic parsec. */
const THIN_LOCAL = (896 / 600) * dexp(-SUN_RADIUS_PC / 2500);
const THICK_LOCAL = (183 / 1800) * dexp(-SUN_RADIUS_PC / 3020);
const LOCAL = THIN_LOCAL + THICK_LOCAL;

/** Direction of the galactic centre and north pole, year 2000 (degrees). Values as in Astropy. */
const NORTH = { ra: 192.8594812065348, dec: 27.12825118085622 };
const NORTH_CELESTIAL_LONGITUDE = 122.9319185680026;

/** The same tilt as the Solar System's orbits use. */
const OBLIQUITY = (84381.448 / 3600) * DEG;

function sky(ra: number, dec: number): Vec3d {
  const v = vec3(dcos(dec * DEG) * dcos(ra * DEG), dcos(dec * DEG) * dsin(ra * DEG), dsin(dec * DEG));
  // Equator to ecliptic, then the scene's Y-up axes.
  return set(v, v.x, v.z * dcos(OBLIQUITY) - v.y * dsin(OBLIQUITY), -(v.y * dcos(OBLIQUITY) + v.z * dsin(OBLIQUITY)));
}

/** Galactic axes in scene axes. X points from the Sun to the centre. */
function milkyWayAxes(): number[] {
  const z = sky(NORTH.ra, NORTH.dec);
  const pole = sky(0, 90);
  // The celestial pole lies at a known galactic longitude, which fixes the turn about Z.
  const lift = pole.x * z.x + pole.y * z.y + pole.z * z.z;
  const flat = Math.sqrt(1 - lift * lift);
  const a = vec3((pole.x - z.x * lift) / flat, (pole.y - z.y * lift) / flat, (pole.z - z.z * lift) / flat);
  const b = vec3(z.y * a.z - z.z * a.y, z.z * a.x - z.x * a.z, z.x * a.y - z.y * a.x);
  const [c, s] = [dcos(NORTH_CELESTIAL_LONGITUDE * DEG), dsin(NORTH_CELESTIAL_LONGITUDE * DEG)];
  const x = vec3(a.x * c - b.x * s, a.y * c - b.y * s, a.z * c - b.z * s);
  const y = vec3(a.x * s + b.x * c, a.y * s + b.y * c, a.z * s + b.z * c);
  return [x.x, x.y, x.z, y.x, y.y, y.z, z.x, z.y, z.z];
}

/**
 * Arms from Reid et al. (2019), ApJ 885, 131, as coded in SpiralMap. Angles in degrees from the Sun,
 * rising in the direction the galaxy turns; radii in kpc. Measured on our side of the galaxy only.
 */
const REID: [name: string, from: number, kink: number, to: number, before: number, after: number, radius: number, width: number, extend: boolean][] = [
  ['3-kpc', 15, 15, 18, -4.2, -4.2, 3.52, 0.18, false],
  ['Norma', 5, 18, 54, -1, 19.5, 4.46, 0.14, false],
  ['Sct-Cen', 0, 23, 104, 14.1, 12.1, 4.91, 0.23, true],
  ['Sgr-Car', 2, 24, 97, 17.1, 1, 6.04, 0.27, true],
  ['Local', -8, 9, 34, 11.4, 11.4, 8.26, 0.31, false],
  ['Perseus', -23, 40, 115, 10.3, 8.7, 8.87, 0.35, true],
  ['Outer', -16, 18, 71, 3, 9.4, 12.24, 0.65, true],
];
/** Pitch used where the arms have not been measured: a guess close to the measured average. */
const UNSEEN_PITCH = 11;

const tangent = (degrees: number): number => dsin(degrees * DEG) / dcos(degrees * DEG);
function milkyWayArms(): Arm[] {
  return REID.map(([, from, kink, to, before, after, radius, width, extend]) => {
    const at = dlog(radius * 1000);
    const start = at + (kink - from) * DEG * tangent(before);
    const end = at - (to - kink) * DEG * tangent(after);
    const knots: [number, number][] = [
      [from * DEG, start],
      [kink * DEG, at],
      [to * DEG, end],
    ];
    if (from === kink) knots.shift();
    if (extend) {
      knots.unshift([(from - 170) * DEG, start + 170 * DEG * tangent(UNSEEN_PITCH)]);
      knots.push([(to + 230) * DEG, end - 230 * DEG * tangent(UNSEEN_PITCH)]);
    }
    return { knots, width: width * 1000 };
  });
}

export function milkyWay(universeSeed: number): GalaxySpec {
  return {
    key: 'mw',
    seed: hashInts(universeSeed, SeedPurpose.GalaxyShape),
    kind: 'spiral',
    axes: milkyWayAxes(),
    radius: 16_000,
    size: 1,
    thin: { length: 2500, height: 300, amount: THIN_LOCAL / LOCAL },
    thick: { length: 3020, height: 900, amount: THICK_LOCAL / LOCAL },
    young: { height: 90, amount: 1 },
    // The bar's angle, 25 degrees, follows galpy's default for Dehnen (2000). Its length is a guess.
    bulge: { amount: 98.4 / LOCAL, core: 75, cut: 2100, flatten: 0.5, stretch: 1.5, angle: 25 * DEG },
    gas: 1,
    arms: milkyWayArms(),
    reference: SUN_RADIUS_PC,
    sun: [-SUN_RADIUS_PC, 0, SUN_HEIGHT],
  };
}

/** A made-up galaxy. `size` scales every length. Shapes are choices of ours, not measurements. */
export function proceduralGalaxy(key: string, seed: number, size: number, kind: GalaxyKind, axes: number[]): GalaxySpec {
  const base = milkyWay(0);
  const rng = new Rng(hashInts(seed, SeedPurpose.GalaxyShape));
  const s = (v: number) => v * size;
  const disc = kind === 'elliptical' ? 0 : rng.range(0.8, 1.25);
  const gas = kind === 'spiral' ? rng.range(0.6, 1.2) : kind === 'lenticular' ? 0.05 : 0;
  const barred = rng.next() < 0.6;
  const bulge = {
    amount: base.bulge.amount * (kind === 'spiral' ? rng.range(0.5, 1.3) : 1),
    core: s(kind === 'elliptical' ? 160 : 75),
    cut: s(kind === 'elliptical' ? 6500 : kind === 'lenticular' ? 2800 : rng.range(1300, 2400)),
    flatten: kind === 'elliptical' ? rng.range(0.55, 0.95) : 0.55,
    stretch: kind === 'spiral' && barred ? rng.range(1.3, 1.9) : 1,
    angle: rng.range(0, Math.PI),
  };
  const arms: Arm[] = [];
  if (kind === 'spiral') {
    const count = 2 + Math.floor(rng.next() * 3);
    const pitch = tangent(rng.range(10, 24));
    const first = rng.range(0, 2 * Math.PI);
    for (let i = 0; i < count; i++) {
      const from = first + (i * 2 * Math.PI) / count;
      const inner = dlog(s(2200 * rng.range(0.9, 1.1)));
      const middle = rng.range(1.2, 2.2);
      const turn = Math.min(6, 1.9 / pitch);
      const bent = pitch * rng.range(0.75, 1.25);
      // Radius falls as the angle rises, like the Milky Way's arms.
      arms.push({
        knots: [
          [from - turn, inner + pitch * middle + bent * (turn - middle)],
          [from - middle, inner + pitch * middle],
          [from, inner],
        ],
        width: s(rng.range(260, 480)),
      });
    }
  }
  return {
    key,
    seed,
    kind,
    axes,
    radius: s(16_000),
    size,
    thin: { length: s(2500), height: s(300), amount: base.thin.amount * disc },
    thick: { length: s(3020), height: s(900), amount: base.thick.amount * disc },
    young: { height: s(90), amount: kind === 'spiral' ? rng.range(0.6, 1.5) : 0 },
    bulge,
    gas,
    arms,
    reference: s(SUN_RADIUS_PC),
    sun: null,
  };
}
