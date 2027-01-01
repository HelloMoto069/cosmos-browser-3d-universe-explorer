import raw from '../../../data/special-objects.json';
import { Frame } from '../core/frames';
import { KM, PARSEC } from '../core/units';
import { addScaled, cross, normalize, scale, vec3, type Vec3d } from '../core/vec3d';
import { horizonRadius } from '../sim/blackHole';
import { equatorialToEcliptic } from '../sim/rotation';
import { toScene } from '../solarSystem';

const DEG = Math.PI / 180;
const ARCMINUTE = DEG / 60;

interface Placed {
  id: string;
  name: string;
  distancePc: number;
  url: string;
}
interface OnSky extends Placed {
  /** Degrees, J2000. */
  ra: number;
  dec: number;
  distanceFrom: string;
}
export type HoleData = Placed & { kind: 'blackHole'; mass: number };
export type PulsarData = OnSky & { kind: 'pulsar'; periodMs: number; periodFrom: string; spinAxis: [number, number]; spinFrom: string };
export type NebulaShape = 'cloud' | 'shell' | 'remnant';
export type NebulaData = OnSky & { kind: 'nebula'; shape: NebulaShape; catalogue: string; messier?: string; arcminutes: [number, number] };
export type SpecialData = HoleData | PulsarData | NebulaData;

export const SPECIAL = raw as unknown as { catalogue: string; neutronStar: { mass: number; radiusKm: number; url: string }; objects: SpecialData[] };

export interface Special {
  readonly id: string;
  readonly name: string;
  readonly data: SpecialData;
  /** Its own for a black hole or pulsar, the galaxy's for a nebula. */
  readonly frame: Frame;
  readonly position: Vec3d;
  /** Metres. How close a camera may come, or 0 for a nebula, which can be flown through. */
  readonly radius: number;
  /** Metres. What must fit on screen on arrival. */
  readonly viewRadius: number;
  /** Directions along the galaxy's axes: towards the Sun, north on the sky, and east. */
  readonly sky: { towards: Vec3d; north: Vec3d; east: Vec3d };
  /** Half width and half height in parsecs. Only for nebulae. */
  readonly size: [number, number] | null;
}

const PREFIX = 'special:';
export const specialId = (id: string): string => PREFIX + id;

/** Scene direction of a place on the sky. */
export function skyDirection(ra: number, dec: number): Vec3d {
  const [a, d] = [ra * DEG, dec * DEG];
  const v = vec3(Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d));
  return toScene(v, equatorialToEcliptic(v, v));
}

/** Nearest approach to a hole: still outside where light itself can circle. */
const HOLE_REACH = 2.95;

/** The black hole, pulsars and nebulae. Their places are real. `sun` is in parsecs from the galaxy's centre. */
export function createSpecials(galaxy: Frame, sun: Vec3d): Special[] {
  return SPECIAL.objects.map((data): Special => {
    const id = specialId(data.id);
    const { name } = data;
    if (data.kind === 'blackHole') {
      const horizon = horizonRadius(data.mass);
      const enter = (4000 * horizon) / KM;
      return {
        id,
        name,
        data,
        // The middle of our galaxy's model is where this black hole is.
        frame: new Frame({ id, name, kind: 'system', metresPerUnit: KM, parent: galaxy, enterRadius: enter, exitRadius: enter * 1.2 }),
        position: vec3(),
        radius: HOLE_REACH * horizon,
        viewRadius: 9 * horizon,
        sky: skyBasis(normalize(vec3(), scale(vec3(), sun, -1))),
        size: null,
      };
    }
    const out = skyDirection(data.ra, data.dec);
    const position = addScaled(vec3(), sun, out, data.distancePc);
    const sky = skyBasis(out);
    if (data.kind === 'pulsar') {
      const radius = SPECIAL.neutronStar.radiusKm * KM;
      const enter = 1e9;
      return {
        id,
        name,
        data,
        frame: new Frame({ id, name, kind: 'system', metresPerUnit: KM, parent: galaxy, position, enterRadius: enter, exitRadius: enter * 1.2 }),
        position: vec3(),
        radius,
        viewRadius: 7 * radius,
        sky,
        size: null,
      };
    }
    const half = data.arcminutes.map((m) => data.distancePc * Math.tan((m / 2) * ARCMINUTE)) as [number, number];
    return { id, name, data, frame: galaxy, position, radius: 0, viewRadius: Math.max(...half) * PARSEC, sky, size: half };
  });
}

/** Celestial north, along scene axes. */
const NORTH = skyDirection(0, 90);

function skyBasis(away: Vec3d): Special['sky'] {
  const towards = scale(vec3(), away, -1);
  const east = normalize(vec3(), cross(vec3(), NORTH, away));
  return { towards, east, north: cross(vec3(), away, east) };
}

/** Which way a pulsar's spin axis points, from its position angle and its angle to our line of sight. */
export function spinAxis({ sky }: Special, [position, tilt]: [number, number]): Vec3d {
  const [s, c] = [Math.sin(tilt * DEG), Math.cos(tilt * DEG)];
  const out = scale(vec3(), sky.towards, c);
  addScaled(out, out, sky.north, s * Math.cos(position * DEG));
  return addScaled(out, out, sky.east, s * Math.sin(position * DEG));
}

