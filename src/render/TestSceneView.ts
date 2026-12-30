import {
  BoxGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Scene,
} from 'three';
import type { Engine } from '../engine/Engine';
import { relativeOrientation } from '../engine/core/frames';
import { quat } from '../engine/core/quatd';
import { normalize, sub, vec3, type Vec3d } from '../engine/core/vec3d';
import { GRID_COUNT, GRID_SPACING, type TestObject } from '../engine/testScene';
import type { ResourceTracker } from './ResourceTracker';
import { geometryBytes } from './geometryBytes';
import { gridFragment, gridVertex, lightFragment, lightVertex } from './shaders/grid.glsl';

interface Entry {
  object: TestObject;
  mesh: Mesh;
  material: ShaderMaterial;
}

export class TestSceneView {
  private readonly entries: Entry[];
  private readonly relative = vec3();
  private readonly light = vec3();
  private readonly toLight = vec3();
  private readonly orientation = quat();
  private readonly lightObject: TestObject;

  constructor(scene: Scene, objects: TestObject[], resources: ResourceTracker) {
    const own = <T extends BufferGeometry>(g: T): T => resources.add(g, geometryBytes(g));
    const cube = own(new BoxGeometry(1, 1, 1));
    const sphere = own(new SphereGeometry(1, 256, 128));
    const light = objects.find((o) => o.shape === 'light');
    if (!light) throw new Error('The test scene needs a light');
    this.lightObject = light;

    this.entries = objects.map((object) => {
      const isLight = object.shape === 'light';
      const round = isLight || object.shape === 'sphere';
      const material = resources.add(
        new ShaderMaterial({
          vertexShader: isLight ? lightVertex : gridVertex,
          fragmentShader: isLight ? lightFragment : gridFragment,
          uniforms: {
            uColor: { value: new Color(object.color) },
            uLightDir: { value: new Vector3(0, 1, 0) },
            uCells: { value: round ? new Vector2(360, 180) : new Vector2(4, 4) },
          },
        }),
      );
      let mesh: Mesh;
      if (object.shape === 'cube-grid') {
        const count = GRID_COUNT * GRID_COUNT;
        const grid = resources.add(new InstancedMesh(cube, material, count), count * 64);
        const matrix = new Matrix4();
        for (let i = 0; i < count; i++) {
          const x = (i % GRID_COUNT) - (GRID_COUNT - 1) / 2;
          const z = Math.floor(i / GRID_COUNT) - (GRID_COUNT - 1) / 2;
          grid.setMatrixAt(i, matrix.makeTranslation(x * GRID_SPACING, 0, z * GRID_SPACING));
        }
        mesh = grid;
      } else {
        mesh = new Mesh(round ? sphere : cube, material);
      }
      mesh.scale.setScalar(object.size);
      scene.add(mesh);
      return { object, mesh, material };
    });
  }

  update(engine: Engine): void {
    const cameraFrame = engine.camera.frame;
    engine.relative(this.light, this.lightObject.frame, this.lightObject.position);
    for (const { object, mesh, material } of this.entries) {
      const p = engine.relative(this.relative, object.frame, object.position);
      mesh.position.set(p.x, p.y, p.z);
      const q = relativeOrientation(this.orientation, object.frame, cameraFrame);
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
      this.setLight(material, p);
    }
  }

  private setLight(material: ShaderMaterial, p: Vec3d): void {
    const l = normalize(this.toLight, sub(this.toLight, this.light, p));
    (material.uniforms.uLightDir!.value as Vector3).set(l.x, l.y, l.z);
  }
}
