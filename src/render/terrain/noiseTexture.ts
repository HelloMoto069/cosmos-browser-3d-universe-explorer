import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { hashInts } from '../../engine/core/hash';

const SIZE = 256;

/** Smooth random values that repeat after `period` cells. */
function tiled(seed: number, x: number, y: number, period: number): number {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - ix, y - iy];
  const [u, v] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
  const at = (i: number, j: number) => hashInts(seed, (ix + i) % period, (iy + j) % period) / 2 ** 32;
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * u;
  const low = at(0, 1) + (at(1, 1) - at(0, 1)) * u;
  return top + (low - top) * v;
}

/** Fine bumps for ground, waves and clouds. Red and green: slope. Blue: height. Alpha: other bumps. */
export function noiseTexture(): DataTexture {
  const height = new Float32Array(SIZE * SIZE);
  const other = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      for (let o = 0, period = 4, a = 0.5; o < 6; o++, period *= 2, a *= 0.68) {
        height[y * SIZE + x]! += a * tiled(o, (x / SIZE) * period, (y / SIZE) * period, period);
        other[y * SIZE + x]! += a * tiled(o + 9, (x / SIZE) * period, (y / SIZE) * period, period);
      }
    }
  const data = new Uint8Array(SIZE * SIZE * 4);
  const at = (x: number, y: number) => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v * 255)));
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      data[i] = byte(0.5 + (at(x + 1, y) - at(x - 1, y)) * 2.2);
      data[i + 1] = byte(0.5 + (at(x, y + 1) - at(x, y - 1)) * 2.2);
      data[i + 2] = byte(at(x, y) / 1.42);
      data[i + 3] = byte(other[y * SIZE + x]! / 1.42);
    }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
