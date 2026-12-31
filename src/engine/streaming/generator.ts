import type { Vec3d } from '../core/vec3d';
import { galaxiesAround, type GalaxyEntry } from '../procgen/galaxyField';
import { drawClouds, drawGalaxyMap } from '../procgen/galaxyMap';
import { GalaxyModel } from '../procgen/galaxyModel';
import type { GalaxySpec } from '../procgen/galaxySpec';
import { StarCells, type BandStars } from '../procgen/starCells';

/** Work that may run in a background thread. Requests and answers are plain data. */
export type Request =
  | { type: 'stars'; spec: GalaxySpec; band: number; at: Vec3d; limit: number }
  | { type: 'map'; spec: GalaxySpec }
  | { type: 'clouds'; seed: number }
  | { type: 'galaxies'; seed: number; at: Vec3d };

export interface Answers {
  stars: BandStars;
  map: Uint8Array<ArrayBuffer>;
  clouds: Uint8Array<ArrayBuffer>;
  galaxies: GalaxyEntry[];
}

/** Sends a request and later gets its answer. */
export type Generate = <T extends Request['type']>(request: Extract<Request, { type: T }>) => Promise<Answers[T]>;

/** Does the work. Keeps recent galaxies, so nearby requests reuse their cells. */
export class Generator {
  private readonly cells = new Map<string, StarCells>();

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
    }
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
  return [answer.positions, answer.magnitude, answer.colorIndex, answer.ids, answer.cells].map((a) => a.buffer);
}
