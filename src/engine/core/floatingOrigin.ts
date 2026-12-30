import {
  commonAncestor,
  directionFromAncestor,
  pointToAncestor,
  type Frame,
} from './frames';
import { length, scale, set, sub, vec3, type Vec3d } from './vec3d';

const a = vec3();
const b = vec3();

/**
 * Floating origin: object minus camera, in metres, along the camera frame's axes.
 * The subtraction is float64 in the closest shared frame, so the result is small near the
 * camera and loses nothing visible when it is later stored as float32 for the GPU.
 */
export function cameraRelative(
  out: Vec3d,
  objectFrame: Frame,
  objectPosition: Vec3d,
  cameraFrame: Frame,
  cameraPosition: Vec3d,
): Vec3d {
  const top = commonAncestor(objectFrame, cameraFrame);
  pointToAncestor(a, objectFrame, top, objectPosition);
  pointToAncestor(b, cameraFrame, top, cameraPosition);
  scale(out, sub(out, a, b), top.metresPerUnit);
  return directionFromAncestor(out, top, cameraFrame, out);
}

function froundMetres(p: Vec3d, metresPerUnit: number): Vec3d {
  return set(
    p,
    Math.fround(p.x * metresPerUnit),
    Math.fround(p.y * metresPerUnit),
    Math.fround(p.z * metresPerUnit),
  );
}

/** The enclosing star system, or the shared ancestor when there is none. */
function naiveReference(objectFrame: Frame, cameraFrame: Frame): Frame {
  let f = commonAncestor(objectFrame, cameraFrame);
  while (f.kind === 'planet' && f.parent) f = f.parent;
  return f;
}

/**
 * What happens WITHOUT a floating origin: both positions are rounded to float32 metres from the
 * system origin before subtracting. Only used for comparison in the test scene.
 */
export function naiveCameraRelative(
  out: Vec3d,
  objectFrame: Frame,
  objectPosition: Vec3d,
  cameraFrame: Frame,
  cameraPosition: Vec3d,
): Vec3d {
  const top = naiveReference(objectFrame, cameraFrame);
  froundMetres(pointToAncestor(a, objectFrame, top, objectPosition), top.metresPerUnit);
  froundMetres(pointToAncestor(b, cameraFrame, top, cameraPosition), top.metresPerUnit);
  return directionFromAncestor(out, top, cameraFrame, sub(out, a, b));
}

/** Gap between neighbouring floating-point numbers at magnitude `x`. */
export function floatStep(x: number, mantissaBits: 23 | 52): number {
  const m = Math.abs(x);
  if (m === 0) return 0;
  let exponent = Math.floor(Math.log2(m));
  if (2 ** exponent > m) exponent--;
  else if (2 ** (exponent + 1) <= m) exponent++;
  return 2 ** (exponent - mantissaBits);
}

export interface StepSizes {
  /** Smallest movement the current frame can represent, in metres. */
  frame64: number;
  /** The same if positions were float32 metres from the system origin. */
  naive32: number;
}

export function stepSizes(cameraFrame: Frame, cameraPosition: Vec3d): StepSizes {
  const top = naiveReference(cameraFrame, cameraFrame);
  const far = length(pointToAncestor(a, cameraFrame, top, cameraPosition)) * top.metresPerUnit;
  return {
    frame64: floatStep(length(cameraPosition), 52) * cameraFrame.metresPerUnit,
    naive32: floatStep(far, 23),
  };
}
