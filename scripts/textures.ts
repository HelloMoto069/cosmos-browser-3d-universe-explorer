/** Where every map comes from. fetch-textures.ts downloads and shrinks them. */
const SSS = 'https://www.solarsystemscope.com/textures/download/';
const USGS = 'https://planetarymaps.usgs.gov/mosaic/';

export interface TextureSpec {
  /** Output name, without size suffix. */
  id: string;
  url: string;
  credit: 'sss' | 'usgs';
  widths: number[];
  /** Columns to shift so that longitude 0 ends up in the middle, as a fraction of the width. */
  shift?: number;
}

const sss = (id: string, file: string, widths = [2048]): TextureSpec => ({
  id,
  url: `${SSS}${file}`,
  credit: 'sss',
  widths,
});
const usgs = (id: string, file: string, shift = 0): TextureSpec => ({
  id,
  url: `${USGS}${file}.tif`,
  credit: 'usgs',
  widths: [2048],
  shift,
});
const BOTH = [2048, 4096];

export const TEXTURES: TextureSpec[] = [
  sss('sun', '8k_sun.jpg'),
  sss('mercury', '8k_mercury.jpg', BOTH),
  sss('venus', '4k_venus_atmosphere.jpg'),
  sss('earth', '8k_earth_daymap.jpg', BOTH),
  sss('earth_night', '8k_earth_nightmap.jpg', BOTH),
  sss('earth_clouds', '8k_earth_clouds.jpg', BOTH),
  sss('moon', '8k_moon.jpg', BOTH),
  sss('mars', '8k_mars.jpg', BOTH),
  sss('jupiter', '8k_jupiter.jpg', BOTH),
  sss('saturn', '8k_saturn.jpg'),
  sss('saturn_ring', '8k_saturn_ring_alpha.png'),
  sss('uranus', '2k_uranus.jpg'),
  sss('neptune', '2k_neptune.jpg'),
  usgs('phobos', 'Phobos_Viking_Mosaic_40ppd_DLRcontrol'),
  usgs('io', 'Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km'),
  usgs('europa', 'Europa_Voyager_GalileoSSI_global_mosaic_500m', 0.5),
  usgs('ganymede', 'Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m', 0.5),
  usgs('callisto', 'Callisto_Voyager_GalileoSSI_global_mosaic_1km', 0.5),
  usgs('enceladus', 'Enceladus_Cassini_mosaic_global_110m'),
  usgs('tethys', 'Tethys_Cassini_mosaic_global_293m'),
  usgs('dione', 'Dione_Cassini_Voyager_mosaic_global_154m'),
  usgs('rhea', 'Rhea_Cassini_Voyager_mosaic_global_417m'),
  usgs('titan', 'Titan_ISS_P19658_Mosaic_Global_4km', 0.5),
  usgs('iapetus', 'Iapetus_Cassini_Voyager_mosaic_global_783m'),
  usgs('triton', 'Triton_Voyager2_ClrMosaic_GlobalFill_600m'),
];
