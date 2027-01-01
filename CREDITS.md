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

## Heights
Made by `npm run heights` into `public/data/heights`. **Changes made:** averaged down to grids of 4096×2048 (Earth) and 2048×1024 cells, rounded, and compressed. Smaller detail in the app is generated.

| File | Source | Terms |
|---|---|---|
| `earth.bin` | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), zoom 5. Global ETOPO1 terrain data: U.S. National Oceanic and Atmospheric Administration. Global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey | Attribution as given here |
| `mars.bin` | [MGS MOLA elevation model, 463 m](https://astrogeology.usgs.gov/search/map/mars_mgs_mola_dem_463m), USGS Astrogeology | CC0 (public domain) |
| `mercury.bin` | [MESSENGER elevation model, 665 m, version 2](https://astrogeology.usgs.gov/search/map/mercury_messenger_global_dem_665m), USGS Astrogeology | No access constraints, cite authors |
| `moon.bin` | LRO LOLA elevation model, 118 m, March 2014 (`Lunar_LRO_LOLA_Global_LDEM_118m_Mar2014.tif`), NASA and USGS Astrogeology | Published by US government agencies. **Its own terms page was not checked** |

## Air
| World | Values |
|---|---|
| Earth | From [Hillaire's published code](https://github.com/sebh/UnrealEngineSkyAtmosphere) (2020), which follows [Bruneton](https://github.com/ebruneton/precomputed_atmospheric_scattering) (2017). Numbers only, no code |
| Mars, Venus | Scale heights from NASA's [Mars](https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html) and [Venus](https://nssdc.gsfc.nasa.gov/planetary/factsheet/venusfact.html) fact sheets. Dust, haze and colour are tuned by eye |
| Titan, Jupiter, Saturn, Uranus, Neptune | Scale heights from memory. The rest is tuned by eye |
| Generated planets | Made up |

## Stars
| Files | Source | Terms |
|---|---|---|
| `public/data/stars.bin`, `public/data/star-names.json`, `tests/fixtures/hyg-sample.json` | [HYG Database v4.1](https://github.com/astronexus/HYG-Database) by astronexus | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Constellation lines in `star-names.json` | [d3-celestial](https://github.com/ofrohn/d3-celestial) by Olaf Frohn | BSD 3-Clause |
| `data/dwarf-stars.json` | E. Mamajek, "A Modern Mean Dwarf Stellar Color and Effective Temperature Sequence", version 2022.04.16. Cite Pecaut & Mamajek (2013), ApJS 208, 9. Copied from the [MeanStars](https://github.com/dsavransky/MeanStars) package | Published measurements; its author asks for the citation |

**Changes made to HYG:** `scripts/build-stars.ts` converts it to a compact binary and turns the axes to the ecliptic. Stars without a distance are kept only if brighter than magnitude 6.5. Velocities are worked out from the proper and radial motions, stars within 20,000 AU of each other share one, and speeds above 600 km/s are dropped. The star files stay under CC BY-SA 4.0, separately from the code. Full notices ship with the app in `public/data/LICENSES.txt`.

Star temperatures use Ballesteros (2012), EPL 97, 34008. Star colours use the CIE 1931 fits of Wyman, Sloan and Shirley (2013), JCGT 2(2).

## Generated galaxy, stars and planets
Everything generated is labelled "Procedural" in the app. It follows these published results. Nothing below is copied code or images.

| Used for | Source |
|---|---|
| Mix of star brightness and colour (`data/star-population.json`, made by `npm run population`) | Counted from the HYG Database, so also CC BY-SA 4.0 |
| Discs, bulge, gas and the speed the galaxy turns at | McMillan (2017), MNRAS 465, 76. Values read from [galpy](https://github.com/jobovy/galpy) |
| Sun to centre, 8.122 kpc | GRAVITY Collaboration (2018), A&A 615, L15. Value read from [Astropy](https://www.astropy.org) |
| Sun's height above the disc | Bennett & Bovy (2019), MNRAS 482, 1417. Value read from Astropy |
| Spiral arms | Reid et al. (2019), ApJ 885, 131. Values read from [SpiralMap](https://pypi.org/project/SpiralMap/) |
| Bar angle | galpy's default bar |
| Dust per amount of gas | Bohlin, Savage & Drake (1978), ApJ 224, 132, from memory and rounded |
| Number and brightness of galaxies | Blanton et al. (2003), ApJ 592, 819 |
| Number of planets | Dressing & Charbonneau (2015), ApJ 807, 45; Johnson et al. (2010), PASP 122, 905; Cumming et al. (2008), PASP 120, 531. Taken from the papers' summaries |
| Planet mass from size | Chen & Kipping (2017), ApJ 834, 17, from memory |

**My own choices, not measurements:** the bar's length, the arms on the far side of the galaxy, the shapes of dust clouds, wide planet orbits, planet colours, the share of each galaxy type, and how strongly arms and glow are brightened, how fast other galaxies turn, and that a galaxy turns as one plate.

## Black hole, pulsars and nebulae
Made by `npm run special` into `data/special-objects.json`, which holds a link for each value.

| Used for | Source | Terms |
|---|---|---|
| Place, size and most distances of the nebulae | [OpenNGC](https://github.com/mattiaverga/OpenNGC) by Mattia Verga | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The file made from it stays under the same licence |
| Mass and distance of Sagittarius A* | [GRAVITY Collaboration (2022)](https://www.aanda.org/10.1051/0004-6361/202142465) | Single published values |
| Distances of the [Crab](https://arxiv.org/abs/2306.01617), [Vela pulsar](https://doi.org/10.1086/378089) and [Orion Nebula](https://arxiv.org/abs/0709.0485) | Radio parallaxes | Single published values |
| Spin periods of the [Crab](https://arxiv.org/abs/2603.23808) and [Vela](https://en.wikipedia.org/wiki/Vela_Pulsar) pulsars, and their [spin](https://arxiv.org/abs/0710.4168) [axes](https://arxiv.org/abs/astro-ph/0310155) | Papers, and Wikipedia for Vela's period | Single published values |
| Radius of a neutron star | [NICER results (2021)](https://ntrs.nasa.gov/citations/20210026095) | Single published value |
| Stars in the sandbox | The Mamajek table listed under Stars | As above |

The single values were read from search summaries of these sources, because the papers could not be opened while building this.

**Made up:** the disc of Sagittarius A* and its tilt, the pulsars' beams, colours and field lines, and the shape, depth, tilt and colours of every nebula.

## Libraries shipped in the app
| Library | Licence |
|---|---|
| three.js | MIT |
| React, React DOM | MIT |
| @react-three/fiber | MIT |
| Zustand | MIT |
| Astronomy Engine | MIT |

The Cosmos name mark, icon, interface and shaders are original to this project.
