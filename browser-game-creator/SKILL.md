---
name: browser-game-creator
description: Use when asked to "create a 2D browser game", "build a 3D Three.js game", make an "HTML5 canvas game", "playable web game", "arcade game in HTML", "WebGL/WebGPU game", "audit a browser game", or "playtest a web game" with Canvas 2D, Phaser, PixiJS, Three.js, or Babylon.js — covering zero-build HTML ESM prototypes and Vite TypeScript games, fixed-timestep physics, procedural audio/assets, HUDs, and browser playtesting. Do NOT use for Unity, Unreal, Godot, native mobile/desktop apps, static charts/diagrams, or non-game marketing landing pages.
---

# Browser Game Creator

Build deterministic, 60 fps playable 2D and 3D browser games from a clean architecture through live browser verification.

## Input Elicitation & Sensible Defaults

Extract these five decisions from the prompt. When a prompt is open-ended ("make an arcade space game"), state the chosen defaults in two lines and proceed directly to Phase 1 without asking clarifying questions; ask at most 1-2 questions only if requirements contradict each other.

| Parameter | Options | Default When Unspecified |
| --- | --- | --- |
| Genre / Core Loop | Dodger, platformer, twin-stick shooter, puzzle, racer | Action survival/dodger or platformer matching the prompt verb |
| Dimension | `2d`, `3d` | `2d` (pick `3d` if 3D, Three.js, Babylon, FPS, or flight is requested) |
| Visual Style | Geometric neon, retro pixel, stylized low-poly, minimal | High-contrast geometric dark-canvas palette with crisp silhouettes |
| Delivery Mode | `zero-build` (ESM HTML), `vite-ts` (Vite + TypeScript) | `zero-build` for single-session prototypes; `vite-ts` for multi-file/Rapier projects |
| Input Methods | Keyboard, mouse/pointer, touch controls | Keyboard (`WASD`/Arrows + `Space`/`Enter`) + mouse; add touch controls only when touch/mobile is requested or `pointer: coarse` |

## 7-Phase Workflow

Execute phases in order so architecture, math, and observability lock in before feature code grows.

### Phase 1: Select Engine & Delivery Mode
Read `references/engine-selection.md`. Choose the lightest engine that satisfies the prompt (`canvas2d`, `pixijs`, `phaser`, `threejs`, or `babylonjs`; R3F is manual-only and not scaffolded by `scaffold_game.py`) and lock `zero-build` vs `vite-ts`. Never reach for a heavy framework when pure Canvas 2D or core Three.js handles the scene cleanly.

### Phase 2: Lock Architecture & Physics Math
Read `references/architecture-and-loop.md`. Compute exact physics, camera, and timing constants with `scripts/calc_game_math.py` instead of estimating math in prose:

```bash
python3 scripts/calc_game_math.py jump --apex 128 --time-to-apex 0.32 --fall-multiplier 1.7
python3 scripts/calc_game_math.py timestep --hz 60 --max-frame-ms 50 --max-substeps 5
python3 scripts/calc_game_math.py spring --freq 8 --damping-ratio 0.85
python3 scripts/calc_game_math.py fov --target-width 32 --target-height 18 --fov-deg 60 --aspect 1.7778
```

Lock the `sim/` vs `render/` boundary, finite-state machine (`boot -> title -> playing -> paused -> gameover -> restart`), object pools, and observability contract (`window.render_game_to_text()`, `window.advanceTime(ms)`, Mulberry32 PRNG).

### Phase 3: Scaffold from Templates
Generate the project skeleton via `scripts/scaffold_game.py`:

```bash
python3 scripts/scaffold_game.py \
  --dim <2d|3d> \
  --engine <canvas2d|threejs|phaser|pixijs|babylonjs> \
  --mode <zero-build|vite-ts> \
  --name <slug> \
  --title "<Title>" \
  --out <dir>
```

If Python is unavailable, copy the closest starter manually from `assets/templates/` (`2d-canvas-zero-build/`, `3d-threejs-zero-build/`, or `vite-ts-modular/`) and replace project title and slug placeholders.

### Phase 4: Build Core Systems & Gameplay
Read **only** the dimension guide you need to save context:
- For 2D games, read `references/2d-systems.md`.
- For 3D games, read `references/3d-systems.md`.

Keep all gameplay rules, entity updates, collisions, and wave progression inside `sim/` running on the fixed-timestep accumulator (`FIXED_DT = 1/60`). Keep `render/` read-only with respect to simulation state.

### Phase 5: Add Game Feel, Procedural Assets & Audio
Read `references/juice-audio-and-procedural.md`. Add impact feedback (hit-stop, damped camera shake, pooled particle bursts, squash-and-stretch), procedural Canvas/WebGL textures or meshes (no broken external asset URLs), and Web Audio API synthesized SFX unlocked on the first user gesture.

### Phase 6: Wire HUD, Controls & Observability Hooks
Read `references/ui-input-and-playtest.md` and verify against `assets/checklists/playtest-rubric.json`.
- Keep the HUD minimal (score, health/lives, state badge, mute/pause toggle) so gameplay remains unobstructed.
- Blur focused UI buttons on click so `Space` or `Enter` never re-triggers a toolbar button mid-play.
- Expose `window.render_game_to_text()` and `window.advanceTime(ms)` wired directly to the same `stepSim(FIXED_DT)` function used by `requestAnimationFrame`.

### Phase 7: Static Audit & Live Browser Playtest Gate
Run the static auditor first and resolve every error:

```bash
python3 scripts/audit_game.py <dir-or-html> --strict
```

Then serve the build over a local HTTP server (for example `python3 -m http.server 4173` or `npm run dev` — never `file://`, which blocks ES modules and `importmap`) and playtest in a real or headless browser:
1. Assert zero console errors and zero uncaught page errors on load.
2. Call `window.render_game_to_text()` on `title`, drive real inputs + `window.advanceTime(ms)` into `playing`, capture screenshots across gameplay, force `gameover`, and trigger `restart`.
3. Confirm score, timers, entity pools, and state reset cleanly on restart.

## Worked Example: 2D Neon Platformer ("Pulse Runner")

Defaults applied: `2d`, `canvas2d`, `zero-build`, keyboard (`A/D` or `Left/Right`, `Space`/`W`/`Up` jump, `P` pause, `R` restart).

1. Compute jump and timestep parameters:

```bash
python3 scripts/calc_game_math.py jump --apex 128 --time-to-apex 0.32 --fall-multiplier 1.7
# -> gravity_up: 2500.0, gravity_down: 4250.0, jump_velocity: 800.0 (negate to -800 for Canvas 2D Y-down)
python3 scripts/calc_game_math.py timestep --hz 60 --max-frame-ms 50 --max-substeps 5
# -> FIXED_DT = 0.01666667, MAX_FRAME_DT = 0.05, MAX_SUBSTEPS = 5
```

2. Scaffold and implement `sim/` (fixed-step platformer physics, coyote time `0.10 s`, jump buffer `0.12 s`, hazard pool) + `render/` (glowing neon rects, camera look-ahead, pooled sparks):

```bash
python3 scripts/scaffold_game.py --dim 2d --engine canvas2d --mode zero-build \
  --name pulse-runner --title "Pulse Runner" --out ./pulse-runner
```

3. Run strict audit and verify `window.render_game_to_text()` in browser:

```bash
python3 scripts/audit_game.py ./pulse-runner --strict
```

Expected `window.render_game_to_text()` snapshot during `playing`:

```json
{
  "title": "Pulse Runner",
  "mode": "playing",
  "seed": 1337,
  "tick": 240,
  "simTime": 4.0,
  "score": 150,
  "bestScore": 300,
  "coords": "top-left origin, +x right, +y down, px",
  "bounds": { "width": 960, "height": 600 },
  "player": { "x": 312.4, "y": 420.0, "vx": 260, "vy": 0, "grounded": true, "hp": 3 },
  "entities": [
    { "id": 1, "kind": "spike", "x": 540, "y": 452, "w": 24, "h": 28 },
    { "id": 2, "kind": "orb", "x": 610, "y": 360, "r": 10 }
  ]
}
```

## Deliverable

Deliver:
1. The complete runnable game directory or standalone HTML entry point (plus `package.json` / `tsconfig.json` if `vite-ts`).
2. A concise verification report stating: `audit_game.py --strict` pass status, local server URL tested, browser console/page error count (`0`), screenshots/visual check summary, and verified `title -> playing -> gameover -> restart` transition results.

## Do NOTs (with the why)

- **Do not use unclamped `dt` in simulation updates** — tab switches or frame hitches produce multi-second `dt` spikes that tunnel players through floors and walls.
- **Do not allocate objects, arrays, or `new THREE.Vector3()` inside per-frame loops** — transient allocations trigger garbage-collection stutters that break 60 fps pacing.
- **Do not omit `.dispose()` on 3D geometries, materials, textures, or event listeners on teardown/restart** — unreleased GPU buffers leak VRAM and degrade frame rate after repeated restarts.
- **Do not start Web Audio before a user gesture or ignore `ctx.state === 'suspended'`** — browsers block un-unlocked audio silently and emit autoplay policy warnings.
- **Do not add fake or non-functional touch buttons, or leave DOM buttons focused during play** — dead controls break mobile usability and focused buttons hijack `Space`/`Enter` inputs.
- **Do not reference `@latest` or unpinned CDN URLs** — upstream major updates break `zero-build` imports silently after delivery.
- **Do not skip live HTTP-served browser playtesting** — static checks cannot catch WebGL shader errors, broken `importmap` resolution, or dead state transitions.

## Quality Bar

- **Framerate & Timing:** Targets 60 fps with `FIXED_DT = 1/60`, raw frame `dt` clamped `<= 0.05 s`, and accumulator step cap preventing spiral of death.
- **Rendering:** `devicePixelRatio` capped `<= 2`; canvas resizes cleanly without distorting aspect ratio or hitboxes.
- **Runtime Hygiene:** `0` console errors, `0` uncaught exceptions, `0` broken CDN/asset requests over HTTP.
- **Determinism & Reset:** `window.render_game_to_text()` and `window.advanceTime(ms)` reproduce identical ticks under a fixed seed; `gameover -> restart` restores clean initial state with zero leaked listeners or GPU objects.
