import type { Scene, WebGLRenderer } from 'three';
import { bandStarId, galaxyId, galaxyKey, galaxyName, type DeepSpace } from '../../engine/deepSpace';
import type { Engine } from '../../engine/Engine';
import { multiply, quat, rotate, rotateInverse, type Quatd } from '../../engine/core/quatd';
import { MEGAPARSEC, PARSEC } from '../../engine/core/units';
import { copy, dot, length, normalize, scale, set, vec3, type Vec3d } from '../../engine/core/vec3d';
import type { GalaxyEntry } from '../../engine/procgen/galaxyField';
import { apparentMagnitude } from '../../engine/stars/starPhysics';
import type { ResourceTracker } from '../ResourceTracker';
import { StarBodies } from '../stars/StarBodies';
import { smoothstep, type DisplayOptions, type FrameView, type Marker } from '../view';
import { GalaxySprites } from './GalaxySprites';
import { GalaxyVolume } from './GalaxyVolume';
import { MadeUpStars } from './MadeUpStars';
import { PlanetSystems } from './PlanetSystems';

const PICK_REACH = 14;
const NAMED_GALAXIES = 10;
/** Frames between choosing which galaxies carry a name. */
const RENAME_EVERY = 30;
/** Megaparsecs from the Milky Way's centre over which the made-up galaxies appear. */
const APPEAR_FROM = 0.016;
const APPEAR_BY = 0.028;

/** Everything generated: the galaxy's glow, its stars, their planets, and other galaxies. */
export class DeepSpaceView {
  private readonly volume: GalaxyVolume;
  private readonly sprites: GalaxySprites;
  private readonly stars: MadeUpStars;
  private readonly spheres: StarBodies;
  readonly planets: PlanetSystems;
  private readonly deep: DeepSpace;
  /** The camera, in parsecs from the current galaxy's centre and megaparsecs from the Milky Way's. */
  private readonly eye = vec3();
  private readonly far = vec3();
  private readonly at = vec3();
  private readonly local = vec3();
  /** From the current galaxy's axes, and the universe's, to the camera frame's. */
  private readonly axes = quat();
  private readonly farAxes = quat();
  private readonly facing = quat();
  private limit = 6.5;
  private fade = 0;
  private frame = 0;
  private named: GalaxyEntry[] = [];

  constructor(background: Scene, main: Scene, engine: Engine, resources: ResourceTracker, detail: 'low' | 'high') {
    this.deep = engine.deep!;
    this.volume = new GalaxyVolume(background, resources, engine.generate, engine.seed, detail);
    this.sprites = new GalaxySprites(background, resources, this.deep.milkyWay);
    this.stars = new MadeUpStars(background, resources);
    this.spheres = new StarBodies(main, resources);
    this.planets = new PlanetSystems(main, resources, detail);
  }

  update(gl: WebGLRenderer, engine: Engine, view: FrameView, options: DisplayOptions, seconds: number): void {
    const { deep, eye, far } = this;
    const { camera } = engine;
    const { current } = deep;
    engine.faintest = options.faintest;
    copy(eye, deep.relativeTo(camera, current.frame, PARSEC));
    copy(far, deep.relativeTo(camera, engine.frames.universe, MEGAPARSEC));
    engine.axesOf(this.axes, current.frame);
    engine.axesOf(this.farAxes, engine.frames.universe);
    // The camera's orientation along the galaxy's own axes.
    const { x, y, z, w } = this.axes;
    multiply(this.facing, quat(-x, -y, -z, w), camera.orientation);
    this.fade = smoothstep(APPEAR_FROM, APPEAR_BY, length(far));

    const pixels = (current.model.spec.radius / Math.max(1, length(eye))) * view.focal;
    const strength = smoothstep(18, 60, pixels);
    this.volume.update(gl, current, eye, this.facing, view, strength, seconds);
    this.volume.prune((key) => deep.galaxies.has(galaxyId(key)));
    this.sprites.update(deep, far, this.farAxes, view.focal, this.volume.ready ? strength : 0, this.fade);

    this.limit = Math.min(options.faintest, deep.streamer.complete);
    const inParsecs = (frame: Parameters<Engine['relative']>[1], position: Vec3d) => {
      const r = engine.relative(this.at, frame, position);
      return scale(r, r, 1 / PARSEC);
    };
    this.stars.update(deep, eye, this.axes, (s) => inParsecs(s.frame, s.position), this.limit, gl.getPixelRatio(), seconds);
    this.spheres.update(engine, [...deep.systems.values()].flatMap((s) => s.stars), view);
    this.planets.update(engine, view, options.orbits, gl.getPixelRatio());
    if (this.frame++ % RENAME_EVERY === 0) this.chooseNames(engine);
  }

  get noise(): GalaxyVolume['noise'] {
    return this.volume.noise;
  }

  /** Lets the glow be drawn for another camera, given along the camera frame's axes. */
  readonly pose = (gl: WebGLRenderer, facing: Quatd | null): void => {
    const { x, y, z, w } = this.axes;
    this.volume.pose(gl, facing && multiply(quat(), quat(-x, -y, -z, w), facing));
  };

  markers(engine: Engine, view: FrameView): Marker[] {
    const { deep, named } = this;
    const list = this.planets.markers();
    for (const system of deep.systems.values())
      for (const s of system.stars) {
        const r = engine.relative(this.at, s.frame, s.position);
        const away = length(r);
        const bright = apparentMagnitude(s.magnitude, away / PARSEC) < this.limit;
        list.push({
          ...this.project(engine, view, r),
          id: s.id,
          name: s.name,
          kind: 'star',
          rank: 1,
          distance: away,
          pixelRadius: (s.radius / away) * view.focal,
          show: this.ahead && (bright || s.id === engine.targetId),
          reach: PICK_REACH,
        });
      }
    const targetKey = galaxyKey(engine.targetId);
    const outside = length(this.eye) > deep.current.model.spec.radius;
    for (const e of this.fade > 0.5 ? named : []) {
      if (e.key !== targetKey) list.push(this.galaxyMarker(engine, view, e.key, galaxyName(e.seed), e.position, outside));
    }
    if (targetKey && targetKey !== 'mw') {
      const g = deep.galaxies.get(engine.targetId);
      if (g) list.push(this.galaxyMarker(engine, view, targetKey, g.name, g.frame.position, true));
    }
    const beyondHome = length(this.far) > APPEAR_BY;
    if (beyondHome || targetKey === 'mw') list.push(this.galaxyMarker(engine, view, 'mw', 'Milky Way', vec3(), true));
    return list;
  }

  /** The made-up star or galaxy at a screen point. A lower score is a better match. */
  pick(engine: Engine, view: FrameView, x: number, y: number): { id: string; score: number } | null {
    const ray = vec3((x - view.width / 2) / view.focal, (view.height / 2 - y) / view.focal, -1);
    normalize(ray, rotate(ray, engine.camera.orientation, ray));
    const narrow = Math.cos(Math.atan(PICK_REACH / view.focal)) - 1e-9;
    let best: { id: string; score: number } | null = null;
    const { deep, eye, at, axes, farAxes } = this;
    const offer = (p: Vec3d, turn: Quatd, brightness: number, id: () => string) => {
      const m = this.project(engine, view, rotate(p, turn, p));
      const away = Math.hypot(m.x - x, m.y - y);
      const score = away + 2 * brightness;
      if (this.ahead && away < PICK_REACH && (!best || score < best.score)) best = { id: id(), score };
    };
    const inGalaxy = rotateInverse(vec3(), axes, ray);
    const inUniverse = rotateInverse(vec3(), farAxes, ray);
    for (const band of deep.streamer.bands) {
      if (!band) continue;
      const [ox, oy, oz] = [band.anchor.x - eye.x, band.anchor.y - eye.y, band.anchor.z - eye.z];
      for (let i = 0; i < band.count; i++) {
        const p = set(at, band.positions[i * 3]! + ox, band.positions[i * 3 + 1]! + oy, band.positions[i * 3 + 2]! + oz);
        const d = length(p);
        if (dot(p, inGalaxy) < narrow * d) continue;
        const magnitude = apparentMagnitude(band.magnitude[i]!, d);
        if (magnitude < this.limit) offer(p, axes, magnitude, () => bandStarId(deep.current.model.spec.key, band, i));
      }
    }
    if (this.fade > 0.5) {
      for (const e of deep.field) {
        const p = set(at, e.position.x - this.far.x, e.position.y - this.far.y, e.position.z - this.far.z);
        const d = length(p);
        // Bigger on screen counts as brighter.
        if (dot(p, inUniverse) >= narrow * d) offer(p, farAxes, 4 + Math.log2(d / e.size / 5), () => galaxyId(e.key));
      }
    }
    return best;
  }

  dispose(): void {
    this.planets.dispose();
  }

  private ahead = false;
  private project(engine: Engine, view: FrameView, p: Vec3d): { x: number; y: number } {
    const q = rotateInverse(this.local, engine.camera.orientation, p);
    this.ahead = q.z < 0;
    if (!this.ahead) return { x: 0, y: 0 };
    return { x: view.width / 2 - (q.x / q.z) * view.focal, y: view.height / 2 + (q.y / q.z) * view.focal };
  }

  private galaxyMarker(engine: Engine, view: FrameView, key: string, name: string, position: Vec3d, show: boolean): Marker {
    const p = set(this.at, position.x - this.far.x, position.y - this.far.y, position.z - this.far.z);
    rotate(p, this.farAxes, p);
    const distance = length(p) * MEGAPARSEC;
    // No disc is given, since a galaxy does not hide what lies behind it.
    return { ...this.project(engine, view, p), id: galaxyId(key), name, kind: 'galaxy', rank: 5, distance, pixelRadius: 0, show: show && this.ahead, reach: PICK_REACH };
  }

  private chooseNames(engine: Engine): void {
    if (this.fade <= 0.5) return;
    const { far, deep } = this;
    const list: { e: GalaxyEntry; apparent: number }[] = [];
    for (const e of deep.field) {
      const apparent = Math.hypot(e.position.x - far.x, e.position.y - far.y, e.position.z - far.z) / e.size;
      if (list.length === 40 && apparent >= list[39]!.apparent) continue;
      list.push({ e, apparent });
      list.sort((a, b) => a.apparent - b.apparent);
      if (list.length > 40) list.pop();
    }
    const facing = rotate(vec3(), engine.camera.orientation, vec3(0, 0, -1));
    rotateInverse(facing, this.farAxes, facing);
    this.named = list
      .map((l) => l.e)
      .filter((e) => dot(set(this.at, e.position.x - far.x, e.position.y - far.y, e.position.z - far.z), facing) > 0)
      .slice(0, NAMED_GALAXIES);
  }
}
