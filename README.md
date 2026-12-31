# Cosmos

A browser-based 3D universe explorer. The architecture and roadmap are in [PLAN.md](PLAN.md); sources and licences are in [CREDITS.md](CREDITS.md).

**Status:** Phase 5 (Planet surfaces). The Solar System is real, and so are the 109,400 stars around it. Beyond them, the Milky Way is filled with generated stars and planets, and generated galaxies surround it. You can fly from orbit down to 2 m above the ground of any solid world. Anything generated is labelled "Procedural". The Phase 1 precision test is at `?scene=test`.

## Run it
Needs Node 22.12 or newer.

```sh
npm install
npm run dev              # this computer only
npm run dev -- --host    # also reachable from a phone on the same Wi-Fi
```

## Check it
```sh
npm run check                     # types, lint, unit tests, build
npx playwright install chromium   # once
npm run e2e                       # browser tests
```

## Rebuild the data
Not needed to run the app. The results are already in the repository.

```sh
npm run data       # measurements from JPL and NAIF, then moon orbits fitted to Horizons
npm run textures   # surface maps
npm run heights    # real ground of Earth, the Moon, Mars and Mercury
npm run stars      # star catalogue and constellation lines
npm run population # mix of star types, from the star catalogue
npm run reference  # positions the unit tests compare with
```

## Accuracy
- **Planets:** within a few arcminutes of JPL Horizons, and up to about 10 for Saturn, between 1800 and 2050. Dates outside that are marked "Lower accuracy".
- **Moons:** within about 0.25° of Horizons between 1800 and 2050, except Mimas (about 1°), Miranda and Enceladus (about 0.5°).
- **Stars:** direction, distance, magnitude and colour are from the HYG catalogue. Temperature and radius are estimates: usually within 20% for the ones checked, but Betelgeuse comes out at half its published size. Stars stay where they were in 2000.
- **Generated stars:** types occur as often as HYG counts them near the Sun. None is within 25 parsecs of the Sun or brighter than magnitude 8 from here, so the naked-eye sky stays real.
- **Milky Way:** its size, discs and nearer arms follow published measurements. The bar's length and the far side are guesses. The glow is brightened, and dust does not dim single stars.
- **Generated planets:** none is a known planet, including those around real stars. Their ground, seas, clouds and sky are generated too.
- **Real ground:** Earth, the Moon, Mars and Mercury use measured heights every 5 to 10 km. Anything smaller is generated, so close-up hills and valleys will not match a map. Peaks are smoothed: Everest is about 2,300 m too low.
- **Other solid worlds:** the colour map is real where one exists, and the heights are generated. The ground of Venus is all generated.
- **Skies:** Earth's air uses published values with simplified scattering. All other skies are likenesses.
- **Giants:** there is no ground. Descent ends in haze.
- **Not in the landscape:** trees, buildings, rivers and shadows cast by mountains. Clouds are flat layers. Dry land below sea level is drawn at sea level, and Earth beyond 85° latitude is filled in.
- **Other galaxies:** all generated. Real neighbours such as Andromeda are not included, and the space within 5 Mpc is left empty.
- **Crowded places:** near a galaxy's centre the faintest stars are left out and only the glow shows them.
- **Not shown yet:** known exoplanets, moons of generated planets, and shadows of moons on planets.

## Controls
| Mouse and keyboard | |
|---|---|
| Click / double-click | Select / go there |
| G / V | Go to the selection / turn to face it |
| B | Descend to the ground |
| Space, comma, full stop, Backspace | Pause, slower, faster, reverse time |
| Drag, or L to lock the mouse | Look |
| W A S D, R / F | Move, up / down |
| Q / E | Roll |
| Scroll, or - / = | Cruise speed |
| Shift / X | 10× boost / full stop |

On touch screens: tap selects, double-tap goes there, the Descend button lands, left stick moves, one finger looks, twist rolls, pinch or the ruler changes speed.
