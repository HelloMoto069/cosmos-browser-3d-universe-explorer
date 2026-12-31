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
  /** 0..1: how far a moon stands clear of its planet on screen, to avoid clutter. */
  separation: number;
}

export interface FrameView {
  width: number;
  height: number;
  /** Pixels per unit of tan(angle). */
  focal: number;
  bodies: BodyView[];
}

export interface DisplayOptions {
  orbits: boolean;
  labels: boolean;
}

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
