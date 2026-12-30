/** All values here are exact by definition (SI, IAU 2012 B2, IAU 2015 B2). Lengths in metres. */
export const KM = 1e3;
export const AU = 149_597_870_700;
export const LIGHT_SPEED = 299_792_458;
export const JULIAN_YEAR_SECONDS = 365.25 * 86_400;
export const LIGHT_YEAR = LIGHT_SPEED * JULIAN_YEAR_SECONDS;
export const PARSEC = (AU * 648_000) / Math.PI;
export const KILOPARSEC = PARSEC * 1e3;
export const MEGAPARSEC = PARSEC * 1e6;
