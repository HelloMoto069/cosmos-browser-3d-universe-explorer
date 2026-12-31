import {
  copyQuat,
  conjugate,
  fromAxisAngle,
  multiply,
  normalizeQuat,
  quat,
  rotate,
  rotateInverse,
  setQuat,
  type Quatd,
} from './quatd';
import { addScaled, copy, length, scale, set, sub, vec3, type Vec3d } from './vec3d';

const probe = vec3();

export type FrameKind = 'universe' | 'galaxy' | 'system' | 'planet' | 'ground';

export interface FrameOptions {
  id: string;
  name: string;
  kind: FrameKind;
  /** Length of one unit of this frame, in metres. */
  metresPerUnit: number;
  parent?: Frame;
  /** Origin of this frame, in the parent's units and axes. */
  position?: Vec3d;
  /** Rotation from this frame's axes to the parent's axes. */
  orientation?: Quatd;
  /** The camera enters below `enterRadius` and leaves above `exitRadius` (this frame's units). */
  enterRadius?: number;
  exitRadius?: number;
}

/** A coordinate system with its own unit. Positions in it are float64. */
export class Frame {
  readonly id: string;
  readonly name: string;
  readonly kind: FrameKind;
  readonly metresPerUnit: number;
  readonly parent: Frame | null;
  readonly children: Frame[] = [];
  readonly depth: number;
  readonly position: Vec3d;
  readonly orientation: Quatd;
  readonly enterRadius: number;
  readonly exitRadius: number;
  /** How far the origin moved in the last update, in the parent's units. */
  lastMove = 0;

  constructor(o: FrameOptions) {
    this.id = o.id;
    this.name = o.name;
    this.kind = o.kind;
    this.metresPerUnit = o.metresPerUnit;
    this.parent = o.parent ?? null;
    this.depth = this.parent ? this.parent.depth + 1 : 0;
    this.position = o.position ?? vec3();
    this.orientation = o.orientation ?? quat();
    this.enterRadius = o.enterRadius ?? Infinity;
    this.exitRadius = o.exitRadius ?? Infinity;
    if (this.parent) {
      if (!(this.exitRadius > this.enterRadius)) {
        throw new Error(`Frame ${o.id}: exitRadius must be larger than enterRadius`);
      }
      this.parent.children.push(this);
    }
  }
}

/** Detaches a frame from its parent. The traveller must not be inside it. */
export function removeFrame(frame: Frame): void {
  const siblings = frame.parent?.children;
  const at = siblings?.indexOf(frame) ?? -1;
  if (at >= 0) siblings!.splice(at, 1);
}

/** Moves a frame's origin and remembers how far it went. */
export function moveFrame(frame: Frame, position: Vec3d): void {
  sub(probe, position, frame.position);
  frame.lastMove = length(probe);
  copy(frame.position, position);
}

/** Converts a point from `frame` to its parent's units and axes. */
export function pointToParent(out: Vec3d, frame: Frame, p: Vec3d): Vec3d {
  const parent = requireParent(frame);
  rotate(out, frame.orientation, p);
  return addScaled(out, frame.position, out, frame.metresPerUnit / parent.metresPerUnit);
}

export function pointFromParent(out: Vec3d, frame: Frame, p: Vec3d): Vec3d {
  const parent = requireParent(frame);
  sub(out, p, frame.position);
  rotateInverse(out, frame.orientation, out);
  return scale(out, out, parent.metresPerUnit / frame.metresPerUnit);
}

function requireParent(frame: Frame): Frame {
  if (!frame.parent) throw new Error(`Frame ${frame.id} has no parent`);
  return frame.parent;
}

export function commonAncestor(a: Frame, b: Frame): Frame {
  let x: Frame = a;
  let y: Frame = b;
  while (x !== y) {
    if (x.depth >= y.depth) x = requireParent(x);
    else y = requireParent(y);
  }
  return x;
}

export function pointToAncestor(out: Vec3d, from: Frame, ancestor: Frame, p: Vec3d): Vec3d {
  copy(out, p);
  for (let f = from; f !== ancestor; f = requireParent(f)) pointToParent(out, f, out);
  return out;
}

/** Rotates a free vector from an ancestor's axes down into `to`'s axes. */
export function directionFromAncestor(out: Vec3d, ancestor: Frame, to: Frame, v: Vec3d): Vec3d {
  if (ancestor === to) return copy(out, v);
  directionFromAncestor(out, ancestor, requireParent(to), v);
  return rotateInverse(out, to.orientation, out);
}

const qA = quat();
const qB = quat();

function orientationToAncestor(out: Quatd, from: Frame, ancestor: Frame): Quatd {
  setQuat(out, 0, 0, 0, 1);
  for (let f = from; f !== ancestor; f = requireParent(f)) multiply(out, f.orientation, out);
  return out;
}

/** Rotation taking `from`'s axes to `to`'s axes. */
export function relativeOrientation(out: Quatd, from: Frame, to: Frame): Quatd {
  const top = commonAncestor(from, to);
  orientationToAncestor(qA, from, top);
  orientationToAncestor(qB, to, top);
  return multiply(out, conjugate(qB, qB), qA);
}

/** Turns a traveller about its frame's origin, `axis` being a unit vector. */
export function turnTraveller(t: Traveller, axis: Vec3d, angle: number): Quatd {
  const q = fromAxisAngle(qB, axis, angle);
  rotate(t.position, q, t.position);
  rotate(t.velocity, q, t.velocity);
  normalizeQuat(t.orientation, multiply(t.orientation, q, t.orientation));
  return q;
}

/** Something that moves through the frame tree. Velocity is m/s, in the current frame's axes. */
export interface Traveller {
  frame: Frame;
  position: Vec3d;
  velocity: Vec3d;
  orientation: Quatd;
}

function ascend(t: Traveller): void {
  const f = t.frame;
  pointToParent(t.position, f, t.position);
  rotate(t.velocity, f.orientation, t.velocity);
  normalizeQuat(t.orientation, multiply(t.orientation, f.orientation, t.orientation));
  t.frame = requireParent(f);
}

function descend(t: Traveller, child: Frame): void {
  pointFromParent(t.position, child, t.position);
  rotateInverse(t.velocity, child.orientation, t.velocity);
  const inverse = conjugate(qA, child.orientation);
  normalizeQuat(t.orientation, multiply(t.orientation, inverse, t.orientation));
  t.frame = child;
}

/**
 * Moves the traveller to the deepest frame that contains it. World position, heading and
 * velocity are preserved. Different enter and exit radii stop flicker at a boundary.
 * Inside a frame the traveller rides along with it, so velocity is relative to the frame.
 * `mayEnter` can refuse a frame. Returns true if the frame changed.
 */
export function resolveFrame(
  t: Traveller,
  mayEnter: (frame: Frame) => boolean = () => true,
): boolean {
  const start = t.frame;
  while (t.frame.parent && length(t.position) > t.frame.exitRadius) ascend(t);
  for (;;) {
    const child = t.frame.children.find(
      (c) => length(pointFromParent(probe, c, t.position)) < c.enterRadius && mayEnter(c),
    );
    if (!child) break;
    descend(t, child);
  }
  return t.frame !== start;
}

export function placeTraveller(t: Traveller, frame: Frame, position: Vec3d, facing: Quatd): void {
  t.frame = frame;
  copy(t.position, position);
  copyQuat(t.orientation, facing);
  set(t.velocity, 0, 0, 0);
}
