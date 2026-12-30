/**
 * What the pilot wants this frame, whatever the device. Axes are -1..1 in camera space
 * (+X right, +Y up, -Z forward). Look and roll deltas are radians since the last frame.
 */
export interface Intent {
  moveX: number;
  moveY: number;
  moveZ: number;
  roll: number;
  boost: boolean;
  lookX: number;
  lookY: number;
  rollDelta: number;
  /** Change in log10(speed). */
  speedDelta: number;
}

export const emptyIntent = (): Intent => ({
  moveX: 0,
  moveY: 0,
  moveZ: 0,
  roll: 0,
  boost: false,
  lookX: 0,
  lookY: 0,
  rollDelta: 0,
  speedDelta: 0,
});
