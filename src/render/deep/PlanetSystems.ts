import { DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, RepeatWrapping, ShaderMaterial, SphereGeometry, Vector3, type Scene } from 'three';
import type { Engine } from '../../engine/Engine';
import { normalize, sub, vec3 } from '../../engine/core/vec3d';
import { multiply, quat, rotate } from '../../engine/core/quatd';
import type { Planet } from '../../engine/planets';
import { planetWorld } from '../../engine/terrain/surface';
import type { Star } from '../../engine/stars/starSystems';
import { BodyDots } from '../BodyDots';
import { geometryBytes } from '../geometryBytes';
import { createView, measureBodies } from '../measure';
import { OrbitLines } from '../OrbitLines';
import { ResourceTracker } from '../ResourceTracker';
import { planetFragment, planetVertex } from '../shaders/planet.glsl';
import { dotColor, planetLook, starTint } from '../terrain/look';
import { Sky } from '../terrain/Sky';
import type { FrameView, Marker, ViewBody } from '../view';

const SHOW_AT = 1;
/** On-screen radius, in pixels, at which a planet gets its air and a picture of its ground. */
const REFINE_AT = 6;
const NORTH = { x: 0, y: 1, z: 0 };

/** The planets of one loaded star. Owns its graphics memory, and frees it when the system unloads. */
class PlanetSystem {
  readonly view: FrameView;
  readonly star: Star;
  private readonly resources = new ResourceTracker();
  private readonly meshes: Mesh<SphereGeometry, ShaderMaterial>[];
  private readonly orbits: OrbitLines;
  private readonly dots: BodyDots;
  private readonly scene: Scene;
  private readonly owned: Scene['children'];
  private readonly toStar = vec3();
  private readonly turn = quat();
  private readonly pole = vec3();
  private readonly refined = new Set<number>();
  private readonly skies = new Map<string, Sky>();
  private readonly detail: 'low' | 'high';
  private disposed = false;

  constructor(scene: Scene, star: Star, geometry: SphereGeometry, detail: 'low' | 'high') {
    this.scene = scene;
    this.detail = detail;
    this.star = star;
    const sun: ViewBody = { id: star.id, kind: 'star', parent: null, frame: star.frame, position: star.position, radius: star.radius, ellipse: null, orbitFrame: null };
    const bodies: ViewBody[] = star.planets.map((p) => ({ id: p.id, kind: 'planet', parent: sun, frame: p.frame, position: p.position, radius: p.radius, ellipse: p.ellipse, orbitFrame: p.orbitFrame, orbitCenter: star.position, get held() { return p.held; } }));
    this.view = createView([sun, ...bodies]);
    const before = scene.children.length;
    const colorOf = (id: string) => dotColor(star.planets.find((p) => p.id === id)?.plan.type ?? 'rock');
    this.orbits = new OrbitLines(scene, [sun, ...bodies], this.resources, colorOf);
    this.dots = new BodyDots(scene, [sun, ...bodies], this.resources, colorOf);
    this.meshes = star.planets.map((p) => {
      const mesh = new Mesh(geometry, this.resources.add(this.paint(p)));
      mesh.scale.setScalar(p.radius);
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    });
    this.owned = scene.children.slice(before);
  }

  private paint(p: Planet): ShaderMaterial {
    const world = planetWorld(p);
    const defines: Record<string, string | number> = {};
    if (world.spec.sea !== null) defines.SEA = '';
    if (world.air?.clouds) defines.CLOUDS = '';
    return new ShaderMaterial({
      vertexShader: planetVertex,
      fragmentShader: planetFragment,
      defines,
      uniforms: { ...planetLook(p, world), uSunDir: { value: new Vector3(1, 0, 0) }, uGlobe: { value: null }, uHasGlobe: { value: 0 } },
    });
  }

  get bytes(): number {
    return this.resources.bytes;
  }

  /** Air, and a picture of the ground, for a planet seen close enough. */
  private refine(i: number, engine: Engine): void {
    if (this.refined.has(i)) return;
    this.refined.add(i);
    const p = this.star.planets[i]!;
    const { material } = this.meshes[i]!;
    const { spec, air, ground } = planetWorld(p);
    if (air) {
      const sky = new Sky(this.scene, this.resources, air, p.radius, starTint(this.star.estimate.color), this.detail);
      this.skies.set(p.id, sky);
      Object.assign(material.uniforms, sky.model.uniforms);
      material.defines = { ...material.defines, AIR: '', AIR_STEPS: this.detail === 'high' ? 7 : 4 };
      material.needsUpdate = true;
    }
    if (ground === 'none') return;
    const width = this.detail === 'high' ? 1024 : 512;
    engine.generate({ type: 'globe', spec, width }).then(
      (data) => {
        if (this.disposed) return;
        const map = new DataTexture(data, width, width / 2);
        map.wrapS = RepeatWrapping;
        map.magFilter = LinearFilter;
        map.minFilter = LinearMipmapLinearFilter;
        map.generateMipmaps = true;
        map.anisotropy = 4;
        map.needsUpdate = true;
        material.uniforms.uGlobe!.value = this.resources.add(map, Math.round((data.byteLength * 4) / 3));
        material.uniforms.uHasGlobe!.value = 1;
      },
      (error: unknown) => console.warn(`No picture of ${p.name}:`, error),
    );
  }

  sky(id: string): Sky | null {
    return this.skies.get(id) ?? null;
  }

  update(engine: Engine, size: FrameView, showOrbits: boolean, pixelRatio: number): void {
    const { view } = this;
    [view.width, view.height, view.focal] = [size.width, size.height, size.focal];
    measureBodies(engine, view);
    this.orbits.update(engine, view, showOrbits && !engine.nearGround);
    this.dots.update(view, pixelRatio, this.skies.get(engine.ground?.host.id ?? '')?.model.veil);
    const [sun, ...planets] = view.bodies;
    planets.forEach((v, i) => {
      const mesh = this.meshes[i]!;
      const planet = this.star.planets[i]!;
      const sky = this.skies.get(planet.id);
      mesh.visible = v.pixelRadius > SHOW_AT;
      if (!mesh.visible) {
        sky?.hide();
        return;
      }
      if (v.pixelRadius > REFINE_AT) this.refine(i, engine);
      mesh.position.set(v.relative.x, v.relative.y, v.relative.z);
      const q = engine.axesOf(this.turn, planet.frame);
      multiply(q, q, planet.orientation);
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
      const s = normalize(this.toStar, sub(this.toStar, sun!.relative, v.relative));
      (mesh.material.uniforms.uSunDir!.value as Vector3).set(s.x, s.y, s.z);
      const { radius } = planet;
      sky?.update(v.relative, rotate(this.pole, q, NORTH), s, [radius, radius, radius], sun!.body.radius / sun!.distance);
      // The real ground has taken over.
      if (engine.ground?.host === planet && engine.terrain?.ready) mesh.visible = false;
    });
  }

  markers(): Marker[] {
    return this.view.bodies.slice(1).map((v, i) => ({
      id: v.body.id,
      name: this.star.planets[i]!.name,
      kind: 'planet',
      rank: 2,
      x: v.x,
      y: v.y,
      distance: v.distance,
      pixelRadius: v.pixelRadius,
      show: v.ahead && v.separation > 0.9,
      reach: v.separation > 0.5 ? 16 : 0,
    }));
  }

  dispose(): void {
    this.disposed = true;
    for (const sky of this.skies.values()) sky.dispose();
    this.scene.remove(...this.owned);
    this.resources.dispose();
  }
}

export class PlanetSystems {
  private readonly systems = new Map<Star, PlanetSystem>();
  private readonly geometry: SphereGeometry;
  private readonly scene: Scene;

  private readonly detail: 'low' | 'high';

  constructor(scene: Scene, resources: ResourceTracker, detail: 'low' | 'high') {
    this.scene = scene;
    this.detail = detail;
    this.geometry = new SphereGeometry(1, 128, 64);
    resources.add(this.geometry, geometryBytes(this.geometry));
  }

  update(engine: Engine, size: FrameView, showOrbits: boolean, pixelRatio: number): void {
    const wanted = new Set(engine.stars());
    for (const [star, system] of this.systems) {
      if (wanted.has(star)) continue;
      system.dispose();
      this.systems.delete(star);
    }
    for (const star of wanted) {
      if (star.planets.length === 0) continue;
      let system = this.systems.get(star);
      if (!system) this.systems.set(star, (system = new PlanetSystem(this.scene, star, this.geometry, this.detail)));
      system.update(engine, size, showOrbits, pixelRatio);
    }
  }

  get bytes(): number {
    let sum = 0;
    for (const s of this.systems.values()) sum += s.bytes;
    return sum;
  }

  sky(id: string): Sky | null {
    for (const s of this.systems.values()) {
      const sky = s.sky(id);
      if (sky) return sky;
    }
    return null;
  }

  markers(): Marker[] {
    return [...this.systems.values()].flatMap((s) => s.markers());
  }

  dispose(): void {
    for (const s of this.systems.values()) s.dispose();
    this.systems.clear();
  }
}
