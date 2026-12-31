import { cameraRelative } from './core/floatingOrigin';
import { galaxyAngle, galaxyAxis, galaxyOrientation } from './sim/galaxyTurn';
import { Frame, removeFrame, type Traveller } from './core/frames';
import { hashInts, SeedPurpose } from './core/hash';
import { AU, KM, MEGAPARSEC, PARSEC } from './core/units';
import { distance, length, scale, vec3, type Vec3d } from './core/vec3d';
import { addPlanets } from './planets';
import { FIELD_CELL, galaxyByKey, specFor, type GalaxyEntry } from './procgen/galaxyField';
import { GalaxyModel } from './procgen/galaxyModel';
import { milkyWay } from './procgen/galaxySpec';
import { StarCells, type BandStars, type CellKey } from './procgen/starCells';
import { estimateStar, massFor, typeFor } from './stars/starPhysics';
import { SUN_RADIUS, type Star, type StarSystem } from './stars/starSystems';
import type { Generate } from './streaming/generator';
import { StarStreamer } from './streaming/starStreamer';

const ORIGIN = vec3();
/** Size of a made-up star's system. */
const SYSTEM_RADIUS = (9000 * AU) / KM;
/** A star's system loads when the camera is this close, in parsecs. */
const LOAD_WITHIN = 0.5;

export interface Galaxy {
  readonly id: string;
  readonly name: string;
  readonly model: GalaxyModel;
  readonly frame: Frame;
  /** Null for the Milky Way. */
  readonly entry: GalaxyEntry | null;
  /** What it turns about, along its frame's axes, and how far it has turned since 2000. */
  readonly axis: Vec3d;
  angle: number;
}

export interface MadeUpStar extends Star {
  readonly galaxy: Galaxy;
  readonly colorIndex: number;
  readonly spectralType: string;
  readonly mass: number;
}

export const galaxyId = (key: string): string => `galaxy:${key}`;
export const galaxyKey = (id: string): string | null => (id.startsWith('galaxy:') ? id.slice(7) : null);

/** Letters that cannot be mistaken for one another. */
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function code(...values: number[]): string {
  let h = hashInts(...values);
  let text = '';
  for (let i = 0; i < 6; i++, h = Math.floor(h / 32)) text += LETTERS[h % 32];
  return text;
}
export const galaxyName = (seed: number): string => `PG ${code(seed)}`;

const starName = (galaxySeed: number, numbers: number[]): string => `PS ${code(hashInts(galaxySeed, ...numbers))}`;

const starKey = (galaxy: string, k: CellKey, index: number): string =>
  `proc:${galaxy}/${[k.band, k.depth, k.x, k.y, k.z, index].join('.')}`;

/** Id of a star in a loaded band. */
export function bandStarId(galaxy: string, band: BandStars, index: number): string {
  const c = band.ids[index * 2]! * 4;
  const [depth, x, y, z] = band.cells.subarray(c, c + 4) as unknown as [number, number, number, number];
  return starKey(galaxy, { band: band.band, depth, x, y, z }, band.ids[index * 2 + 1]!);
}

/** Everything that is generated: stars, their planets, and other galaxies. */
export class DeepSpace {
  readonly milkyWay: Galaxy;
  /** Galaxies with a frame: ours, and any the camera or target is at. */
  readonly galaxies = new Map<string, Galaxy>();
  readonly systems = new Map<string, StarSystem & { stars: MadeUpStar[] }>();
  readonly streamer: StarStreamer;
  /** Other galaxies around the camera. Empty until first needed. */
  field: GalaxyEntry[] = [];
  /** The galaxy whose stars are loaded. */
  current: Galaxy;
  /** Years since 2000. */
  years = 0;
  private fieldCell = '';
  private fieldBusy = false;
  private readonly seed: number;
  private readonly universe: Frame;
  private readonly generate: Generate;
  private readonly cells = new Map<string, StarCells>();
  private readonly at = vec3();

  constructor(universeSeed: number, universe: Frame, galaxyFrame: Frame, generate: Generate) {
    this.seed = universeSeed;
    this.universe = universe;
    this.generate = generate;
    this.streamer = new StarStreamer(generate);
    const model = new GalaxyModel(milkyWay(universeSeed));
    this.milkyWay = { id: galaxyId('mw'), name: 'Milky Way', model, frame: galaxyFrame, entry: null, axis: galaxyAxis(model), angle: 0 };
    this.galaxies.set(this.milkyWay.id, this.milkyWay);
    this.current = this.milkyWay;
  }

  /** Turns the galaxies to where they are this many years after 2000. */
  turn(years: number): void {
    this.years = years;
    for (const g of this.galaxies.values()) this.place(g);
  }

  private place(g: Galaxy): void {
    g.angle = galaxyAngle(g.model, this.years);
    galaxyOrientation(g.frame.orientation, g.axis, g.angle);
  }

  /** Loads what is near the camera and lets go of the rest. Not needed on every frame. */
  update(camera: Traveller, target: Frame, faintest: number): void {
    this.current = this.closestGalaxy(camera);
    const inGalaxy = this.relativeTo(camera, this.current.frame, PARSEC);
    this.streamer.update(this.current.model, inGalaxy, faintest);

    let near: Frame | null = null;
    // Inside a star system, no other star is close.
    if (camera.frame.kind === 'galaxy') {
      const closest = this.streamer.nearest(inGalaxy);
      if (closest && closest.distance < LOAD_WITHIN) {
        near = this.star(bandStarId(this.current.model.spec.key, closest.band, closest.index))!.frame;
      }
    }
    for (const [id, s] of this.systems) {
      if (s.frame === near || isWithin(camera.frame, s.frame) || isWithin(target, s.frame)) continue;
      removeFrame(s.frame);
      this.systems.delete(id);
    }
    for (const [id, g] of this.galaxies) {
      if (g === this.milkyWay || g === this.current || isWithin(camera.frame, g.frame) || isWithin(target, g.frame)) continue;
      removeFrame(g.frame);
      this.galaxies.delete(id);
      this.cells.delete(g.model.spec.key);
    }
    this.updateField(camera);
  }

  /** The galaxy with this id, given a frame if it had none. Null if there is no such galaxy. */
  galaxy(id: string): Galaxy | null {
    const known = this.galaxies.get(id);
    if (known) return known;
    const entry = galaxyByKey(this.seed, galaxyKey(id) ?? '');
    if (!entry) return null;
    const enter = 40_000 * entry.size;
    const name = galaxyName(entry.seed);
    const model = new GalaxyModel(specFor(entry));
    const galaxy: Galaxy = {
      id,
      name,
      model,
      frame: new Frame({
        id,
        name,
        kind: 'galaxy',
        metresPerUnit: PARSEC,
        parent: this.universe,
        position: entry.position,
        enterRadius: enter,
        exitRadius: enter * 1.25,
      }),
      entry,
      axis: galaxyAxis(model),
      angle: 0,
    };
    this.place(galaxy);
    this.galaxies.set(id, galaxy);
    return galaxy;
  }

  /** A made-up star, loading its system if needed. Null if the id does not lead to one. */
  star(id: string): MadeUpStar | null {
    const loaded = this.systems.get(id)?.stars[0];
    if (loaded) return loaded;
    const match = /^proc:([^/]+)\/([-\d.]+)$/.exec(id);
    const galaxy = match && this.galaxy(galaxyId(match[1]!));
    const [band, depth, x, y, z, index] = (match?.[2] ?? '').split('.').map(Number) as number[];
    if (!galaxy || index === undefined) return null;
    const { spec } = galaxy.model;
    let cells = this.cells.get(spec.key);
    if (!cells) this.cells.set(spec.key, (cells = new StarCells(galaxy.model)));
    const key = { band: band!, depth: depth!, x: x!, y: y!, z: z! };
    const cell = cells.stars(key);
    if (!(index < cell.count)) return null;

    const magnitude = cell.magnitude[index]!;
    const colorIndex = cell.colorIndex[index]!;
    const spectralType = typeFor(magnitude, colorIndex);
    const estimate = estimateStar(magnitude, colorIndex, '');
    const mass = massFor(magnitude, colorIndex);
    const numbers = [key.band, key.depth, key.x, key.y, key.z, index];
    const seed = hashInts(spec.seed, ...numbers);
    const name = starName(spec.seed, numbers);
    const frame = new Frame({
      id: `system:${id}`,
      name,
      kind: 'system',
      metresPerUnit: KM,
      parent: galaxy.frame,
      position: cells.place(vec3(), cell, index),
      enterRadius: SYSTEM_RADIUS,
      exitRadius: SYSTEM_RADIUS * 1.1,
    });
    const star: MadeUpStar = {
      index: null,
      id,
      name,
      frame,
      position: vec3(),
      radius: estimate.radius! * SUN_RADIUS,
      estimate,
      magnitude,
      planets: [],
      galaxy,
      colorIndex,
      spectralType,
      mass,
    };
    addPlanets(star, hashInts(seed, SeedPurpose.Planets), mass, null);
    this.systems.set(id, { frame, stars: [star] });
    return star;
  }

  /** A star's name, without loading its system. */
  nameOf(id: string): string {
    const parts = /^proc:([^/]+)\/([-\d.]+)$/.exec(id);
    const galaxy = parts && this.galaxies.get(galaxyId(parts[1]!));
    return galaxy ? starName(galaxy.model.spec.seed, parts[2]!.split('.').map(Number)) : id;
  }

  /** Made-up stars closest to the camera, for the list of places. */
  neighbours(camera: Traveller, count: number): { id: string; distance: number }[] {
    const p = this.relativeTo(camera, this.current.frame, PARSEC);
    const list: { id: string; distance: number }[] = [];
    let worst = Infinity;
    for (const band of this.streamer.bands) {
      if (!band) continue;
      for (let i = 0; i < band.count; i++) {
        const a = band.positions;
        const d = Math.hypot(
          a[i * 3]! + band.anchor.x - p.x,
          a[i * 3 + 1]! + band.anchor.y - p.y,
          a[i * 3 + 2]! + band.anchor.z - p.z,
        );
        if (d >= worst) continue;
        list.push({ id: bandStarId(this.current.model.spec.key, band, i), distance: d });
        list.sort((x, y) => x.distance - y.distance);
        if (list.length > count) list.pop();
        if (list.length === count) worst = list[count - 1]!.distance;
      }
    }
    return list;
  }

  /** The camera's place relative to a frame's origin, in units of `unit` metres. Reused by the next call. */
  relativeTo(camera: Traveller, frame: Frame, unit: number): Vec3d {
    const p = cameraRelative(this.at, camera.frame, camera.position, frame, ORIGIN);
    return scale(p, p, 1 / unit);
  }

  private closestGalaxy(camera: Traveller): Galaxy {
    for (let f: Frame | null = camera.frame; f; f = f.parent) {
      if (f.kind === 'galaxy') return this.galaxies.get(f.id === 'galaxy' ? this.milkyWay.id : f.id) ?? this.milkyWay;
    }
    // Between galaxies: whichever fills more of the sky.
    const apparent = (g: Galaxy) => length(this.relativeTo(camera, g.frame, PARSEC)) / g.model.spec.radius;
    const p = { ...this.relativeTo(camera, this.universe, MEGAPARSEC) };
    let best = Infinity;
    let id = '';
    for (const e of this.field) {
      const d = distance(e.position, p) / e.size;
      if (d < best) [best, id] = [d, galaxyId(e.key)];
    }
    const flyingUpTo = best < 0.3 ? this.galaxy(id) : null;
    const all = new Set([...this.galaxies.values(), ...(flyingUpTo ? [flyingUpTo] : [])]);
    return [...all].reduce((a, b) => (apparent(b) < apparent(a) ? b : a));
  }

  private updateField(camera: Traveller): void {
    if (this.fieldBusy) return;
    const p = this.relativeTo(camera, this.universe, MEGAPARSEC);
    const cell = [p.x, p.y, p.z].map((v) => Math.floor(v / FIELD_CELL)).join();
    if (cell === this.fieldCell) return;
    this.fieldBusy = true;
    this.generate<'galaxies'>({ type: 'galaxies', seed: this.seed, at: { ...p } })
      .then(
        (field) => (this.field = field),
        (error: unknown) => console.warn('Could not make galaxies:', error),
      )
      .finally(() => {
        this.fieldCell = cell;
        this.fieldBusy = false;
      });
  }
}

/** True if a frame is the other one, or lies inside it. */
export function isWithin(frame: Frame, outer: Frame): boolean {
  for (let f: Frame | null = frame; f; f = f.parent) if (f === outer) return true;
  return false;
}
