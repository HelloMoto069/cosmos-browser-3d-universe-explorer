/** Smooth random hills on a 3D grid. Exact arithmetic only, so every browser agrees. */
function corner(seed: number, x: number, y: number, z: number, fx: number, fy: number, fz: number): number {
  let h = seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  // One of the 12 edge directions of a cube (Perlin 2002).
  const g = (h >>> 27) & 15;
  const u = g < 8 ? fx : fy;
  const v = g < 4 ? fy : g === 12 || g === 14 ? fx : fz;
  return ((g & 1) === 0 ? u : -u) + ((g & 2) === 0 ? v : -v);
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** About -1 to 1, zero on average. */
export function noise3(seed: number, x: number, y: number, z: number): number {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [fx, fy, fz] = [x - ix, y - iy, z - iz];
  const [u, v, w] = [fade(fx), fade(fy), fade(fz)];
  const a = corner(seed, ix, iy, iz, fx, fy, fz);
  const b = corner(seed, ix + 1, iy, iz, fx - 1, fy, fz);
  const c = corner(seed, ix, iy + 1, iz, fx, fy - 1, fz);
  const d = corner(seed, ix + 1, iy + 1, iz, fx - 1, fy - 1, fz);
  const e = corner(seed, ix, iy, iz + 1, fx, fy, fz - 1);
  const f = corner(seed, ix + 1, iy, iz + 1, fx - 1, fy, fz - 1);
  const g = corner(seed, ix, iy + 1, iz + 1, fx, fy - 1, fz - 1);
  const h = corner(seed, ix + 1, iy + 1, iz + 1, fx - 1, fy - 1, fz - 1);
  const near = a + u * (b - a) + v * (c + u * (d - c) - (a + u * (b - a)));
  const far = e + u * (f - e) + v * (g + u * (h - g) - (e + u * (f - e)));
  return near + w * (far - near);
}

function cellHash(seed: number, x: number, y: number, z: number): number {
  let h = seed ^ Math.imul(x, 0x2f0b4c47) ^ Math.imul(y, 0x4c957f2d) ^ Math.imul(z, 0x6c8e9cf5);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Bowls with raised rims, scattered at one size. `share` of the cells hold one. Returns height in
 * units of the largest crater's radius, which is 0.3 of a cell.
 */
export function craters(seed: number, x: number, y: number, z: number, share: number): number {
  // A crater reaches less than half a cell, so the eight closest cells are enough.
  const [ix, iy, iz] = [Math.floor(x - 0.5), Math.floor(y - 0.5), Math.floor(z - 0.5)];
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const [cx, cy, cz] = [ix + (k & 1), iy + ((k >> 1) & 1), iz + (k >> 2)];
    const h = cellHash(seed, cx, cy, cz);
    if ((h & 1023) / 1024 >= share) continue;
    const dx = x - cx - 0.5 - (((h >>> 10) & 127) / 127 - 0.5) * 0.04;
    const dy = y - cy - 0.5 - (((h >>> 17) & 127) / 127 - 0.5) * 0.04;
    const dz = z - cz - 0.5 - (((h >>> 24) & 127) / 127 - 0.5) * 0.04;
    const size = 0.16 + 0.14 * (((h >>> 5) & 31) / 31);
    const r = Math.sqrt(dx * dx + dy * dy + dz * dz) / size;
    if (r >= 1.55) continue;
    // Depth about a fifth of the width, as for fresh simple craters.
    const shape = r < 1 ? 0.42 * r * r * (0.4 + 0.6 * r * r) - 0.34 : 0.08 * (1 - (r - 1) / 0.55) * (1 - (r - 1) / 0.55);
    sum += (shape * size) / 0.3;
  }
  return sum;
}
