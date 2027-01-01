import type { Scene } from 'three';
import type { Engine } from '../../engine/Engine';
import { UNPLACED_DISTANCE } from '../../engine/stars/format';
import { quat, rotate, rotateInverse } from '../../engine/core/quatd';
import { AU, PARSEC } from '../../engine/core/units';
import { copy, dot, length, normalize, scale, set, vec3, type Vec3d } from '../../engine/core/vec3d';
import type { StarCatalog } from '../../engine/stars/catalog';
import { apparentMagnitude } from '../../engine/stars/starPhysics';
import { starId, starIndex, type Star } from '../../engine/stars/starSystems';
import type { ResourceTracker } from '../ResourceTracker';
import { smoothstep, type FrameView, type Marker } from '../view';
import { ConstellationLines } from './ConstellationLines';
import { StarBodies } from './StarBodies';
import { HIDDEN, StarField } from './StarField';

const ORIGIN = vec3();
/** Names appear for stars this many magnitudes brighter than the faintest shown. */
const NAME_MARGIN = 4.5;
const MAX_NAMES = 14;
const PICK_REACH = 14;
/** Stars without a distance fade out over this range from the Sun: 100 AU to 0.1 light years. */
const FADE_FROM = Math.log10(100 * AU);
const FADE_TO = Math.log10(6324 * AU);

/** Everything about real stars. Drawn along the camera frame's axes, which can be turned from the galaxy's. */
export class StarsView {
  private readonly field: StarField;
  private readonly bodies: StarBodies;
  private readonly lines: ConstellationLines;
  private readonly named: number[];
  private readonly sun = vec3();
  /** From the galaxy's axes to the camera frame's. */
  private readonly axes = quat();
  private readonly at = vec3();
  private readonly local = vec3();
  private readonly nearAt = new Map<number, Vec3d>();
  private readonly catalog: StarCatalog;
  private fade = 1;

  constructor(background: Scene, main: Scene, catalog: StarCatalog, resources: ResourceTracker) {
    this.catalog = catalog;
    this.field = new StarField(background, catalog, resources);
    this.lines = new ConstellationLines(background, catalog, resources);
    this.bodies = new StarBodies(main, resources);
    this.named = Object.keys(catalog.text.names)
      .map(Number)
      .filter((i) => i !== 0);
  }

  update(engine: Engine, view: FrameView, limit: number, constellations: boolean, pixelRatio: number): void {
    engine.relative(this.sun, engine.frames.system, ORIGIN);
    this.fade = 1 - smoothstep(FADE_FROM, FADE_TO, Math.log10(length(this.sun) + 1));
    scale(this.sun, this.sun, 1 / PARSEC);
    engine.axesOf(this.axes, engine.frames.galaxy);
    const stars: Star[] = [];
    for (const system of engine.starSystems?.loaded.values() ?? []) stars.push(...system.stars);

    this.nearAt.clear();
    this.nearAt.set(0, this.sun);
    for (const s of stars) {
      const r = engine.relative(vec3(), s.frame, s.position);
      this.nearAt.set(s.index!, scale(r, r, 1 / PARSEC));
    }
    const stand = engine.solar?.sandbox?.stand;
    const look = stand && { magnitude: stand.light?.magnitude ?? HIDDEN, color: stand.light?.color ?? [1, 1, 1] };
    const near = Array.from(this.nearAt, ([index, at]) => ({ index, at, look: index === 0 ? look : undefined }));
    this.field.update(this.sun, this.axes, near, this.fade, limit, pixelRatio);
    this.lines.update(this.sun, this.axes, this.fade, constellations);
    this.bodies.update(engine, stars, view);
  }

  /** Names worth showing now: the target, loaded stars, and the brightest others in view. */
  markers(engine: Engine, view: FrameView, limit: number): Marker[] {
    const target = starIndex(engine.targetId);
    const loaded = [...this.nearAt.keys()].filter((i) => i !== 0);
    const wanted = new Set([...loaded, ...(target ? [target] : [])]);
    const list = [...wanted].map((i) => this.marker(engine, view, i, limit));
    const others = this.named
      .filter((i) => !wanted.has(i))
      .map((i) => this.marker(engine, view, i, limit))
      .filter((m) => m.show && m.magnitude < limit - NAME_MARGIN && m.x > 0 && m.x < view.width && m.y > 0 && m.y < view.height)
      .toSorted((a, b) => a.magnitude - b.magnitude);
    return [...list, ...others.slice(0, MAX_NAMES)];
  }

  /** The star at a screen point, preferring bright ones. */
  pick(engine: Engine, view: FrameView, x: number, y: number, limit: number): { id: string; score: number } | null {
    const ray = vec3((x - view.width / 2) / view.focal, (view.height / 2 - y) / view.focal, -1);
    normalize(ray, rotate(ray, engine.camera.orientation, ray));
    // Skips nearly every star with one dot product.
    const narrow = Math.cos(Math.atan(PICK_REACH / view.focal)) - 1e-9;
    let best = Infinity;
    let found: number | null = null;
    for (let i = 1; i < this.catalog.total; i++) {
      const at = this.fromCamera(i);
      if (dot(at, ray) < narrow * length(at)) continue;
      const m = this.marker(engine, view, i, limit);
      if (!m.show) continue;
      const away = Math.hypot(m.x - x, m.y - y);
      const score = away + 2 * m.magnitude;
      if (away < PICK_REACH && score < best) {
        best = score;
        found = i;
      }
    }
    return found === null ? null : { id: starId(found), score: best };
  }

  /** Parsecs from the camera. The result is reused by the next call. */
  private fromCamera(index: number): Vec3d {
    const { catalog, at, sun } = this;
    const near = this.nearAt.get(index);
    if (near) return copy(at, near);
    rotate(at, this.axes, catalog.position(at, index));
    if (!catalog.hasDistance(index)) return scale(at, at, UNPLACED_DISTANCE);
    return set(at, at.x + sun.x, at.y + sun.y, at.z + sun.z);
  }

  private marker(engine: Engine, view: FrameView, index: number, limit: number): Marker & { magnitude: number } {
    const { catalog } = this;
    const at = this.fromCamera(index);
    const placed = catalog.hasDistance(index);
    const parsecs = length(at);
    const magnitude = placed ? apparentMagnitude(catalog.magnitude(index), parsecs) : catalog.magnitude(index);
    const p = rotateInverse(this.local, engine.camera.orientation, at);
    const ahead = p.z < 0;
    const star = this.nearAt.has(index) && [...(engine.starSystems?.loaded.values() ?? [])].flatMap((s) => s.stars).find((s) => s.index === index);
    return {
      id: starId(index),
      name: catalog.name(index),
      kind: 'star',
      rank: 4,
      x: ahead ? view.width / 2 - (p.x / p.z) * view.focal : 0,
      y: ahead ? view.height / 2 + (p.y / p.z) * view.focal : 0,
      distance: parsecs * PARSEC,
      pixelRadius: star ? (star.radius / (parsecs * PARSEC)) * view.focal : 0,
      show: ahead && magnitude < limit && (placed || this.fade > 0.1),
      reach: PICK_REACH,
      magnitude,
    };
  }
}
