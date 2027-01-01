/**
 * Integer-only hashing for procedural seeds. Uses Math.imul and shifts, which are exact on
 * every engine, unlike Math.sin and friends.
 */
export function mix32(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Order-sensitive hash of integers. Each value is reduced to its low 32 bits. */
export function hashInts(...values: number[]): number {
  let h = 0x9e3779b9;
  for (const v of values) {
    const k = Math.imul(v | 0, 0xcc9e2d51);
    h ^= Math.imul((k << 15) | (k >>> 17), 0x1b873593);
    h = (Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64) | 0;
  }
  return mix32(h ^ values.length);
}

export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return mix32(h);
}

/** Keeps independent random streams apart. Values are part of the saved-universe format. */
export const SeedPurpose = {
  TestStars: 1,
  Stars: 2,
  Planets: 3,
  Galaxies: 4,
  GalaxyShape: 5,
  Clouds: 6,
  Terrain: 7,
  Nebulae: 8,
} as const;

/** Raised whenever the same seed would give different content. */
export const GENERATOR_VERSION = 1;

export function objectSeed(
  universeSeed: number,
  sector: { x: number; y: number; z: number },
  index: number,
  purpose: number,
): number {
  return hashInts(universeSeed, sector.x, sector.y, sector.z, index, purpose);
}
