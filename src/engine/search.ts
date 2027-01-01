import type { Engine } from './Engine';
import { MEGAPARSEC } from './core/units';
import { distance } from './core/vec3d';
import { galaxyId, galaxyName } from './deepSpace';
import type { Body } from './solarSystem';
import type { Special } from './special/specialObjects';
import { plain } from './stars/catalog';
import { starId } from './stars/starSystems';

export interface Found {
  id: string;
  name: string;
  /** What it is, in a few words. */
  kind: string;
  real: boolean;
}

/** Generated places close to the camera that can be found by name. */
const NEARBY_STARS = 60;

const KINDS = { blackHole: 'Black hole', pulsar: 'Pulsar', nebula: 'Nebula' } as const;

function bodyKind({ kind, parent, id }: Body, swapped: boolean): string {
  if (id === 'sun') return swapped ? 'In place of the Sun' : 'Star';
  return kind === 'moon' ? `Moon of ${parent!.name}` : 'Planet';
}

const specialKeys = ({ name, data }: Special): string[] =>
  [name, KINDS[data.kind], ...(data.kind === 'nebula' ? [data.catalogue, data.messier ?? ''] : []), ...(data.id === 'sagittarius-a' ? ['Sgr A'] : [])].map(plain);

/** 0 for the name itself, 1 for its start, 2 for the start of another word or name, 3 for anywhere. */
function rank(query: string, name: string, others: string[]): number {
  const n = plain(name);
  if (n === query || others.includes(query)) return 0;
  if (n.startsWith(query)) return 1;
  if (others.some((o) => o.startsWith(query)) || name.split(/[\s-]+/).some((w) => plain(w).startsWith(query))) return 2;
  return query.length > 2 && (n.includes(query) || others.some((o) => o.includes(query))) ? 3 : Infinity;
}

/**
 * Finds places by name, best match first: the Solar System, special objects, all real stars, and
 * whatever is generated near the camera.
 */
export function findPlaces(engine: Engine, query: string, limit = 24): Found[] {
  const q = plain(query);
  if (!q || !engine.solar) return [];
  const { solar, catalog, deep } = engine;
  const found: { place: Found; rank: number }[] = [];
  const add = (place: Found, others: string[] = []) => {
    const r = rank(q, place.name, others);
    if (r < Infinity) found.push({ place, rank: r });
  };
  for (const b of solar.bodies) add({ id: b.id, name: b.name, kind: bodyKind(b, solar.sandbox !== null), real: !(solar.sandbox && b.id === 'sun') });
  for (const s of engine.specials) add({ id: s.id, name: s.name, kind: KINDS[s.data.kind], real: true }, specialKeys(s));
  if (catalog) {
    for (const { index, name } of catalog.search(query, limit)) {
      if (index === 0) continue;
      const r = rank(q, name, []);
      // The catalogue also knows other names, such as Alpha Orionis.
      found.push({ place: { id: starId(index), name, kind: 'Star', real: true }, rank: Math.min(r, 2) });
    }
  }
  if (deep) {
    add({ id: galaxyId('mw'), name: 'Milky Way', kind: 'Our galaxy', real: true });
    // Codes such as "PS 4KD9QX" mean nothing until a few letters are typed.
    if (q.startsWith('p') && q.length > 1) {
      for (const n of deep.neighbours(engine.camera, NEARBY_STARS)) add({ id: n.id, name: deep.nameOf(n.id), kind: 'Star nearby', real: false });
      const home = { ...deep.relativeTo(engine.camera, engine.frames.universe, MEGAPARSEC) };
      for (const g of deep.field.toSorted((a, b) => distance(a.position, home) - distance(b.position, home))) {
        add({ id: galaxyId(g.key), name: galaxyName(g.seed), kind: 'Galaxy', real: false });
      }
    }
  }
  return found
    .toSorted((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((f) => f.place);
}
