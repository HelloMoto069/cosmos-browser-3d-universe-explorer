import { Frame, moveFrame, removeFrame } from '../core/frames';
import { AU, KM, PARSEC } from '../core/units';
import { addScaled, distance, scale, sub, vec3, type Vec3d } from '../core/vec3d';
import type { StarCatalog } from './catalog';
import { hashInts, SeedPurpose } from '../core/hash';
import { addPlanets, type Planet } from '../planets';
import { estimateStar, massFor, type StarEstimate } from './starPhysics';

/** Stars closer together than this belong to one system. */
export const LINK = (20_000 * AU) / PARSEC;
/** Radius in metres for a star whose size cannot be estimated: the Sun's. */
export const SUN_RADIUS = 695_700 * KM;
const PC_KM = PARSEC / KM;

export interface Star {
  /** Number in the real catalogue. Null for a made-up star. */
  readonly index: number | null;
  readonly id: string;
  readonly name: string;
  readonly frame: Frame;
  /** In the system's frame, km. */
  readonly position: Vec3d;
  /** Metres. An estimate. */
  readonly radius: number;
  readonly estimate: StarEstimate;
  /** Absolute magnitude. */
  readonly magnitude: number;
  /** All made up, even around real stars. */
  readonly planets: Planet[];
}

export interface StarSystem {
  readonly frame: Frame;
  readonly stars: Star[];
}

export const starId = (index: number): string => (index === 0 ? 'sun' : `star:${index}`);
export const starIndex = (id: string): number | null => {
  if (id === 'sun') return 0;
  const match = /^star:(\d+)$/.exec(id);
  return match ? Number(match[1]) : null;
};

/** Star systems loaded around the camera and its target. The Solar System is not one of these. */
export class StarSystems {
  readonly loaded = new Map<number, StarSystem>();
  private readonly catalog: StarCatalog;
  private readonly galaxy: Frame;
  /** The Sun's place in the galaxy frame. */
  private readonly origin: Vec3d;
  private readonly universeSeed: number;
  private readonly at = vec3();

  constructor(catalog: StarCatalog, galaxy: Frame, origin: Vec3d, universeSeed = 0) {
    this.universeSeed = universeSeed;
    this.catalog = catalog;
    this.galaxy = galaxy;
    this.origin = origin;
  }

  /** The star as a place to fly to, loading its system if needed. */
  star(index: number): Star {
    for (const s of this.loaded.values()) {
      const found = s.stars.find((x) => x.index === index);
      if (found) return found;
    }
    return this.load(index).stars.find((s) => s.index === index)!;
  }

  /** Carries loaded systems along with their stars. The members of one share its motion. */
  move(): void {
    for (const [primary, { frame }] of this.loaded) {
      const p = this.catalog.position(this.at, primary);
      moveFrame(frame, addScaled(p, p, this.origin, 1));
    }
  }

  /** Unloads every system for which `keep` says no. */
  prune(keep: (system: StarSystem) => boolean): void {
    for (const [key, system] of this.loaded) {
      if (keep(system)) continue;
      removeFrame(system.frame);
      this.loaded.delete(key);
    }
  }

  /** Stars linked in a chain of close neighbours. The same for whichever member you start from. */
  members(index: number): number[] {
    const found = new Set([index]);
    for (const i of found) for (const n of this.catalog.within(i, LINK)) found.add(n);
    return [...found].toSorted((a, b) => a - b);
  }

  private load(index: number): StarSystem {
    const { catalog } = this;
    const members = this.members(index);
    // The brightest member as seen from close by sits at the centre and names the system.
    const primary = members.reduce((a, b) => (catalog.magnitude(b) < catalog.magnitude(a) ? b : a));
    const center = catalog.position(vec3(), primary);
    const place = (i: number) => sub(vec3(), catalog.position(vec3(), i), center);
    const reach = Math.max(...members.map((i) => distance(catalog.position(vec3(), i), center)));
    // Another system is always further than LINK from every member, so this cannot reach one.
    const enter = (reach + LINK * 0.45) * PC_KM;
    const frame = new Frame({
      id: `system:${primary}`,
      name: catalog.name(primary),
      kind: 'system',
      metresPerUnit: KM,
      parent: this.galaxy,
      position: vec3(this.origin.x + center.x, this.origin.y + center.y, this.origin.z + center.z),
      enterRadius: enter,
      exitRadius: enter * 1.1,
    });
    const stars = members.map((i): Star => {
      const magnitude = catalog.magnitude(i);
      const estimate = estimateStar(magnitude, catalog.colorIndex(i), catalog.spectralType(i));
      const offset = place(i);
      return {
        index: i,
        id: starId(i),
        name: catalog.name(i),
        frame,
        position: scale(offset, offset, PC_KM),
        radius: (estimate.radius ?? 1) * SUN_RADIUS,
        estimate,
        magnitude,
        planets: [],
      };
    });
    for (const s of stars) {
      const i = s.index!;
      const others = stars.filter((o) => o !== s).map((o) => (distance(o.position, s.position) * KM) / AU);
      const color = catalog.colorIndex(i) ?? 0.65;
      // The Hipparcos number survives a rebuild of the star file. The row number might not.
      const seed = hashInts(this.universeSeed, catalog.hip(i) || -i, SeedPurpose.Planets);
      addPlanets(s, seed, massFor(s.magnitude, color), others.length > 0 ? Math.min(...others) : null);
    }
    const system = { frame, stars };
    this.loaded.set(primary, system);
    return system;
  }
}
