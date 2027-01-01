# Cosmos: PLAN.md

## Context
Cosmos is a browser-only 3D universe explorer. You can fly without a cut from a planet's surface to other galaxies. The branding, UI and code are original, and content is always labelled Real or Procedural. The workspace is empty, so this is a from-scratch build in seven phases, each ending in a stop for your go-ahead.

**Status:** All seven phases are built.

## Findings that shape the plan
| Checked | Result | Consequence |
|---|---|---|
| Package versions | `postprocessing` 6.39.6 requires `three` < 0.188; latest three is 0.188.0 | Pin `three` and `@types/three` to 0.187.0 |
| HYG catalog | v4.1 CSV (34 MB) is reachable on GitHub, CC BY-SA 4.0. Newer versions live on Codeberg, which is blocked here | Use v4.1. The derived binary is also CC BY-SA 4.0, stated separately from the code licence |
| NASA/JPL, Solar System Scope | Allowed since Phase 2 through a separate "Cosmos" environment | Seven small moons have no openly licensed global map and use labelled placeholders |
| GPU | None in this container | I can test correctness and take software-rendered screenshots. **I cannot verify 60/30 fps; you need to, on real devices** |

## Architecture

### Layers
- `src/engine`: pure TypeScript simulation. No React (enforced by a test) and no three imports in `core`, `sim` or `procgen`, so these run in Node tests and workers.
- `src/render`: three.js objects, shaders and passes. Reads engine state.
- `src/ui` and `src/app`: React HUD, panels and canvas mounting.
- One `useFrame` runs in fixed order: input → time → ephemeris → camera/frame switch → streaming → camera-relative transforms → render passes.
- Per-frame state lives in mutable engine objects. A 10 Hz sampler copies a small snapshot into Zustand. UI actions reach the engine through a command queue.

### Reference frames and precision
| Frame | Unit | Float64 step size at a typical position |
|---|---|---|
| Universe | Mpc | ~0.003 AU at 100 Mpc |
| Galaxy | parsec | ~28 km at the Sun's distance from the centre |
| Star system | km | ~0.03 mm at 1 AU, ~1 mm at 50 AU |
| Planet (inertial, or rotating near the ground) | m | nanometres at Earth's radius |

- A position is `{frameId, x, y, z}` in float64. The camera lives in the deepest frame containing it. Switching has hysteresis and preserves world position, velocity and orientation.
- Object-minus-camera is computed on the CPU through the lowest common ancestor frame, and only then cast to float32. The three.js camera always stays at (0,0,0).
- Star chunks store sector-local float32 positions, with a CPU-computed sector offset. That is too coarse close up, so the nearest stars are drawn individually from float64.
- Orbit lines are sampled more densely around the body, so the line passes through the planet instead of cutting a chord beside it.

### Depth: logarithmic buffer plus a depthless background pass
1. **Background pass:** galaxies, stars and nebulae in their own units, with no depth writes.
2. **Main pass:** planets, moons, terrain and orbit lines in metres, with a logarithmic depth buffer.

**Why:** log depth resolves about 2 parts per million at any distance, from 0.1 m to beyond Neptune, in one pass. Splitting into near/far passes would cut through a planet when you stand on it and see its horizon. The background is separate because parsecs expressed in metres overflow float32 when squared.

**Cost:** writing depth per fragment disables early depth rejection, which hurts most on phones. We limit overdraw, and keep depth behind one module so reversed-Z can be trialled later where supported.

### Determinism
- Seed = integer hash (universe seed, sector x/y/z, object index, purpose) feeding a small PCG generator. A test bans `Math.random`.
- `Math.sin`, `exp` and `log` can differ between browsers, so generation uses integer operations, basic arithmetic, `sqrt` and our own approximations.
- Terrain height is computed on the CPU only and shared by mesh and collision. Shader noise is purely cosmetic.
- Shared URLs include a generator version, so old links warn instead of silently landing elsewhere.

### Streaming and memory
- A `ChunkManager` handles priority, cancellation, a per-frame upload budget and LRU eviction, with load/unload hysteresis.
- Workers return transferable buffers. No SharedArrayBuffer, so no special hosting headers.
- A `ResourceTracker` owns each chunk's GPU resources. Tests check that counts return to baseline after unload.

## Folder structure
```
./
  PLAN.md  CREDITS.md  README.md
  data/            hand-checked JSON; every value has a source
  scripts/         build-stars.ts, fetch-textures.ts
  public/data|textures/
  src/
    engine/
      core/        vec3d, quatd, frames, floatingOrigin, units, time, hash, rng
      sim/         kepler, ephemeris, rotation, nbody, flight, goTo, collision
      procgen/     galaxy, sectors, stars, systems, noise, terrain, biomes
      streaming/   ChunkManager, ResourceTracker, quadtree
      input/       keyboard, pointer, touch -> one intent object
      workers/     terrain, sector, nbody + typed protocol
      Engine.ts
    render/        passes/ bodies/ stars/ galaxy/ terrain/ atmosphere/ special/ shaders/
    ui/            hud/ panels/ debug/ touch/ store.ts
    app/           App.tsx, CosmosCanvas.tsx, error and loading screens
  tests/unit/  tests/e2e/
```

## Phases and exit criteria

**1. Foundation.** Setup, frames, floating origin, log depth, free-fly camera (mouse, WASD, roll, log-scale speed, touch), minimal HUD, basic debug overlay.
- *Done when:* a test scene 1 AU out shows metre-scale objects steady. A test compares the float32 pipeline with float64 ground truth and requires < 0.05 px error. A naive-mode toggle shows the jitter for contrast.

**2. Solar System.** JPL approximate elements for planets, a truncated lunar series for the Moon, JPL mean elements for major moons, IAU rotation. Time controls, orbit lines, labels, rings, Earth day/night, select and "Go to".
- *Done when:* positions match `astronomy-engine` (MIT, test-only) within stated tolerances. Outside the elements' valid dates the HUD says "Extrapolated".

**3. Stars.** Build script turns HYG into a compact binary plus a name index. GPU points use physical colour and brightness. Approaching a star loads its system.
- *Done when:* binary round-trip tests pass and constellations look right from Earth. The 203 naked-eye stars without a distance appear only in the sky seen from the Solar System. Fainter ones are dropped and counted.

**4. Procedural galaxy.** Density model (bulge, disk, arms, dust), an octree with bright stars in large cells and dim stars in small ones, planetary systems, galaxy sprites that resolve on approach.
- *Done when:* the same seed gives identical hashes in Node and Chromium, and spectral-type proportions are tested.
- A procedural star is rejected if it would look brighter from the Sun than HYG's completeness limit, so Earth's real sky gains no fake stars.

**5. Planet surfaces.** Cube-sphere quadtree with 33×33 patches built in workers. Neighbours differ by at most one level, with matching edge indices, shared-edge heights and short skirts. Biomes, precomputed-table atmosphere, clouds, oceans, ground collision.
- *Done when:* tests prove edge vertices match, including across cube faces, and a scripted orbit-to-ground descent has no gaps or popping.

**6. Special objects and sandbox.** Black hole, pulsar, nebulae, N-body in a worker with a symplectic integrator.
- *Done when:* energy drift is bounded in tests and shown in the UI. Swapping the Sun for an equal-mass black hole leaves the orbits unchanged, which is the correct physics.

**7. Polish.** Search, info panel, bookmarks (localStorage), share URL, screenshot mode, presets, adaptive resolution, loading and error screens, accessibility and mobile pass.

**After every phase:** type-check, lint, tests, build and browser smoke test; fix, commit, push; tell you how to test; wait.

## Closest feasible alternatives
| Request | What the browser allows |
|---|---|
| Whole galaxy of stars | Hundreds of billions cannot be drawn. Nearby stars are individual; the rest is a glow from the same density model |
| Real planets down to the ground | Global maps are kilometres per pixel at best. Close detail is procedural and labelled "Real map + procedural detail" |
| Landing on gas giants | No solid surface exists. Descent ends in cloud and haze at a set depth |
| Planets around real stars | Generated and labelled "Procedural". Real exoplanets need another dataset and are out of scope unless you ask |
| Black hole lensing | Real light bending for a non-spinning hole, applied to a captured background. Nearby objects are not lensed exactly |
| Pulsar spin | Fast pulsars flicker at 60 fps, so beams are slowed, with the true period shown |
| Volumetric clouds | High preset only; other presets use layered 2D clouds |
| Faster than light | A navigation aid with no relativistic visuals |
| N-body at any time speed | Speed is capped to keep the integration stable. Planets and the Moon by default; other moons are left out |
| Memory readout | JS heap is Chromium-only; elsewhere we show our own GPU memory estimate |

## Main risks
1. **Phone performance** (log depth, atmosphere, terrain). Mitigation: presets from Phase 1, dynamic resolution, and starting budgets of 300 draw calls / 1.5M triangles on laptop and 150 / 500k on phone. Needs your device testing from Phase 2.
2. **Frame switching glitches.** Mitigation: round-trip and continuity tests, plus scripted flights across every boundary.
3. **Terrain cracks and hitches.** Mitigation: exact shared-edge maths and capped uploads per frame.
4. **Shader differences between GPUs,** especially iOS. Mitigation: `highp` throughout, half-float fallbacks, visible shader errors.
5. **Data licensing and accuracy.** Mitigation: each file enters with its `CREDITS.md` entry; values without a source show "Unknown".
6. **Dependency drift.** Mitigation: exact versions and a lockfile. Linting uses `oxlint`, because `typescript-eslint` does not support TypeScript 7 yet.

## Defaults I chose (say so if you disagree)
- WebGL2, not WebGPU, because you asked for GLSL and `postprocessing`.
- `postprocessing` used directly, without its React wrapper, because we control pass order.
- Textures: NASA public domain first, Solar System Scope (CC BY 4.0) for gaps. Its artist-made maps are labelled as such.
- Distant galaxies are all procedural in Phase 4.
- Code licence: none until you choose one.

## Verification
- `npm run typecheck && npm run lint && npm test && npm run build`
- Playwright smoke test: load, fly, check for console and shader errors, take screenshots.
- `npm run dev` for hands-on testing, with a short checklist per phase.
- Phase 1 checklist: open the 1 AU scene, move slowly beside the 1 m cubes, toggle naive mode to see the jitter, scroll from m/s to beyond light speed, then try touch controls on a phone.

## Changes from the plan in Phase 2
- Moon orbits are fitted to JPL Horizons. JPL's own table of mean elements gave starting angles up to 160° off for Saturn's moons.
- The Moon and Earth's spin use Astronomy Engine at run time, not only in tests.

## Changes from the plan in Phase 3
- Red dwarfs take temperature and size from a table of measured dwarf stars. A formula from colour alone made Proxima Centauri several times too small.
- Star positions come from HYG's year-2000 coordinates. Its x, y, z columns disagree with them slightly for fast-moving stars.
- Constellation lines and a "Look at" action were added.

## Changes from the plan in Phase 4
- The Milky Way's glow is ray-marched from the same model that places its stars. It is drawn live at low resolution while flying, then stored as an all-round picture once the camera settles.
- Generated stars are kept below magnitude 8 as seen from the Sun, and at least 25 parsecs away.
- Work runs on two background threads, so that slow pictures do not hold up the stars.
- There is no general `ChunkManager` yet. Each band of star brightness reloads as a whole when the camera leaves its box. Phase 5 needs a finer one for terrain.

## Changes from the plan in Phase 5
- Terrain detail follows distance, and each square blends into its coarser neighbour. This replaces a split by on-screen error.
- The ocean is part of the ground squares. There is no separate `OceanView`.
- Clouds are one flat layer drawn with the sky. They do not swirl or cast shadows from mountains.
- The camera stays a little higher until fine ground has loaded, so coarse squares cannot cover it.
- Heights come from grids of 5 to 10 km. The ground is not shown for a world whose height file fails; it stays a smooth ball and the app says so.

## Added after Phase 5: deep time
- Time runs at up to 10 million years a second, within a billion years of today.
- JPL's planet formulas run away outside 3000 BC to 3000 AD. Shapes and tilts are kept as they are at the edge, and only the place on the orbit moves on.
- Orbits and days that repeat more than three times a second are held still. This also keeps the ground from flashing.
- The star file holds a velocity for every star. The graphics card and the engine use the same formula, so selecting and flying still work. Stars of one system share a velocity.
- Each galaxy's frame turns, with everything in it. A camera inside is carried round. From 14 to 22 kpc outwards it is gradually let go, so it sees the galaxy turn.
- Fixed on the way: near the ground, stars and the galaxy's glow were drawn along the world's turning axes, so they pointed the wrong way.

## Changes from the plan in Phase 6
- The sky behind a black hole is a cube picture of the background pass, redrawn one face per frame. Planets and other things in the main pass are therefore not bent.
- A black hole put in the Sun's place has no disc, since nothing feeds it. One as heavy as the Sun is 6 km wide, so its effect on light shows only from very close.
- Only the nebula that looks largest is drawn in full. The others are small pictures, redrawn when seen from a new side.
- Sandbox paths are worked out ahead in a worker. If the clock catches up with them it waits, so a wrong place is never shown.
- The galaxy's glow is now dimmed near the centre, where it used to fill the screen with white.

## Changes from the plan in Phase 7
- A link holds the frame, position, direction, target, date, cruise speed and sandbox. It sits after the `#`, which browsers do not send to a server. It is cleared from the address bar once opened, because the camera then moves on.
- Time always starts at normal speed when a place is opened, or stays paused if it was paused.
- A sandbox is not stored but worked out again from the day it began, so it can take some seconds to open.
- One test holds a sample of generated stars and planets. If it changes, `GENERATOR_VERSION` has to be raised, so that old links warn. It does not cover the ground.
- Search covers real places everywhere, but generated ones only nearby. Their names are made from where they are and cannot be looked up backwards.
- The quality presets choose between two levels of detail, plus how sharp the picture is. Clouds are layers in all of them.
- Controls moved into Settings, next to quality and "Jump instead of flying". The jump is on from the start for people who ask their system for less motion.
