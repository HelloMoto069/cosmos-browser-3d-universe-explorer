import { Frame } from './core/frames';
import { fromUnitVectors, lookRotation, quat, type Quatd } from './core/quatd';
import { AU, KM, MEGAPARSEC, PARSEC } from './core/units';
import { normalize, vec3, type Vec3d } from './core/vec3d';

/**
 * Phase 1 test content. Sizes and places are round numbers chosen for testing; nothing here
 * represents a real object. Phase 2 replaces it with sourced Solar System data.
 */
export interface TestObject {
  id: string;
  shape: 'cube' | 'cube-grid' | 'sphere' | 'light';
  frame: Frame;
  /** In the frame's units. */
  position: Vec3d;
  /** Edge length or radius, in metres. */
  size: number;
  color: number;
}

export type SiteId = 'au' | 'sphere' | 'light';

export interface TestSite {
  id: SiteId;
  name: string;
  description: string;
  frame: Frame;
  /** What the HUD distance is measured to. */
  focus: Vec3d;
  start: Vec3d;
  facing: Quatd;
  logSpeed: number;
}

const AU_KM = AU / KM;
const SPHERE_RADIUS = 6e6;
export const GRID_COUNT = 21;
export const GRID_SPACING = 4;

export function createTestScene() {
  const universe = new Frame({
    id: 'universe',
    name: 'Universe',
    kind: 'universe',
    metresPerUnit: MEGAPARSEC,
  });
  const galaxy = new Frame({
    id: 'galaxy',
    name: 'Test galaxy',
    kind: 'galaxy',
    metresPerUnit: PARSEC,
    parent: universe,
    enterRadius: 40_000,
    exitRadius: 50_000,
  });
  const system = new Frame({
    id: 'system',
    name: 'Test system',
    kind: 'system',
    metresPerUnit: KM,
    parent: galaxy,
    position: vec3(8000, 0, 0),
    enterRadius: 20_000 * AU_KM,
    exitRadius: 30_000 * AU_KM,
  });
  const planet = new Frame({
    id: 'planet',
    name: 'Test sphere',
    kind: 'planet',
    metresPerUnit: 1,
    parent: system,
    position: vec3(-0.8 * AU_KM, 0, 0.6 * AU_KM),
    // Tilted, so that crossing into this frame also exercises rotated axes.
    orientation: fromUnitVectors(quat(), vec3(1, 0, 0), normalize(vec3(), vec3(0.8, 0.5, -0.45))),
    enterRadius: SPHERE_RADIUS * 10,
    exitRadius: SPHERE_RADIUS * 15,
  });

  /** Metres from the 1 AU anchor, as system-frame kilometres: |(0.6, 0, 0.8)| = 1. */
  const nearAu = (x: number, y: number, z: number): Vec3d =>
    vec3(0.6 * AU_KM + x / KM, y / KM, 0.8 * AU_KM + z / KM);
  const cube = (id: string, size: number, color: number, position: Vec3d, frame = system) =>
    ({ id, shape: 'cube', frame, position, size, color }) satisfies TestObject;

  const objects: TestObject[] = [
    { id: 'light', shape: 'light', frame: system, position: vec3(), size: 5e8, color: 0xffe2b8 },
    cube('cube-1m-a', 1, 0xe0a458, nearAu(0, 0, 0)),
    cube('cube-1m-b', 1, 0x7fa8c9, nearAu(2.6, 0.4, -2)),
    cube('cube-1m-c', 1, 0xb9c4a7, nearAu(-3.2, 0.9, -5)),
    cube('cube-10m', 10, 0x7fa8c9, nearAu(26, 4, -60)),
    cube('cube-1km', 1e3, 0xb9c4a7, nearAu(-250, 380, -3_400)),
    cube('cube-100km', 1e5, 0x9b8fb5, nearAu(260_000, 60_000, -520_000)),
    {
      id: 'grid',
      shape: 'cube-grid',
      frame: system,
      position: nearAu(0, -4, -30),
      size: 1,
      color: 0x8c96a3,
    },
    { id: 'sphere', shape: 'sphere', frame: planet, position: vec3(), size: SPHERE_RADIUS, color: 0x6f8f9c },
    cube('surface-a', 1e4, 0xe0a458, vec3(SPHERE_RADIUS, 0, -7e4), planet),
    cube('surface-b', 1e4, 0x7fa8c9, vec3(SPHERE_RADIUS, 3e4, -1.1e5), planet),
    cube('surface-c', 1e4, 0xb9c4a7, vec3(SPHERE_RADIUS, -4e4, -1.6e5), planet),
  ];

  const site = (
    s: Omit<TestSite, 'facing'> & { lookAt: Vec3d; up: Vec3d },
  ): TestSite => {
    const { lookAt, up, ...rest } = s;
    return { ...rest, facing: lookRotation(quat(), s.start, lookAt, up) };
  };

  const sites: TestSite[] = [
    site({
      id: 'au',
      name: '1 AU site',
      description: '1 m to 100 km cubes, 149.6 million km from the system origin',
      frame: system,
      focus: nearAu(0, 0, 0),
      start: nearAu(0.8, 1.2, 7),
      lookAt: nearAu(0, 0.6, -10),
      up: vec3(0, 1, 0),
      logSpeed: 0,
    }),
    site({
      id: 'sphere',
      name: 'Test sphere',
      description: '6,000 km radius, with 10 km blocks at the surface',
      frame: planet,
      focus: vec3(SPHERE_RADIUS, 0, -7e4),
      start: vec3(SPHERE_RADIUS + 3e4, 0, 0),
      lookAt: vec3(SPHERE_RADIUS, 0, -1.2e5),
      up: vec3(1, 0, 0),
      logSpeed: 4,
    }),
    site({
      id: 'light',
      name: 'Central light',
      description: '500,000 km radius, at the system origin',
      frame: system,
      focus: vec3(),
      start: vec3(0, 1e6, 4e6),
      lookAt: vec3(),
      up: vec3(0, 1, 0),
      logSpeed: 8.5,
    }),
  ];

  return { universe, galaxy, system, planet, objects, sites };
}

export type TestSceneData = ReturnType<typeof createTestScene>;
