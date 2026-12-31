import { beforeAll, describe, expect, it } from 'vitest';
import { addScaled, distance, normalize, scale, set, vec3, type Vec3d } from '../../src/engine/core/vec3d';
import { childKeys, choosePatches, type PatchNode } from '../../src/engine/terrain/quadtree';
import { direction, locate, neighbour, patchId, type PatchKey } from '../../src/engine/terrain/cubeSphere';
import { decodeGrid, HeightField, HeightGrid } from '../../src/engine/terrain/heightField';
import { buildPatch, edgeVertex, type PatchData } from '../../src/engine/terrain/patch';
import { bodyWorld, isGridId, planetWorld } from '../../src/engine/terrain/surface';
import { SolarSystem } from '../../src/engine/solarSystem';
import { fileHeights } from '../fixtures/heights';

const DEG = Math.PI / 180;
/** Unit direction for a latitude and longitude east, in degrees. */
const place = (latitude: number, longitude: number): Vec3d => {
  const [a, b] = [latitude * DEG, longitude * DEG];
  return vec3(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b));
};

const solar = new SolarSystem();
const fields: Record<string, HeightField> = {};
beforeAll(async () => {
  for (const id of ['earth', 'moon', 'mars', 'mercury', 'callisto', 'phobos']) {
    const { spec } = bodyWorld(solar.body(id), 1)!;
    const grid = isGridId(id) ? new HeightGrid(id, decodeGrid(id, await fileHeights(id))) : null;
    fields[id] = new HeightField(spec, grid);
  }
});

const vertex = (p: PatchData, i: number): Vec3d =>
  vec3(p.center.x + p.positions[i * 3]!, p.center.y + p.positions[i * 3 + 1]!, p.center.z + p.positions[i * 3 + 2]!);
const edge = (p: PatchData, e: number): Vec3d[] => Array.from({ length: p.cells + 1 }, (_, i) => vertex(p, edgeVertex(p.cells, e, i)));

describe('cube-sphere', () => {
  it('finds the neighbour across every edge, both ways', () => {
    for (let face = 0; face < 6; face++)
      for (const [x, y] of [[0, 0], [3, 0], [0, 3], [3, 3], [1, 2], [0, 1], [3, 2]] as const)
        for (let e = 0; e < 4; e++) {
          const key = { face, level: 2, x, y };
          const other = neighbour(key, e);
          expect([0, 1, 2, 3].some((k) => patchId(neighbour(other, k)) === patchId(key))).toBe(true);
        }
  });

  it('locates its own directions', () => {
    for (let face = 0; face < 6; face++) {
      const found = locate(direction(vec3(), face, 0.3, -0.7));
      expect(found.face).toBe(face);
      expect(found.a).toBeCloseTo(0.3, 12);
      expect(found.b).toBeCloseTo(-0.7, 12);
    }
  });
});

describe('patches', () => {
  const keys: PatchKey[] = [];
  for (let face = 0; face < 6; face++) for (const [x, y] of [[0, 0], [3, 3], [0, 2], [2, 0], [3, 1], [1, 3]] as const) keys.push({ face, level: 2, x, y });

  it('share exactly the same edge with every neighbour, across cube edges too', () => {
    const field = fields.moon!;
    for (const key of keys) {
      const mine = buildPatch(field, key, 8);
      for (let e = 0; e < 4; e++) {
        const other = buildPatch(field, neighbour(key, e), 8);
        const theirs = [0, 1, 2, 3].flatMap((k) => edge(other, k));
        for (const p of edge(mine, e)) expect(Math.min(...theirs.map((q) => distance(p, q)))).toBeLessThan(0.3);
      }
    }
  });

  it('turn into the shape of the coarser level at the edge', () => {
    const field = fields.earth!;
    const parent = { face: 4, level: 5, x: 11, y: 20 };
    const coarse = buildPatch(field, parent, 32);
    for (const key of childKeys(parent)) {
      const p = buildPatch(field, key, 32);
      const [ox, oy] = [(key.x & 1) * 16, (key.y & 1) * 16];
      for (let j = 0; j <= 32; j++)
        for (let i = 0; i <= 32; i++) {
          const at = j * 33 + i;
          const v = vertex(p, at);
          const k = p.morphUnit / 32767;
          set(v, v.x + p.morph[at * 4]! * k, v.y + p.morph[at * 4 + 1]! * k, v.z + p.morph[at * 4 + 2]! * k);
          const [ci, cj] = [ox + (i >> 1), oy + (j >> 1)];
          const a = vertex(coarse, cj * 33 + ci);
          const b = vertex(coarse, (cj + (j & 1)) * 33 + ci + (i & 1));
          expect(distance(v, scale(vec3(), addScaled(vec3(), a, b, 1), 0.5))).toBeLessThan(0.3);
        }
    }
  });

  it('match the height used for collision', () => {
    const field = fields.mars!;
    const { radii } = field.spec;
    const p = buildPatch(field, { face: 1, level: 12, x: 700, y: 1500 }, 16);
    const { a, b } = { a: (700 / 4096) * 2 - 1, b: (1500 / 4096) * 2 - 1 };
    const d = direction(vec3(), 1, a, b);
    const h = field.surface(d.x, d.y, d.z);
    expect(distance(vertex(p, 0), vec3(d.x * (radii[0] + h), d.y * (radii[1] + h), d.z * (radii[2] + h)))).toBeLessThan(0.01);
  });
});

it('places the finest ground to well under a twentieth of a pixel', () => {
  const field = fields.earth!;
  const { radii } = field.spec;
  const key = { face: 0, level: 18, x: 150_000, y: 90_000 };
  const p = buildPatch(field, key, 32);
  for (let i = 0; i <= 32; i++) {
    const n = 2 ** 18;
    const d = direction(vec3(), 0, ((key.x + i / 32) * 2) / n - 1, (key.y * 2) / n - 1);
    const h = field.surface(d.x, d.y, d.z);
    const error = distance(vertex(p, i), vec3(d.x * (radii[0] + h), d.y * (radii[1] + h), d.z * (radii[2] + h)));
    // Seen from 2 m, the closest the camera gets, with 900 pixels per unit of tan(angle).
    expect((error / 2) * 900).toBeLessThan(0.05);
  }
});

describe('choosing patches', () => {
  /** Patches without real shapes: a smooth ball is enough to test the choice. */
  const R = 1e6;
  const fake = (key: PatchKey): PatchNode => {
    const n = 2 ** key.level;
    const side = (R * Math.PI) / 2 / n;
    const center = scale(vec3(), direction(vec3(), key.face, (2 * key.x + 1) / n - 1, (2 * key.y + 1) / n - 1), R);
    return { id: patchId(key), side, used: 0, age: 1, data: { key, center, reach: side * 0.75, low: 0, high: 0, cells: 32 } as PatchData };
  };

  it('never puts a patch next to one two levels coarser, however patches arrive', () => {
    const nodes = new Map<number, PatchNode>();
    const at = scale(vec3(), normalize(vec3(), vec3(0.7, 0.71, 0.02)), R * 1.001);
    let deepest = 0;
    let seed = 7;
    for (let round = 0; round < 400; round++) {
      const { drawn, wanted } = choosePatches(nodes, { position: at, forward: vec3(0, 0, 1) }, { reach: 2.5, maxLevel: 12, innerRadius: R * 0.995, now: round });
      const levels = new Map(drawn.map((d) => [d.node.id, d]));
      for (const { node, edges } of drawn) {
        deepest = Math.max(deepest, node.data.key.level);
        for (let e = 0; e < 4; e++) {
          let k = neighbour(node.data.key, e);
          let up = 0;
          while (!levels.has(patchId(k)) && k.level > 0) {
            k = { face: k.face, level: k.level - 1, x: k.x >> 1, y: k.y >> 1 };
            up++;
          }
          if (!levels.has(patchId(k))) continue;
          expect(up).toBeLessThan(2);
          if (up === 1) expect(edges[e]).toBe(1);
        }
      }
      if (wanted.length === 0) break;
      // They arrive a few at a time, in a jumbled order.
      for (let i = 0; i < 12; i++) {
        seed = (seed * 48271) % 2147483647;
        const { key } = wanted[seed % wanted.length]!;
        nodes.set(patchId(key), fake(key));
      }
    }
    expect(deepest).toBe(12);
  });
});

describe('real heights', () => {
  const at = (id: string, latitude: number, longitude: number) => {
    const d = place(latitude, longitude);
    return fields[id]!.height(d.x, d.y, d.z);
  };
  it('puts known places where they are', () => {
    expect(at('earth', 27.99, 86.93)).toBeGreaterThan(4500);
    expect(at('earth', 11.37, 142.59)).toBeLessThan(-8000);
    expect(at('earth', -3, -60)).toBeLessThan(300);
    expect(at('earth', 0, -140)).toBeLessThan(-3000);
    expect(at('mars', 18.65, -133.8)).toBeGreaterThan(17_000);
    expect(at('mars', -42.4, 70.5)).toBeLessThan(-5000);
    expect(at('moon', -53, -169)).toBeLessThan(-4000);
    expect(at('mercury', 30.5, 170.2)).toBeLessThan(500);
  });
  it('stays below the stated highest point', () => {
    for (const field of Object.values(fields)) {
      for (let i = 0; i < 4000; i++) {
        const y = 1 - (2 * i + 1) / 4000;
        const r = Math.sqrt(1 - y * y);
        expect(field.height(r * Math.cos(i * 2.4), y, r * Math.sin(i * 2.4))).toBeLessThan(field.spec.top);
      }
    }
  });
});

describe('made-up worlds', () => {
  it('have varied ground, seas of about the stated size and no wild heights', () => {
    const plan = (type: string, seed: number) =>
      planetWorld({ id: `p${seed}`, radius: 6.4e6, plan: { type, seed, mass: 1, radius: 1, temperature: type === 'lava' ? 1200 : 255 } } as never);
    for (let seed = 1; seed < 6; seed++) {
      const { spec, air } = plan('temperate', seed);
      expect(air).not.toBeNull();
      const field = new HeightField(spec, null);
      let above = 0;
      for (let i = 0; i < 3000; i++) {
        const y = 1 - (2 * i + 1) / 3000;
        const r = Math.sqrt(1 - y * y);
        const h = field.height(r * Math.cos(i * 2.4), y, r * Math.sin(i * 2.4));
        if (h > 0) above++;
        expect(h).toBeLessThan(spec.top);
      }
      expect(Math.abs(above / 3000 - spec.land)).toBeLessThan(0.25);
    }
  });
});
