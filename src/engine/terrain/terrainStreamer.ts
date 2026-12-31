import type { Generate } from '../streaming/generator';
import { patchId, type PatchKey } from './cubeSphere';
import type { Ground } from './ground';
import type { PatchData } from './patch';
import { choosePatches, type Drawn, type Eye, type PatchNode } from './quadtree';

export interface TerrainDetail {
  /** A patch splits when closer than this many times its side. */
  reach: number;
  /** Patches kept in memory. */
  keep: number;
  /** New patches shown per update, so uploads do not cause a stutter. */
  perUpdate: number;
  /** Patches made at the same time. */
  parallel: number;
}

/** Squares along each side of a patch. */
export const CELLS = 32;
/** Side of the smallest square, in metres. */
const FINEST = 1.3;
const FAILURES = 3;

export const maxLevelOf = (radius: number): number =>
  Math.max(1, Math.min(20, Math.round(Math.log2((radius * Math.PI) / 2 / CELLS / FINEST))));

/** Keeps the right patches of one world loaded and says which to draw. */
export class TerrainStreamer {
  readonly ground: Ground;
  drawn: Drawn[] = [];
  /** Called when a patch is thrown away. */
  onDrop: (node: PatchNode) => void = () => {};
  /** Scales `reach` down when drawing is slow. */
  quality = 1;
  readonly detail: TerrainDetail;
  private readonly nodes = new Map<number, PatchNode>();
  private readonly busy = new Set<number>();
  private readonly arrived: PatchData[] = [];
  private readonly generate: Generate;
  private readonly maxLevel: number;
  private readonly innerRadius: number;
  private now = 0;
  private failures = 0;
  private left = 0;
  private closed = false;

  constructor(ground: Ground, generate: Generate, detail: TerrainDetail) {
    this.ground = ground;
    this.generate = generate;
    this.detail = detail;
    const { radii, radius } = ground.world.spec;
    this.maxLevel = maxLevelOf(radius);
    this.innerRadius = Math.min(...radii) * 0.995;
  }

  get loaded(): number {
    return this.nodes.size;
  }

  /** Patches still needed for full detail. */
  get waiting(): number {
    return this.left;
  }

  get ready(): boolean {
    return this.drawn.length > 0;
  }

  /** `limit` keeps detail low while the ground spins too fast to follow. */
  update(eye: Eye, seconds: number, limit = Infinity): void {
    if (!this.ground.field) return;
    this.now++;
    for (const data of this.arrived.splice(0, this.detail.perUpdate)) this.add(data);
    const choice = choosePatches(this.nodes, eye, {
      reach: this.detail.reach * this.quality,
      maxLevel: Math.min(limit, this.maxLevel),
      innerRadius: this.innerRadius,
      now: this.now,
    });
    this.drawn = choice.drawn;
    for (const { node } of choice.drawn) node.age += seconds;
    this.left = choice.wanted.length;
    for (const { key } of choice.wanted) {
      if (this.busy.size >= this.detail.parallel) break;
      this.request(key);
    }
    this.trim();
  }

  /** Side of the squares drawn right below a point, in metres. Large while detail is loading. */
  cellBelow(eye: Eye): number {
    let best = Infinity;
    let cell = 0;
    for (const { node } of this.drawn) {
      const { center: c, reach } = node.data;
      const p = eye.position;
      const d = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) - reach;
      if (d < best) [best, cell] = [d, node.side / CELLS];
    }
    return cell;
  }

  close(): void {
    this.closed = true;
    for (const node of this.nodes.values()) this.onDrop(node);
    this.nodes.clear();
    this.drawn = [];
    this.arrived.length = 0;
  }

  private request(key: PatchKey): void {
    const id = patchId(key);
    if (this.busy.has(id)) return;
    this.busy.add(id);
    this.generate({ type: 'patch', spec: this.ground.world.spec, key, cells: CELLS }).then(
      (data) => {
        if (!this.closed) this.arrived.push(data);
      },
      (error: unknown) => {
        this.busy.delete(id);
        if (this.closed || ++this.failures < FAILURES || this.ground.state === 'failed') return;
        this.close();
        this.ground.fail(error);
      },
    );
  }

  private add(data: PatchData): void {
    const id = patchId(data.key);
    this.busy.delete(id);
    const side = (this.ground.world.spec.radius * Math.PI) / 2 / 2 ** data.key.level;
    this.nodes.set(id, { id, data, side, used: this.now, age: 0 });
  }

  private trim(): void {
    if (this.nodes.size <= this.detail.keep) return;
    const spare = [...this.nodes.values()].filter((n) => n.used < this.now);
    // Parents are looked at whenever their children are, so the deepest go first on a tie.
    spare.sort((a, b) => a.used - b.used || b.data.key.level - a.data.key.level);
    for (const node of spare.slice(0, this.nodes.size - this.detail.keep)) {
      this.nodes.delete(node.id);
      this.onDrop(node);
    }
  }
}
