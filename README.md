# Cosmos

A browser-based 3D universe explorer. The architecture and roadmap are in [PLAN.md](PLAN.md); sources and licences are in [CREDITS.md](CREDITS.md).

**Status:** Phase 1 (foundation). The app shows a test scene, not real astronomy yet.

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

## Controls
| Mouse and keyboard | |
|---|---|
| Drag, or L to lock the mouse | Look |
| W A S D, R / F | Move, up / down |
| Q / E | Roll |
| Scroll, or - / = | Cruise speed |
| Shift / X | 10× boost / full stop |

On touch screens: left stick moves, one finger looks, twist rolls, pinch or the ruler changes speed.
