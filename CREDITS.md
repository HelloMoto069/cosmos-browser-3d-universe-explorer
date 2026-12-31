# Credits

## Measurements
Downloaded by `npm run data` into `data/raw/`, then converted to `data/solar-system.json`. These are published by NASA/JPL.

| Used for | Source |
|---|---|
| Sizes, rotation axes and rates | [NAIF pck00011.tpc](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc) (IAU working group values) |
| Masses (GM) | [NAIF gm_de440.tpc](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/gm_de440.tpc) |
| Planet orbits | [JPL approximate positions of the planets](https://ssd.jpl.nasa.gov/planets/approx_pos.html) |
| Moon orbital periods and distances, starting values for the fits | [JPL planetary satellite mean elements](https://ssd.jpl.nasa.gov/sats/elem/) |
| Moon orbits, fitted by `scripts/fit-moons.ts`, and test reference positions | [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) |
| Saturn's ring radii | [NAIF cpck31Oct2017.tpc](https://naif.jpl.nasa.gov/pub/naif/CASSINI/kernels/pck/cpck31Oct2017.tpc) (Cassini mission) |

Earth's Moon, Earth's sidereal time and the difference between clock time and dynamical time are calculated by Astronomy Engine (MIT).

Physical constants in `src/engine/core/units.ts` are exact by definition: the speed of light (SI), the astronomical unit (IAU 2012 Resolution B2) and the parsec (IAU 2015 Resolution B2).

## Surface maps
Downloaded by `npm run textures`. **Changes made:** all were resized to 2048 pixels wide, some also to 4096, and saved as JPEG (the ring as PNG). Europa, Ganymede, Callisto and Titan were shifted by half a turn so longitude 0 is in the middle.

### Solar System Scope (CC BY 4.0)
[Solar Textures](https://www.solarsystemscope.com/textures/) by Solar System Scope, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Based on NASA data, with artistic changes by its authors.

| Files in `public/textures` | Original |
|---|---|
| `sun*` | 8k_sun.jpg |
| `mercury*` | 8k_mercury.jpg |
| `venus*` | 4k_venus_atmosphere.jpg |
| `earth*` | 8k_earth_daymap.jpg |
| `earth_night*` | 8k_earth_nightmap.jpg |
| `earth_clouds*` | 8k_earth_clouds.jpg |
| `moon*` | 8k_moon.jpg |
| `mars*` | 8k_mars.jpg |
| `jupiter*` | 8k_jupiter.jpg |
| `saturn*` | 8k_saturn.jpg |
| `saturn_ring*` | 8k_saturn_ring_alpha.png |
| `uranus*` | 2k_uranus.jpg |
| `neptune*` | 2k_neptune.jpg |

### USGS Astrogeology Science Center
Terms are as stated on each map's page.

| File | Authors and originators | Terms |
|---|---|---|
| `phobos_2k.jpg` | [Phil Stooke; Planetary Data System](https://astrogeology.usgs.gov/search/map/phobos_viking_global_mosaic_5m) | Public domain, cite authors |
| `io_2k.jpg` | [USGS Astrogeology; Planetary Data System](https://astrogeology.usgs.gov/search/map/io_galileo_ssi_voyager_color_merged_global_mosaic_1km) | Public domain |
| `europa_2k.jpg` | [Tammy Becker; Archinal, Colvin, Davies, Gitlin, Kirk, Weller](https://astrogeology.usgs.gov/search/map/europa_voyager_galileo_ssi_global_mosaic_500m) | No access or use constraints |
| `ganymede_2k.jpg` | [USGS Astrogeology](https://astrogeology.usgs.gov/search/map/ganymede_voyager_galileo_ssi_color_global_mosaic_1_4km) | Public domain |
| `callisto_2k.jpg` | [USGS Astrogeology](https://astrogeology.usgs.gov/search/map/callisto_galileo_voyager_global_mosaic_1km) | Public domain |
| `enceladus_2k.jpg` | [Cassini Team, JPL, Space Science Institute](https://astrogeology.usgs.gov/search/map/enceladus_cassini_global_mosaic_110m) | Public domain, cite authors |
| `tethys_2k.jpg` | [Roatsch, Kersten, Hoffmeister, Wahlisch; NASA, JPL, Space Science Institute](https://astrogeology.usgs.gov/search/map/tethys_cassini_global_mosaic_293m) | Public domain, cite authors |
| `dione_2k.jpg` | [NASA, JPL, Space Science Institute](https://astrogeology.usgs.gov/search/map/dione_cassini_voyager_global_mosaic_154m) | Public domain, cite authors |
| `rhea_2k.jpg` | [Roatsch, Kersten, Hoffmeister, Wahlisch; NASA, JPL, Space Science Institute](https://astrogeology.usgs.gov/search/map/rhea_cassini_voyager_global_mosaic_417m) | Public domain, cite authors |
| `titan_2k.jpg` | [Cassini ISS Team; NASA/JPL-Caltech/SSI](https://astrogeology.usgs.gov/search/map/titan_cassini_iss_global_mosaic_4005m) | No access constraints, cite authors |
| `iapetus_2k.jpg` | [Space Science Institute, Cassini Team, JPL](https://astrogeology.usgs.gov/search/map/iapetus_cassini_voyager_global_mosaic_803m) | Public domain, cite authors |
| `triton_2k.jpg` | [Lunar and Planetary Institute; NASA, JPL, Paul Schenk](https://astrogeology.usgs.gov/search/map/triton_voyager_2_global_color_mosaic_600m) | Public domain, cite authors |

### No map
Deimos, Mimas, Miranda, Ariel, Umbriel, Titania and Oberon use a plain grey placeholder, marked as such in the app.

## Stars
| Files | Source | Terms |
|---|---|---|
| `public/data/stars.bin`, `public/data/star-names.json`, `tests/fixtures/hyg-sample.json` | [HYG Database v4.1](https://github.com/astronexus/HYG-Database) by astronexus | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Constellation lines in `star-names.json` | [d3-celestial](https://github.com/ofrohn/d3-celestial) by Olaf Frohn | BSD 3-Clause |
| `data/dwarf-stars.json` | E. Mamajek, "A Modern Mean Dwarf Stellar Color and Effective Temperature Sequence", version 2022.04.16. Cite Pecaut & Mamajek (2013), ApJS 208, 9. Copied from the [MeanStars](https://github.com/dsavransky/MeanStars) package | Published measurements; its author asks for the citation |

**Changes made to HYG:** `scripts/build-stars.ts` converts it to a compact binary and turns the axes to the ecliptic. Stars without a distance are kept only if brighter than magnitude 6.5. The star files stay under CC BY-SA 4.0, separately from the code. Full notices ship with the app in `public/data/LICENSES.txt`.

Star temperatures use Ballesteros (2012), EPL 97, 34008. Star colours use the CIE 1931 fits of Wyman, Sloan and Shirley (2013), JCGT 2(2).

## Libraries shipped in the app
| Library | Licence |
|---|---|
| three.js | MIT |
| React, React DOM | MIT |
| @react-three/fiber | MIT |
| Zustand | MIT |
| Astronomy Engine | MIT |

The Cosmos name mark, icon, interface and shaders are original to this project.
