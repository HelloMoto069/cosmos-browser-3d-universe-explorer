# Cosmos

A browser-based 3D universe explorer. The architecture and roadmap are in [PLAN.md](PLAN.md); sources and licences are in [CREDITS.md](CREDITS.md).

**Status:** all seven planned phases are built. The Solar System is real, and so are the 109,400 stars around it. Beyond them, the Milky Way is filled with generated stars and planets, and generated galaxies surround it. You can fly from orbit down to 2 m above the ground of any solid world. Under Places, "Special" lists Sagittarius A*, two pulsars and seven nebulae. The Sandbox panel swaps the Sun for something else. You can search for any place, save places, share a link to the exact view and take pictures. Anything generated is labelled "Procedural". The Phase 1 precision test is at `?scene=test`.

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
npm run special    # black hole, pulsars and nebulae
npm run population # mix of star types, from the star catalogue
npm run reference  # positions the unit tests compare with
```

## Accuracy
- **Planets:** within a few arcminutes of JPL Horizons, and up to about 10 for Saturn, between 1800 and 2050. Dates outside that are marked "Lower accuracy". Before 3000 BC and after 3000 AD there is no data: orbits keep their last shape, planets go round at their average speed, and the date is marked "Approximate".
- **Moons:** within about 0.25° of Horizons between 1800 and 2050, except Mimas (about 1°), Miranda and Enceladus (about 0.5°).
- **Stars:** direction, distance, magnitude and colour are from the HYG catalogue. Temperature and radius are estimates: usually within 20% for the ones checked, but Betelgeuse comes out at half its published size. They move at their measured speeds, in straight lines, for a million years either way. After that they are held still, because their real paths would bend. For about 88,000 of them only the motion across the sky has been measured. 25 have impossible speeds, so their distances must be wrong, and they do not move.
- **Generated stars:** types occur as often as HYG counts them near the Sun. None is within 25 parsecs of the Sun or brighter than magnitude 8 from here, so the naked-eye sky stays real.
- **Milky Way:** its size, discs and nearer arms follow published measurements. The bar's length and the far side are guesses. The glow is brightened, and dust does not dim single stars. It turns as one plate, at the speed measured at the Sun: once in 216 million years. Really the inner stars take less time and the arms have a speed of their own.
- **Generated planets:** none is a known planet, including those around real stars. Their ground, seas, clouds and sky are generated too.
- **Real ground:** Earth, the Moon, Mars and Mercury use measured heights every 5 to 10 km. Anything smaller is generated, so close-up hills and valleys will not match a map. Peaks are smoothed: Everest is about 2,300 m too low.
- **Other solid worlds:** the colour map is real where one exists, and the heights are generated. The ground of Venus is all generated.
- **Skies:** Earth's air uses published values with simplified scattering. All other skies are likenesses.
- **Giants:** there is no ground. Descent ends in haze.
- **Not in the landscape:** trees, buildings, rivers and shadows cast by mountains. Clouds are flat layers. Dry land below sea level is drawn at sea level, and Earth beyond 85° latitude is filled in.
- **Other galaxies:** all generated, and so is how fast they turn. Real neighbours such as Andromeda are not included, and the space within 5 Mpc is left empty.
- **Black hole:** the mass and place of Sagittarius A* are measured. Light from the stars and galaxy behind it is bent as relativity says for a hole that does not spin. Nearby planets and moons are not bent, and the effect fades out 50 to 90 horizon radii away. The disc is a likeness: the real gas is very faint. You cannot go inside.
- **Pulsars:** place, distance, spin period and spin axis are measured. The beams are made up and turn once in 5 seconds, because the real 11 to 30 turns a second would only flicker.
- **Nebulae:** place, distance and size on the sky come from a catalogue. Their shape, depth and tilt are generated and do not match photographs, and they are as bright as in a long exposure. The Veil, Lagoon and Rosette are missing, because no distance with a source was found.
- **Sandbox:** Newton's gravity between the Sun's stand-in, the eight planets and the Moon. Other moons keep their old orbits. Only gravity and light change, not weather or life. Time runs at most about 100 years a second, and about 1 for the heaviest hole. The helper light is not real and can be switched off.
- **Crowded places:** near a galaxy's centre the faintest stars are left out and only the glow shows them.
- **Fast time:** from real time to 10 million years a second. Whatever would go round more than three times a second is held still and marked "Too fast to show", as it would only flicker. Stars are not born and do not die, and the clock stops a billion years from now.
- **Links and saved places:** they keep position, direction and date. If the generator changes in a later version, generated stars, planets and ground can differ, and the app says so. Saved places stay in the browser they were saved in.
- **Search:** generated stars and galaxies are found only while you are near them.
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
| / | Search |
| P | Photo mode, Esc to leave |

On touch screens: tap selects, double-tap goes there, the Descend button lands, left stick moves, one finger looks, twist rolls, pinch or the ruler changes speed.
