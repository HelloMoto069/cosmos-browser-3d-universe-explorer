const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';

export type Row = [jd: number, x: number, y: number, z: number];

/** Geometric positions in km, ecliptic J2000, relative to `center`. `when` picks the dates. */
export async function positions(
  naif: number,
  center: number,
  when: Record<string, string>,
  triesLeft = 3,
): Promise<Row[]> {
  const query = new URLSearchParams({
    format: 'text',
    COMMAND: `'${naif}'`,
    CENTER: `'500@${center}'`,
    EPHEM_TYPE: 'VECTORS',
    REF_PLANE: 'ECLIPTIC',
    VEC_TABLE: '1',
    OUT_UNITS: 'KM-S',
    CSV_FORMAT: 'YES',
    ...when,
  });
  try {
    const text = await (await fetch(`${API}?${query}`)).text();
    const block = /\$\$SOE([\s\S]*?)\$\$EOE/.exec(text)?.[1];
    if (!block) throw new Error(`No data for ${naif}: ${text.slice(-600)}`);
    return block
      .trim()
      .split('\n')
      .map((l) => l.split(',').map((c) => Number(c.trim())))
      .map((c) => [c[0]!, c[2]!, c[3]!, c[4]!]);
  } catch (error) {
    if (triesLeft === 0) throw error;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return positions(naif, center, when, triesLeft - 1);
  }
}
