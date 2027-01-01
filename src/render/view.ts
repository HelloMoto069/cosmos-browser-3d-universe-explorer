import type { Vec3d } from '../engine/core/vec3d';
import type { Frame } from '../engine/core/frames';
import type { Ellipse } from '../engine/sim/kepler';

/** What drawing needs to know of a body, whether real or made up. */
export interface ViewBody {
  readonly id: string;
  readonly kind: 'star' | 'planet' | 'moon';
  readonly parent: ViewBody | null;
  readonly frame: Frame;
  readonly position: Vec3d;
  readonly radius: number;
  readonly ellipse: Ellipse | null;
  readonly orbitFrame: Frame | null;
  /** The point orbited, if not the origin of `orbitFrame`. */
  readonly orbitCenter?: Vec3d;
  /** Not moving along its orbit, because time runs too fast to show it. */
  readonly held?: boolean;
  /** Swallowed by another body, so there is nothing to draw. */
  readonly gone?: boolean;
}

/** Where a body is this frame, worked out once and shared by everything that draws it. */
export interface BodyView {
  body: ViewBody;
  /** Relative to the camera, metres, along the camera frame's axes. */
  relative: Vec3d;
  distance: number;
  /** On-screen radius in CSS pixels. */
  pixelRadius: number;
  /** Screen position in CSS pixels. Only meaningful when `ahead`. */
  x: number;
  y: number;
  ahead: boolean;
  /** 0..1: how far a body stands clear of its parent on screen, to avoid clutter. */
  separation: number;
}

export interface FrameView {
  width: number;
  height: number;
  /** Pixels per unit of tan(angle). */
  focal: number;
  bodies: BodyView[];
}

/** Something that can carry a name and be picked on screen. */
export interface Marker {
  id: string;
  name: string;
  kind: 'star' | 'planet' | 'moon' | 'galaxy' | 'special';
  /** Lower ranks win when names overlap. */
  rank: number;
  x: number;
  y: number;
  distance: number;
  pixelRadius: number;
  /** In front of the camera and worth naming. */
  show: boolean;
  /** How far outside its disc a click still counts, in pixels. */
  reach: number;
}

export interface DisplayOptions {
  constellations: boolean;
  /** Magnitude of the faintest star shown. */
  faintest: number;
  orbits: boolean;
  /** A faint made-up light on the planets when the sandbox has put out the Sun. */
  helperLight: boolean;
  labels: boolean;
}

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
