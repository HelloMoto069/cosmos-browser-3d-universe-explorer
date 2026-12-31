import { dcos, dsin } from '../core/dmath';
import { HeightField } from './heightField';
import type { SurfaceSpec } from './surface';

/** Heights in a globe picture run from -1 to 1 times this. */
export const globeSpan = (s: SurfaceSpec): number => 1.1 * s.continents + 0.9 * s.mountains + s.hills;

/**
 * A whole generated world as one picture, for the view from afar: longitude -180 to 180, south
 * first as graphics cards expect. Red is height with sea level at 128, green temperature, blue
 * wetness, alpha the steepness.
 */
export function drawGlobe(spec: SurfaceSpec, width: number): Uint8Array<ArrayBuffer> {
  const field = new HeightField(spec, null);
  const rows = width / 2;
  const out = new Uint8Array(width * rows * 4);
  const skip = (Math.PI * 2 * spec.radius) / width / 1.5;
  const span = globeSpan(spec);
  const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
  for (let j = 0, k = 0; j < rows; j++) {
    const latitude = ((j + 0.5) / rows - 0.5) * Math.PI;
    const [y, flat] = [dsin(latitude), dcos(latitude)];
    let before = 0;
    for (let i = 0; i < width; i++, k += 4) {
      const longitude = ((i + 0.5) / width - 0.5) * Math.PI * 2;
      const [x, z] = [flat * dcos(longitude), -flat * dsin(longitude)];
      const h = field.height(x, y, z, skip) - (spec.sea ?? 0);
      const [warm, wet] = field.climate(x, y, z, h);
      out[k] = byte(128 + (h / span) * 127);
      out[k + 1] = byte(((warm - 100) / 400) * 255);
      out[k + 2] = byte(wet * 255);
      out[k + 3] = i ? byte((Math.abs(h - before) / span) * 1200) : 0;
      before = h;
    }
  }
  return out;
}
