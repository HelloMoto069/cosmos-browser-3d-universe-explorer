import { Frame } from '../core/frames';
import { normalize, set, vec3, type Vec3d } from '../core/vec3d';
import type { Quatd } from '../core/quatd';
import { HeightField, HeightGrid } from './heightField';
import type { GridId, World } from './surface';
import type { Generate } from '../streaming/generator';

/** Fetches a file of real heights, decompressed. */
export type LoadHeights = (id: GridId) => Promise<Uint8Array<ArrayBuffer>>;

/** Nothing gets closer to the ground than this, in metres. */
export const HOVER = 2;
/** Within this many radii the camera turns with the ground. */
const FRAME_ENTER = 1.06;
const FRAME_EXIT = 1.09;

/** What the ground needs to know of a planet or moon. */
export interface Host {
  readonly id: string;
  readonly name: string;
  readonly frame: Frame;
  readonly position: Vec3d;
  readonly orientation: Quatd;
  readonly radius: number;
}

/**
 * The surface of one world. Heights are loaded when the camera comes near and dropped when it
 * leaves. Until then, and if loading fails, the world is a smooth ball.
 */
export class Ground {
  readonly host: Host;
  readonly world: World;
  /** Turns with the world. The camera rides in it close to the ground. */
  readonly frame: Frame;
  field: HeightField | null = null;
  state: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private readonly probe = vec3();
  private loads = 0;

  constructor(host: Host, world: World) {
    this.host = host;
    this.world = world;
    const old = host.frame.children.find((c) => c.kind === 'ground');
    this.frame =
      old ??
      new Frame({
        id: `${host.id}/ground`,
        name: world.ground === 'none' ? `${host.name} air` : `${host.name} surface`,
        kind: 'ground',
        metresPerUnit: 1,
        parent: host.frame,
        orientation: host.orientation,
        enterRadius: host.radius * FRAME_ENTER,
        exitRadius: host.radius * FRAME_EXIT,
      });
  }

  get solid(): boolean {
    return this.world.ground !== 'none';
  }

  async load(generate: Generate, loadHeights: LoadHeights): Promise<void> {
    if (this.state !== 'idle') return;
    const { spec } = this.world;
    this.state = 'loading';
    const load = ++this.loads;
    try {
      let grid: HeightGrid | null = null;
      if (spec.grid) {
        const planes = await loadHeights(spec.grid);
        if (load !== this.loads) return;
        grid = new HeightGrid(spec.grid, await generate({ type: 'grid', id: spec.grid, planes }));
      }
      if (load !== this.loads) return;
      this.field = new HeightField(spec, grid);
      this.state = 'ready';
    } catch (error) {
      if (load === this.loads) this.fail(error);
    }
  }

  fail(error: unknown): void {
    console.warn(`No terrain for ${this.host.name}:`, error);
    this.field = null;
    this.state = 'failed';
  }

  unload(): void {
    this.loads++;
    this.field = null;
    this.state = 'idle';
  }

  /** Unit direction, in the sense used by the height field, of the ground straight below `p`. */
  below(out: Vec3d, p: Vec3d, height = 0): Vec3d {
    const [a, b, c] = this.world.spec.radii;
    return normalize(out, set(out, p.x / (a + height), p.y / (b + height), p.z / (c + height)));
  }

  /**
   * Distance from the centre to the ground, or to the water above it, straight below `p`. While
   * the heights are loading this is the highest it could be.
   */
  radiusBelow(p: Vec3d): number {
    const { spec, ground } = this.world;
    let h = 0;
    const d = this.below(this.probe, p);
    if (this.field) {
      h = this.field.surface(d.x, d.y, d.z);
      this.below(d, p, h);
      h = this.field.surface(d.x, d.y, d.z);
    } else if (this.solid && this.state !== 'failed') h = spec.top;
    // A giant has no ground. Descent ends deep in its haze.
    else if (ground === 'none') h = this.world.air!.rayleighHeight * 0.25;
    const [a, b, c] = spec.radii;
    return Math.hypot(d.x * (a + h), d.y * (b + h), d.z * (c + h));
  }

  /** Point on the ground in a direction, metres from the centre along the world's axes. */
  point(out: Vec3d, d: Vec3d, above = 0): Vec3d {
    const h = (this.field?.surface(d.x, d.y, d.z) ?? 0) + above;
    const [a, b, c] = this.world.spec.radii;
    return set(out, d.x * (a + h), d.y * (b + h), d.z * (c + h));
  }
}
