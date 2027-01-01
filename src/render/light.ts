import type { SolarSystem } from '../engine/solarSystem';
import { starTint } from './terrain/look';

export type Rgb = [number, number, number];

/** A faint even light, so planets stay visible round something dark. Not real. */
const HELPER: Rgb = [0.17, 0.18, 0.2];
const DARK: Rgb = [0, 0, 0];

/** Colour and strength of the light on the planets. Brightness is evened out between stars, as it is between planets. */
export function sunLight(solar: SolarSystem, helper: boolean): Rgb {
  const { sandbox } = solar;
  if (!sandbox) return [1, 1, 1];
  const { light } = sandbox.stand;
  if (light) return starTint(light.color);
  return helper ? HELPER : DARK;
}

/** True while nothing shines in the middle of the Solar System. */
export const isDark = (solar: SolarSystem): boolean => solar.sandbox !== null && solar.sandbox.stand.light === null;
