# Cosmos

A browser-based 3D universe explorer. The architecture and roadmap are in [PLAN.md](PLAN.md); sources and licences are in [CREDITS.md](CREDITS.md).

**Status:** Phase 2 (Solar System). The Sun, 8 planets and 20 moons have real sizes, orbits and rotation. The background stars are placeholders until Phase 3. The Phase 1 precision test is at `?scene=test`.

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
npm run reference  # positions the unit tests compare with
```

## Accuracy
- **Planets:** within a few arcminutes of JPL Horizons, and up to about 10 for Saturn, between 1800 and 2050. Dates outside that are marked "Lower accuracy".
- **Moons:** within about 0.25° of Horizons between 1800 and 2050, except Mimas (about 1°), Miranda and Enceladus (about 0.5°).
- **Not shown yet:** shadows of moons on planets, and atmospheres.

## Controls
| Mouse and keyboard | |
|---|---|
| Click / double-click | Select / go there |
| G | Go to the selected body |
| Space, comma, full stop, Backspace | Pause, slower, faster, reverse time |
| Drag, or L to lock the mouse | Look |
| W A S D, R / F | Move, up / down |
| Q / E | Roll |
| Scroll, or - / = | Cruise speed |
| Shift / X | 10× boost / full stop |

On touch screens: tap selects, double-tap goes there, left stick moves, one finger looks, twist rolls, pinch or the ruler changes speed.
