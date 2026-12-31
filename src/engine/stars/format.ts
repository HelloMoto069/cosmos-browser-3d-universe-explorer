/**
 * Layout of public/data/stars.bin, little-endian. Shared by the build script and the app.
 *   header  8 x uint32: magic, version, star count, count without distance, 4 spare
 *   then one block per field, each holding every star, brightest from Earth first.
 * Stars without a known distance follow the others in every block. Their position is a direction.
 */
export const MAGIC = 0x52545343; // "CSTR"
export const VERSION = 2;
export const HEADER_BYTES = 32;
/** Marks a missing colour index. */
export const NO_COLOR = -32768;
/** Magnitudes and colour indexes are stored in thousandths. */
export const MILLI = 1000;

/** Velocities are stored in tenths of a kilometre per second. */
export const DECI = 10;
/** Parsecs a star covers in a year at 1 km/s. */
export const PC_PER_YEAR = (365.25 * 86_400) / 3.085_677_581_491_367e13;
/** Where stars of unknown distance are drawn, in parsecs. Only their direction means anything. */
export const UNPLACED_DISTANCE = 1000;

export interface StarBlocks {
  /** Parsecs from the Sun, along scene axes. */
  positions: Float32Array<ArrayBuffer>;
  /** Hipparcos number, or 0. */
  hip: Uint32Array<ArrayBuffer>;
  /** Absolute magnitude. For stars without a distance, apparent magnitude. */
  magnitude: Int16Array<ArrayBuffer>;
  colorIndex: Int16Array<ArrayBuffer>;
  /** Index into the list of spectral types. */
  spectral: Uint16Array<ArrayBuffer>;
  /** Relative to the Sun, along scene axes. For stars without a distance, as if at UNPLACED_DISTANCE. */
  velocity: Int16Array<ArrayBuffer>;
}

/** Views onto a buffer. Fields go from widest to narrowest, so all stay aligned. */
export function blocks(buffer: ArrayBuffer, count: number): StarBlocks {
  let at = HEADER_BYTES;
  const next = (bytes: number) => {
    const start = at;
    at += bytes * count;
    return start;
  };
  return {
    positions: new Float32Array(buffer, next(12), count * 3),
    hip: new Uint32Array(buffer, next(4), count),
    magnitude: new Int16Array(buffer, next(2), count),
    colorIndex: new Int16Array(buffer, next(2), count),
    spectral: new Uint16Array(buffer, next(2), count),
    velocity: new Int16Array(buffer, next(6), count * 3),
  };
}

export const byteLength = (count: number): number => HEADER_BYTES + count * 28;

/** Contents of public/data/star-names.json. Star numbers count from the start of the binary. */
export interface StarText {
  spectralTypes: string[];
  /** Proper names, such as "Sirius". */
  names: Record<string, string>;
  /** Other names, such as "α Ori", or a catalogue number for stars without a Hipparcos number. */
  designations: Record<string, string>;
  constellations: { name: string; lines: number[][] }[];
}
