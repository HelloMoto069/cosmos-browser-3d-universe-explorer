import { Frame } from './core/frames';
import { AU, KM, MEGAPARSEC, PARSEC } from './core/units';
import { vec3 } from './core/vec3d';

const AU_KM = AU / KM;

/** The universe, one galaxy and one star system. Phases 3 and 4 give the outer two real content. */
export function createTopFrames(systemName: string) {
  const universe = new Frame({
    id: 'universe',
    name: 'Universe',
    kind: 'universe',
    metresPerUnit: MEGAPARSEC,
  });
  const galaxy = new Frame({
    id: 'galaxy',
    name: 'Galaxy',
    kind: 'galaxy',
    metresPerUnit: PARSEC,
    parent: universe,
    enterRadius: 40_000,
    exitRadius: 50_000,
  });
  const system = new Frame({
    id: 'system',
    name: systemName,
    kind: 'system',
    metresPerUnit: KM,
    parent: galaxy,
    // Placeholder place in the galaxy until Phase 4.
    position: vec3(8000, 0, 0),
    enterRadius: 20_000 * AU_KM,
    exitRadius: 30_000 * AU_KM,
  });
  return { universe, galaxy, system };
}

export type TopFrames = ReturnType<typeof createTopFrames>;
