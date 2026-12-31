import { Color, Vector3 } from 'three';
import { Rng } from '../../engine/core/rng';
import type { Planet } from '../../engine/planets';
import type { PlanetType } from '../../engine/procgen/planets';
import { globeSpan } from '../../engine/terrain/globe';
import type { World } from '../../engine/terrain/surface';

/** Colours are choices, not predictions: low ground, high ground, caps; then bands and haze. */
const LOOKS: Record<PlanetType, { low: string[]; high: string[]; cap: string; bands: number; haze: number; dot: string }> = {
  lava: { low: ['#1d1512', '#2b1a14'], high: ['#4a342c', '#574338'], cap: '#3a2c26', bands: 0, haze: 0.1, dot: '#c8643c' },
  rock: { low: ['#4d4640', '#5b5650'], high: ['#8f857a', '#a39a90'], cap: '#c9c6c1', bands: 0, haze: 0, dot: '#9c948a' },
  desert: { low: ['#8a4f2c', '#9a6b3c'], high: ['#d0955c', '#d9b27c'], cap: '#e6dccb', bands: 0, haze: 0.4, dot: '#cf9560' },
  temperate: { low: ['#123a63', '#164a5c'], high: ['#4f6b3a', '#7d7347'], cap: '#e8eef2', bands: 0, haze: 1, dot: '#5f8fb4' },
  ice: { low: ['#8fa9ba', '#a7b7bd'], high: ['#d5e2e8', '#e6e4dc'], cap: '#f2f6f8', bands: 0, haze: 0.1, dot: '#c5d6de' },
  iceGiant: { low: ['#2f6c94', '#4f9aa6'], high: ['#7fb8cc', '#9fd0cc'], cap: '#9ac6d2', bands: 1, haze: 0.9, dot: '#7cb4cc' },
  gasGiant: { low: ['#8a5c3a', '#6d6a86'], high: ['#dcc29a', '#cfc7cf'], cap: '#c8b08c', bands: 1, haze: 0.6, dot: '#d2b48a' },
};
export const dotColor = (type: PlanetType): string => LOOKS[type].dot;

const STYLES = { rock: 0, desert: 0, temperate: 1, lava: 2, ice: 3, iceGiant: 0, gasGiant: 0 } as const;

const uniformsOf = (style: number, low: Color, high: Color, cap: Color, world: World, shift: Vector3) => ({
  uStyle: { value: style },
  uLow: { value: low },
  uHigh: { value: high },
  uCap: { value: cap },
  uSpan: { value: Math.max(1, globeSpan(world.spec)) },
  uCloudCover: { value: world.air?.clouds?.cover ?? 0 },
  uCloudShift: { value: shift.clone() },
});
/** Colours of the ground, for the shaders in paint.glsl.ts. */
export type Look = ReturnType<typeof uniformsOf>;

/** Colours of a generated planet, the same every time for the same planet. */
export function planetLook(p: Planet, world: World): Look & { uShift: { value: Vector3 }; uBands: { value: number }; uHaze: { value: number }; uStar: { value: Vector3 } } {
  const look = LOOKS[p.plan.type];
  const rng = new Rng(p.plan.seed);
  const blend = ([a, b]: string[]) => new Color(a).lerp(new Color(b), rng.next());
  const [low, high] = [blend(look.low), blend(look.high)];
  const shift = new Vector3(rng.next(), rng.next(), rng.next()).multiplyScalar(50);
  return {
    ...uniformsOf(STYLES[p.plan.type], low, high, new Color(look.cap), world, shift),
    uShift: { value: shift },
    uBands: { value: look.bands },
    uHaze: { value: world.air ? 0 : look.haze },
    uStar: { value: new Vector3(...starTint(p.star.estimate.color)) },
  };
}

/** Starlight colours are softened, as eyes would adapt to them. */
export const starTint = (color: readonly [number, number, number]): [number, number, number] =>
  color.map((v) => 0.6 + 0.4 * v) as [number, number, number];

/** Colours of generated ground on a real world: only used where its map does not show the ground. */
export function bodyLook(id: string, world: World): Look {
  const venus = id === 'venus';
  return uniformsOf(
    id === 'earth' ? STYLES.temperate : STYLES.rock,
    new Color(venus ? '#4a3528' : '#5b5650'),
    new Color(venus ? '#8f6a48' : id === 'earth' ? '#5a6b3a' : '#a39a90'),
    new Color('#e8eef2'),
    world,
    new Vector3(),
  );
}
