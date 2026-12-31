import { copy, distance, length, sub, vec3, type Vec3d } from '../core/vec3d';
import type { GalaxyModel } from '../procgen/galaxyModel';
import { BANDS, cellSize, REAL_SKY_LIMIT, type BandStars } from '../procgen/starCells';
import type { Generate } from './generator';

/** Beyond this many galaxy radii, single stars are too faint to matter. */
const LEAVE_AT = 3;

/** Keeps made-up stars loaded around the camera, one set per band of brightness. */
export class StarStreamer {
  /** Null while a band has not arrived. */
  readonly bands: (BandStars | null)[] = Array.from({ length: BANDS }, () => null);
  /** The galaxy the stars belong to. */
  model: GalaxyModel | null = null;
  /** Requests that failed. A missing band is asked for again at the next update. */
  failures = 0;
  private readonly limits: number[] = Array.from({ length: BANDS }, () => NaN);
  private readonly waiting: boolean[] = Array.from({ length: BANDS }, () => false);
  private readonly last = vec3();
  private readonly offset = vec3();
  private readonly generate: Generate;

  constructor(generate: Generate) {
    this.generate = generate;
  }

  /** `at` is the camera in parsecs from the galaxy's centre, along scene axes. */
  update(model: GalaxyModel, at: Vec3d, faintest: number): void {
    if (this.model?.spec.key !== model.spec.key) {
      this.clear();
      this.model = model;
    }
    const step = distance(at, this.last);
    copy(this.last, at);
    if (length(at) > model.spec.radius * LEAVE_AT) {
      this.clear();
      return;
    }
    const limit = Math.min(REAL_SKY_LIMIT, Math.ceil(faintest * 2) / 2);
    for (let band = 0; band < BANDS; band++) {
      if (this.waiting[band] || (this.limits[band] === limit && this.covers(model, this.bands[band]!, at))) continue;
      // While crossing cells faster than they can be made, only the bands with large cells keep up.
      if (step > cellSize(band) * 0.3) continue;
      this.request(band, model, at, limit);
    }
  }

  /** The faintest brightness at which no star is missing, given what has been loaded. */
  get complete(): number {
    return Math.min(REAL_SKY_LIMIT, ...this.bands.map((b) => b?.limit ?? Infinity));
  }

  get count(): number {
    return this.bands.reduce((n, b) => n + (b?.count ?? 0), 0);
  }

  /** The closest star to a point in the galaxy: its band and number there. */
  nearest(at: Vec3d): { band: BandStars; index: number; distance: number } | null {
    let best = Infinity;
    let found: { band: BandStars; index: number } | null = null;
    for (const band of this.bands) {
      if (!band) continue;
      const p = sub(this.offset, at, band.anchor);
      const a = band.positions;
      for (let i = 0, k = 0; i < band.count; i++, k += 3) {
        const [x, y, z] = [a[k]! - p.x, a[k + 1]! - p.y, a[k + 2]! - p.z];
        const d = x * x + y * y + z * z;
        if (d < best) {
          best = d;
          found = { band, index: i };
        }
      }
    }
    return found && { ...found, distance: Math.sqrt(best) };
  }

  clear(): void {
    this.bands.fill(null);
    this.limits.fill(NaN);
  }

  private covers(model: GalaxyModel, band: BandStars | null, at: Vec3d): boolean {
    if (!band) return false;
    const p = model.toGalaxy(this.offset, sub(this.offset, at, band.anchor));
    // A little slack, so a camera on a border does not ask over and over.
    const half = band.box * 0.55;
    return Math.abs(p.x) < half && Math.abs(p.y) < half && Math.abs(p.z) < half;
  }

  private request(band: number, model: GalaxyModel, at: Vec3d, limit: number): void {
    this.waiting[band] = true;
    this.generate<'stars'>({ type: 'stars', spec: model.spec, band, at: { ...at }, limit })
      .then(
        (stars) => {
          if (this.model !== model) return;
          this.bands[band] = stars;
          this.limits[band] = limit;
        },
        (error: unknown) => {
          if (this.failures++ === 0) console.warn('Could not make stars:', error);
        },
      )
      .finally(() => (this.waiting[band] = false));
  }
}
