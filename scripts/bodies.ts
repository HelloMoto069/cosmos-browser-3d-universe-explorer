/** Which bodies to include. Names and NAIF ids only; every number is read from a source. */
export interface BodySpec {
  id: string;
  naif: number;
  name: string;
  parent: string | null;
  /** Row name in JPL's planet element table. */
  row?: string;
}

const planet = (naif: number, name: string, row = name): BodySpec => ({
  id: name.toLowerCase(),
  naif,
  name,
  parent: 'sun',
  row,
});
const moon = (naif: number, name: string, parent: string): BodySpec => ({
  id: name.toLowerCase(),
  naif,
  name,
  parent,
});

export const BODIES: BodySpec[] = [
  { id: 'sun', naif: 10, name: 'Sun', parent: null },
  planet(199, 'Mercury'),
  planet(299, 'Venus'),
  planet(399, 'Earth', 'EM Bary'),
  moon(301, 'Moon', 'earth'),
  planet(499, 'Mars'),
  moon(401, 'Phobos', 'mars'),
  moon(402, 'Deimos', 'mars'),
  planet(599, 'Jupiter'),
  moon(501, 'Io', 'jupiter'),
  moon(502, 'Europa', 'jupiter'),
  moon(503, 'Ganymede', 'jupiter'),
  moon(504, 'Callisto', 'jupiter'),
  planet(699, 'Saturn'),
  moon(601, 'Mimas', 'saturn'),
  moon(602, 'Enceladus', 'saturn'),
  moon(603, 'Tethys', 'saturn'),
  moon(604, 'Dione', 'saturn'),
  moon(605, 'Rhea', 'saturn'),
  moon(606, 'Titan', 'saturn'),
  moon(608, 'Iapetus', 'saturn'),
  planet(799, 'Uranus'),
  moon(705, 'Miranda', 'uranus'),
  moon(701, 'Ariel', 'uranus'),
  moon(702, 'Umbriel', 'uranus'),
  moon(703, 'Titania', 'uranus'),
  moon(704, 'Oberon', 'uranus'),
  planet(899, 'Neptune'),
  moon(801, 'Triton', 'neptune'),
];
