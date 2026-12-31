import type { Vec3d } from '../engine/core/vec3d';
import type { Body } from '../engine/solarSystem';

/** Where a body is this frame, worked out once and shared by everything that draws it. */
export interface BodyView {
  body: Body;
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
  kind: 'star' | 'planet' | 'moon';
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
  labels: boolean;
}

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
