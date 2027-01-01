import type { Vec3d } from '../core/vec3d';
import { galaxiesAround, type GalaxyEntry } from '../procgen/galaxyField';
import { drawClouds, drawGalaxyMap } from '../procgen/galaxyMap';
import { GalaxyModel } from '../procgen/galaxyModel';
import type { GalaxySpec } from '../procgen/galaxySpec';
import { StarCells, type BandStars } from '../procgen/starCells';
import type { PatchKey } from '../terrain/cubeSphere';
import { drawGlobe } from '../terrain/globe';
import { decodeGrid, HeightField, HeightGrid, type GridData } from '../terrain/heightField';
import { buildPatch, patchBuffers, type PatchData } from '../terrain/patch';
import { run, type Run, type Track } from '../sim/nbody';
import type { GridId, SurfaceSpec } from '../terrain/surface';

/** Work that may run in a background thread. Requests and answers are plain data. */
export type Request =
  | { type: 'stars'; spec: GalaxySpec; band: number; at: Vec3d; limit: number }
  | { type: 'map'; spec: GalaxySpec }
  | { type: 'clouds'; seed: number }
  | { type: 'galaxies'; seed: number; at: Vec3d }
  /** Real heights. Every thread that makes patches needs them first. */
  | { type: 'grid'; id: GridId; planes: Uint8Array<ArrayBuffer> }
  | { type: 'patch'; spec: SurfaceSpec; key: PatchKey; cells: number }
  | { type: 'globe'; spec: SurfaceSpec; width: number }
  /** The next stretch of the sandbox's orbits. */
  | { type: 'orbits'; run: Run };

export interface Answers {
  stars: BandStars;
  map: Uint8Array<ArrayBuffer>;
  clouds: Uint8Array<ArrayBuffer>;
  galaxies: GalaxyEntry[];
  grid: GridData;
  patch: PatchData;
  globe: Uint8Array<ArrayBuffer>;
  orbits: Track;
}

/** Sends a request and later gets its answer. */
export type Generate = <T extends Request['type']>(request: Extract<Request, { type: T }>) => Promise<Answers[T]>;

/** Does the work. Keeps recent galaxies, so nearby requests reuse their cells. */
export class Generator {
  private readonly cells = new Map<string, StarCells>();
  private grid: { id: GridId; grid: HeightGrid } | null = null;
  private field: HeightField | null = null;

  run(request: Request): Answers[Request['type']] {
    switch (request.type) {
      case 'stars':
        return this.cellsOf(request.spec).around(request.band, request.at, request.limit);
      case 'map':
        return drawGalaxyMap(new GalaxyModel(request.spec)).disc;
      case 'clouds':
        return drawClouds(request.seed);
      case 'galaxies':
        return galaxiesAround(request.seed, request.at);
      case 'grid': {
        const data = decodeGrid(request.id, request.planes);
        this.grid = { id: request.id, grid: new HeightGrid(request.id, data) };
        this.field = null;
        // This thread keeps its own copy.
        return { heights: data.heights.slice(), rough: data.rough.slice() };
      }
      case 'patch':
        return buildPatch(this.fieldOf(request.spec), request.key, request.cells);
      case 'globe':
        return drawGlobe(request.spec, request.width);
      case 'orbits':
        return run(request.run);
    }
  }

  private fieldOf(spec: SurfaceSpec): HeightField {
    if (this.field?.spec.key === spec.key && this.field.spec.seed === spec.seed) return this.field;
    const grid = spec.grid && this.grid?.id === spec.grid ? this.grid.grid : null;
    this.field = new HeightField(spec, grid);
    return this.field;
  }

  private cellsOf(spec: GalaxySpec): StarCells {
    const key = `${spec.key}/${spec.seed}`;
    let cells = this.cells.get(key);
    if (!cells) {
      // Two galaxies at most: the one being left and the one being entered.
      if (this.cells.size > 1) this.cells.delete(this.cells.keys().next().value!);
      cells = new StarCells(new GalaxyModel(spec));
      this.cells.set(key, cells);
    }
    return cells;
  }
}

/** Runs everything on the spot. For tests, and where background threads are not available. */
export function inlineGenerate(): Generate {
  const generator = new Generator();
  return (request) => Promise.resolve(generator.run(request) as never);
}

/** The large arrays inside an answer, which can be handed over instead of copied. */
export function buffersOf(answer: Answers[Request['type']]): ArrayBuffer[] {
  if (ArrayBuffer.isView(answer)) return [answer.buffer];
  if (Array.isArray(answer)) return [];
  if ('hit' in answer) return [answer.states.buffer];
  if ('rough' in answer) return [answer.heights.buffer, answer.rough.buffer];
  if ('morph' in answer) return patchBuffers(answer);
  return [answer.positions, answer.magnitude, answer.colorIndex, answer.ids, answer.cells].map((a) => a.buffer);
}
