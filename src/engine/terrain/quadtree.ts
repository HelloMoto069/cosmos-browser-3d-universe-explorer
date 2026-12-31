import type { Vec3d } from '../core/vec3d';
import { neighbour, patchId, type PatchKey } from './cubeSphere';
import type { PatchData } from './patch';

/** A loaded patch. Its children exist only once all four have loaded. */
export interface PatchNode {
  id: number;
  data: PatchData;
  /** Side of the patch in metres. */
  side: number;
  /** Update in which it was last looked at. */
  used: number;
  /** Seconds since it was first shown. */
  age: number;
}

/** A patch to draw. */
export interface Drawn {
  node: PatchNode;
  /** 0 is this patch's own shape, 1 the shape of the next coarser level. This is the least allowed. */
  floor: number;
  /** The same along each edge, so both sides agree. Below 0: exactly the patch's own shape. */
  edges: [number, number, number, number];
}

export interface Choice {
  drawn: Drawn[];
  /** Patches that would improve the picture, most useful first. */
  wanted: { key: PatchKey; score: number }[];
}

export interface Eye {
  /** Along the world's axes, metres from its centre. */
  position: Vec3d;
  forward: Vec3d;
}

/** Seconds a newly loaded patch takes to grow from its parent's shape. */
const GROW = 0.5;

export const childKeys = ({ face, level, x, y }: PatchKey): PatchKey[] =>
  [0, 1, 2, 3].map((i) => ({ face, level: level + 1, x: x * 2 + (i & 1), y: y * 2 + (i >> 1) }));

const parentId = (k: PatchKey): number => patchId({ face: k.face, level: k.level - 1, x: k.x >> 1, y: k.y >> 1 });

/**
 * Picks which patches to draw. A patch splits when the eye is closer than `reach` times its side,
 * its children have loaded, and no neighbour would end up two levels coarser.
 */
export function choosePatches(
  nodes: ReadonlyMap<number, PatchNode>,
  eye: Eye,
  options: { reach: number; maxLevel: number; innerRadius: number; now: number },
): Choice {
  const { reach, maxLevel, innerRadius, now } = options;
  const { position: p, forward: f } = eye;
  const away = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
  const toHorizon = Math.acos(Math.min(1, innerRadius / away));
  const wanted: Choice['wanted'] = [];
  const split = new Set<number>();
  const hidden = new Set<number>();
  const leaves: PatchNode[] = [];

  const view = (n: PatchNode) => {
    const { center: c, reach: r } = n.data;
    const [x, y, z] = [c.x - p.x, c.y - p.y, c.z - p.z];
    const range = Math.sqrt(x * x + y * y + z * z);
    const size = Math.sqrt(c.x * c.x + c.y * c.y + c.z * c.z);
    const angle = Math.acos(Math.min(1, Math.max(-1, (c.x * p.x + c.y * p.y + c.z * p.z) / (size * away))));
    const beyond = Math.acos(Math.min(1, innerRadius / Math.max(innerRadius, size + r * 0.02)));
    return {
      distance: Math.max(0, range - r),
      behindHorizon: angle > toHorizon + beyond + Math.asin(Math.min(1, r / size)) + 1e-4,
      ahead: range < r * 2 || (x * f.x + y * f.y + z * f.z) / range > 0.35,
    };
  };

  let level: PatchNode[] = [];
  for (let face = 0; face < 6; face++) {
    const key = { face, level: 0, x: 0, y: 0 };
    const node = nodes.get(patchId(key));
    if (node) level.push(node);
    else wanted.push({ key, score: 1e9 });
  }
  if (level.length < 6) return { drawn: [], wanted };

  while (level.length > 0) {
    const next: PatchNode[] = [];
    // Everything one level up is settled, so a missing neighbour is known to be coarser.
    const here = new Set(level.map((n) => n.id));
    const roomToSplit = (k: PatchKey): boolean => {
      for (let e = 0; e < 4; e++) {
        const other = neighbour(k, e);
        if (here.has(patchId(other))) continue;
        let o = other;
        while (o.level > 0) {
          const up = parentId(o);
          if (hidden.has(up)) break;
          o = { face: o.face, level: o.level - 1, x: o.x >> 1, y: o.y >> 1 };
        }
        if (o.level === 0) return false;
      }
      return true;
    };
    for (const node of level) {
      node.used = now;
      const { key } = node.data;
      const v = view(node);
      if (v.behindHorizon) {
        hidden.add(node.id);
        continue;
      }
      if (key.level < maxLevel && v.distance < reach * node.side) {
        const keys = childKeys(key);
        const children = keys.map((k) => nodes.get(patchId(k)));
        const score = (node.side / Math.max(v.distance, node.side * 0.05)) * (v.ahead ? 4 : 1);
        keys.forEach((k, i) => {
          const child = children[i];
          if (child) child.used = now;
          else wanted.push({ key: k, score });
        });
        if (children.every(Boolean) && roomToSplit(key)) {
          split.add(node.id);
          next.push(...(children as PatchNode[]));
          continue;
        }
      }
      leaves.push(node);
    }
    level = next;
  }

  const shown = new Map(leaves.map((n) => [n.id, n]));
  const drawn = leaves.map((node): Drawn => {
    const floor = growth(node);
    const { key } = node.data;
    const edges = [0, 1, 2, 3].map((e) => {
      const other = neighbour(key, e);
      const id = patchId(other);
      const same = shown.get(id);
      if (same) return Math.max(floor, growth(same));
      if (split.has(id)) return -1;
      return key.level > 0 && shown.has(parentId(other)) ? 1 : floor;
    });
    return { node, floor, edges: edges as Drawn['edges'] };
  });
  wanted.sort((a, b) => b.score - a.score);
  return { drawn, wanted };
}

const growth = (n: PatchNode): number => {
  if (n.data.key.level === 0) return 0;
  const t = Math.min(1, n.age / GROW);
  return 1 - t * t * (3 - 2 * t);
};
