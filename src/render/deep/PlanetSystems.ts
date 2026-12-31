import { Color, Mesh, ShaderMaterial, SphereGeometry, Vector3, Vector4, type Scene } from 'three';
import type { Engine } from '../../engine/Engine';
import { normalize, sub, vec3 } from '../../engine/core/vec3d';
import { Rng } from '../../engine/core/rng';
import type { Planet } from '../../engine/planets';
import type { PlanetType } from '../../engine/procgen/planets';
import type { Star } from '../../engine/stars/starSystems';
import { BodyDots } from '../BodyDots';
import { geometryBytes } from '../geometryBytes';
import { createView, measureBodies } from '../measure';
import { OrbitLines } from '../OrbitLines';
import { ResourceTracker } from '../ResourceTracker';
import { planetFragment, planetVertex } from '../shaders/planet.glsl';
import type { FrameView, Marker, ViewBody } from '../view';

/** Colours are choices, not predictions: low ground, high ground, caps; then bands, glow, clouds, haze. */
const LOOKS: Record<PlanetType, { low: string[]; high: string[]; cap: string; traits: [number, number, number, number]; dot: string }> = {
  lava: { low: ['#1d1512', '#2b1a14'], high: ['#4a342c', '#574338'], cap: '#3a2c26', traits: [0, 1, 0, 0.1], dot: '#c8643c' },
  rock: { low: ['#4d4640', '#5b5650'], high: ['#8f857a', '#a39a90'], cap: '#9a938a', traits: [0, 0, 0, 0], dot: '#9c948a' },
  desert: { low: ['#8a4f2c', '#9a6b3c'], high: ['#d0955c', '#d9b27c'], cap: '#dcc3a0', traits: [0, 0, 0.15, 0.4], dot: '#cf9560' },
  temperate: { low: ['#123a63', '#164a5c'], high: ['#4f6b3a', '#7d7347'], cap: '#e8eef2', traits: [0, 0, 0.9, 1], dot: '#5f8fb4' },
  ice: { low: ['#8fa9ba', '#a7b7bd'], high: ['#d5e2e8', '#e6e4dc'], cap: '#f2f6f8', traits: [0, 0, 0, 0.1], dot: '#c5d6de' },
  iceGiant: { low: ['#2f6c94', '#4f9aa6'], high: ['#7fb8cc', '#9fd0cc'], cap: '#9ac6d2', traits: [1, 0, 0, 0.9], dot: '#7cb4cc' },
  gasGiant: { low: ['#8a5c3a', '#6d6a86'], high: ['#dcc29a', '#cfc7cf'], cap: '#c8b08c', traits: [1, 0, 0, 0.6], dot: '#d2b48a' },
};
const SHOW_AT = 1;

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

  constructor(scene: Scene, star: Star, geometry: SphereGeometry) {
    this.scene = scene;
    this.star = star;
    const sun: ViewBody = { id: star.id, kind: 'star', parent: null, frame: star.frame, position: star.position, radius: star.radius, ellipse: null, orbitFrame: null };
    const bodies: ViewBody[] = star.planets.map((p) => ({ id: p.id, kind: 'planet', parent: sun, frame: p.frame, position: p.position, radius: p.radius, ellipse: p.ellipse, orbitFrame: p.orbitFrame, orbitCenter: star.position }));
    this.view = createView([sun, ...bodies]);
    const before = scene.children.length;
    const colorOf = (id: string) => LOOKS[star.planets.find((p) => p.id === id)?.plan.type ?? 'rock'].dot;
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
    const look = LOOKS[p.plan.type];
    const rng = new Rng(p.plan.seed);
    const blend = ([a, b]: string[]) => new Color(a).lerp(new Color(b), rng.next());
    const [r, g, b] = p.star.estimate.color;
    // Starlight colours are softened, as eyes would adapt to them.
    const soft = (v: number) => 0.6 + 0.4 * v;
    return new ShaderMaterial({
      vertexShader: planetVertex,
      fragmentShader: planetFragment,
      uniforms: {
        uSunDir: { value: new Vector3(1, 0, 0) },
        uLow: { value: blend(look.low) },
        uHigh: { value: blend(look.high) },
        uCap: { value: new Color(look.cap) },
        uShift: { value: new Vector3(rng.next(), rng.next(), rng.next()).multiplyScalar(50) },
        uTraits: { value: new Vector4(...look.traits) },
        uStar: { value: new Vector3(soft(r), soft(g), soft(b)) },
      },
    });
  }

  update(engine: Engine, size: FrameView, showOrbits: boolean, pixelRatio: number): void {
    const { view } = this;
    [view.width, view.height, view.focal] = [size.width, size.height, size.focal];
    measureBodies(engine, view);
    this.orbits.update(engine, view, showOrbits);
    this.dots.update(view, pixelRatio);
    const [sun, ...planets] = view.bodies;
    planets.forEach((v, i) => {
      const mesh = this.meshes[i]!;
      mesh.visible = v.pixelRadius > SHOW_AT;
      if (!mesh.visible) return;
      mesh.position.set(v.relative.x, v.relative.y, v.relative.z);
      const q = this.star.planets[i]!.orientation;
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
      const s = normalize(this.toStar, sub(this.toStar, sun!.relative, v.relative));
      (mesh.material.uniforms.uSunDir!.value as Vector3).set(s.x, s.y, s.z);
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
    this.scene.remove(...this.owned);
    this.resources.dispose();
  }
}

export class PlanetSystems {
  private readonly systems = new Map<Star, PlanetSystem>();
  private readonly geometry: SphereGeometry;
  private readonly scene: Scene;

  constructor(scene: Scene, resources: ResourceTracker) {
    this.scene = scene;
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
      if (!system) this.systems.set(star, (system = new PlanetSystem(this.scene, star, this.geometry)));
      system.update(engine, size, showOrbits, pixelRatio);
    }
  }

  markers(): Marker[] {
    return [...this.systems.values()].flatMap((s) => s.markers());
  }

  dispose(): void {
    for (const s of this.systems.values()) s.dispose();
    this.systems.clear();
  }
}
