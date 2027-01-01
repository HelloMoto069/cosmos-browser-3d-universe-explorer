import type { Vec3d } from '../core/vec3d';
import { blocks, byteLength, DECI, HEADER_BYTES, MAGIC, MILLI, NO_COLOR, PC_PER_YEAR, UNPLACED_DISTANCE, VERSION, type StarBlocks, type StarText } from './format';

export interface StarMatch {
  index: number;
  name: string;
}

/**
 * Years for which stars are taken to move in straight lines. Later on their paths round the galaxy
 * bend too much, and they would scatter, so they stop there.
 */
export const DRIFT_YEARS = 1_000_000;

/** The star catalogue in memory. Positions are parsecs from the Sun, along scene axes. */
export class StarCatalog {
  /** Parsecs moved since 2000 per stored step of velocity. */
  drift = 0;
  /** Stars with a real 3D position. The Sun is star 0. */
  readonly count: number;
  /** Naked-eye stars whose distance is unknown. They follow the others. */
  readonly unplaced: number;
  readonly text: StarText;
  readonly fields: StarBlocks;
  private readonly at: Vec3d = { x: 0, y: 0, z: 0 };
  private readonly searchable: { index: number; name: string; keys: string[] }[];

  constructor(buffer: ArrayBuffer, text: StarText) {
    const header = new Uint32Array(buffer, 0, HEADER_BYTES / 4);
    const [magic, version, count, unplaced] = header as unknown as [number, number, number, number];
    if (magic !== MAGIC || version !== VERSION) throw new Error('Not a star file this version can read');
    if (buffer.byteLength !== byteLength(count + unplaced)) throw new Error('The star file is incomplete');
    this.count = count;
    this.unplaced = unplaced;
    this.text = text;
    this.fields = blocks(buffer, count + unplaced);
    const named = new Set([...Object.keys(text.names), ...Object.keys(text.designations)].map(Number));
    this.searchable = [...named]
      .filter((i) => i !== 0)
      .toSorted((a, b) => a - b)
      .map((index) => ({
        index,
        name: this.name(index),
        keys: [text.names[index], text.designations[index]]
          .filter((k): k is string => Boolean(k))
          .flatMap((k) => [k, spellGreek(k)])
          .map(plain),
      }));
  }

  get total(): number {
    return this.count + this.unplaced;
  }

  /** Moves every star to where it is this many years after 2000. */
  setYears(years: number): void {
    this.drift = (Math.min(DRIFT_YEARS, Math.max(-DRIFT_YEARS, years)) * PC_PER_YEAR) / DECI;
  }

  /** Speed in km/s, and whether any of it is known to be along the line of sight, which often was not measured. */
  motion(index: number): { speed: number; approachKnown: boolean } {
    const { positions: p, velocity: v } = this.fields;
    const [i, j, k] = [index * 3, index * 3 + 1, index * 3 + 2];
    const along = (p[i]! * v[i]! + p[j]! * v[j]! + p[k]! * v[k]!) / Math.hypot(p[i]!, p[j]!, p[k]!);
    // Rounding alone can leave a step.
    return { speed: Math.hypot(v[i]!, v[j]!, v[k]!) / DECI, approachKnown: Math.abs(along) > 1 };
  }

  hasDistance(index: number): boolean {
    return index < this.count;
  }

  position(out: Vec3d, index: number): Vec3d {
    const { positions: p, velocity: v } = this.fields;
    // Only the direction of a star without a distance is known, and it is stored at 1 parsec.
    const t = this.hasDistance(index) ? this.drift : this.drift / UNPLACED_DISTANCE;
    out.x = p[index * 3]! + v[index * 3]! * t;
    out.y = p[index * 3 + 1]! + v[index * 3 + 1]! * t;
    out.z = p[index * 3 + 2]! + v[index * 3 + 2]! * t;
    return out;
  }

  /** Distance from the Sun in parsecs. */
  distance(index: number): number {
    const p = this.position(this.at, index);
    return Math.hypot(p.x, p.y, p.z);
  }

  /** Brightness at 10 parsecs. For a star without a distance, brightness from Earth. */
  magnitude(index: number): number {
    return this.fields.magnitude[index]! / MILLI;
  }

  colorIndex(index: number): number | null {
    const v = this.fields.colorIndex[index]!;
    return v === NO_COLOR ? null : v / MILLI;
  }

  spectralType(index: number): string {
    return this.text.spectralTypes[this.fields.spectral[index]!] ?? '';
  }

  hip(index: number): number {
    return this.fields.hip[index]!;
  }

  name(index: number): string {
    return this.text.names[index] ?? this.designation(index);
  }

  designation(index: number): string {
    return this.text.designations[index] ?? `HIP ${this.hip(index)}`;
  }

  /** The closest star to a point, in parsecs from the Sun. */
  nearest(p: Vec3d): { index: number; distance: number } {
    const { positions: a, velocity: v } = this.fields;
    const t = this.drift;
    let best = Infinity;
    let index = 0;
    for (let i = 0, k = 0; i < this.count; i++, k += 3) {
      const [dx, dy, dz] = [a[k]! + v[k]! * t - p.x, a[k + 1]! + v[k + 1]! * t - p.y, a[k + 2]! + v[k + 2]! * t - p.z];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) {
        best = d;
        index = i;
      }
    }
    return { index, distance: Math.sqrt(best) };
  }

  /** Stars within a distance of a star in the year 2000, itself included. */
  within(center: number, parsecs: number): number[] {
    const a = this.fields.positions;
    const [x, y, z] = [a[center * 3]!, a[center * 3 + 1]!, a[center * 3 + 2]!];
    const found: number[] = [];
    for (let i = 0, k = 0; i < this.count; i++, k += 3) {
      if (Math.hypot(a[k]! - x, a[k + 1]! - y, a[k + 2]! - z) < parsecs) found.push(i);
    }
    return found;
  }

  /** Name search. Names that start with the text come first, brighter stars before dimmer ones. */
  search(query: string, limit = 30): StarMatch[] {
    const q = plain(query);
    if (!q) return [];
    const hip = /^(?:hip)?(\d+)$/.exec(q)?.[1];
    const byNumber = hip ? this.fields.hip.indexOf(Number(hip)) : -1;
    const starts: StarMatch[] = [];
    const contains: StarMatch[] = [];
    for (const { index, name, keys } of this.searchable) {
      if (index === byNumber) continue;
      if (keys.some((k) => k.startsWith(q))) starts.push({ index, name });
      else if (q.length > 2 && keys.some((k) => k.includes(q))) contains.push({ index, name });
    }
    const first = byNumber > 0 ? [{ index: byNumber, name: this.name(byNumber) }] : [];
    return [...first, ...starts, ...contains].slice(0, limit);
  }
}

const GREEK_NAMES: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta',
  ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', ο: 'omicron', π: 'pi', ρ: 'rho',
  σ: 'sigma', τ: 'tau', υ: 'upsilon', φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
};
const spellGreek = (text: string): string => text.replace(/[α-ω]/g, (c) => GREEK_NAMES[c] ?? c);

/** Lower case, without accents, spaces or punctuation. */
export const plain = (text: string): string =>
  text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9α-ω]/g, '');
