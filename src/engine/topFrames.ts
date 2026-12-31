import { Frame } from './core/frames';
import { AU, KM, MEGAPARSEC, PARSEC } from './core/units';
import type { Vec3d } from './core/vec3d';

const AU_KM = AU / KM;

/** The universe, our galaxy and one star system. `position` is in parsecs from the galaxy's centre. */
export function createTopFrames(systemName: string, position: Vec3d) {
  const universe = new Frame({
    id: 'universe',
    name: 'Universe',
    kind: 'universe',
    metresPerUnit: MEGAPARSEC,
  });
  const galaxy = new Frame({
    id: 'galaxy',
    name: 'Milky Way',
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
    position,
    enterRadius: 20_000 * AU_KM,
    exitRadius: 30_000 * AU_KM,
  });
  return { universe, galaxy, system };
}

export type TopFrames = ReturnType<typeof createTopFrames>;
