/**
 * Depth strategy: one logarithmic depth buffer for everything measured in metres.
 * Stars and galaxies are drawn first in their own pass and write no depth.
 * To trial another strategy (such as reversed-Z), start here and in CosmosRenderer.
 */
export const MAIN_NEAR = 0.05;
export const MAIN_FAR = 1e15;
export const DEPTH_BITS = 24;

/** The value three.js writes for a fragment `distance` metres away: 0 near, 1 far. */
export const logDepth = (distance: number, far = MAIN_FAR): number =>
  Math.log2(1 + distance) / Math.log2(1 + far);

/** Smallest separation, in metres, that the depth buffer can tell apart at `distance`. */
export const depthResolution = (distance: number, far = MAIN_FAR, bits = DEPTH_BITS): number =>
  (2 ** -bits * Math.LN2 * Math.log2(1 + far)) * (1 + distance);
