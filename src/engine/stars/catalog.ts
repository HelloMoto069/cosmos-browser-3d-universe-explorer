import type { Vec3d } from '../core/vec3d';
import { blocks, byteLength, HEADER_BYTES, MAGIC, MILLI, NO_COLOR, VERSION, type StarBlocks, type StarText } from './format';

export interface StarMatch {
  index: number;
  name: string;
}

/** The star catalogue in memory. Positions are parsecs from the Sun, along scene axes. */
export class StarCatalog {
  /** Stars with a real 3D position. The Sun is star 0. */
  readonly count: number;
  /** Naked-eye stars whose distance is unknown. They follow the others. */
  readonly unplaced: number;
  readonly text: StarText;
  readonly fields: StarBlocks;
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

  hasDistance(index: number): boolean {
    return index < this.count;
  }

  position(out: Vec3d, index: number): Vec3d {
    const p = this.fields.positions;
    out.x = p[index * 3]!;
    out.y = p[index * 3 + 1]!;
    out.z = p[index * 3 + 2]!;
    return out;
  }

  /** Distance from the Sun in parsecs. */
  distance(index: number): number {
    const p = this.fields.positions;
    return Math.hypot(p[index * 3]!, p[index * 3 + 1]!, p[index * 3 + 2]!);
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
    const a = this.fields.positions;
    let best = Infinity;
    let index = 0;
    for (let i = 0, k = 0; i < this.count; i++, k += 3) {
      const [dx, dy, dz] = [a[k]! - p.x, a[k + 1]! - p.y, a[k + 2]! - p.z];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) {
        best = d;
        index = i;
      }
    }
    return { index, distance: Math.sqrt(best) };
  }

  /** Stars within a distance of a star, itself included. */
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
const plain = (text: string): string =>
  text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9α-ω]/g, '');
