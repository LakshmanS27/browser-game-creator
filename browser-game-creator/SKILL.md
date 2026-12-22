---
name: browser-game-creator
description: Builds, audits, and playtests 2D and 3D browser games (Canvas 2D, PixiJS, Phaser, Three.js, Babylon.js) as zero-build HTML or Vite TypeScript projects, with fixed-timestep simulation, procedural art and audio, HUD, touch input, and headless-browser verification. Use when asked to create, extend, fix, audit, or playtest a browser game, HTML5 canvas game, WebGL/WebGPU game, or arcade game in HTML. Not for Unity, Unreal, Godot, native apps, charts, or marketing pages.
---

# Browser Game Creator

Build playable 2D and 3D browser games and prove they work in a real browser.

Script paths below are relative to this skill's directory. Run them with that directory's full path while your working directory is the user's project.

## Defaults

For an open-ended prompt, state the chosen defaults in two lines and build. Ask a question only when requirements contradict each other.

| Parameter | Default When Unspecified |
| --- | --- |
| Genre / core loop | Survival/dodger or platformer, matching the prompt's verb |
| Dimension | `2d` (`3d` for 3D, Three.js, Babylon, FPS, or flight) |
| Visual style | High-contrast geometric shapes on a dark background |
| Delivery mode | `zero-build`; `vite-ts` for TypeScript, multi-file, or physics-engine projects |
| Input | Keyboard (`WASD`/arrows, `Space`, `Enter`) and pointer; touch controls on coarse pointers |

## Existing game

To fix, extend, or audit a game that already exists, do not scaffold over it. Run step 7 first to see what is broken, keep the project's structure and controls, make the change, then run step 7 again. Add the QA hooks if they are missing and the user wants the game changed.

## Workflow

### 1. Choose engine and mode
Read `references/engine-selection.md`. Take the lightest engine that does the job: Canvas 2D for 2D and Three.js for 3D unless there is a concrete reason otherwise.

### 2. Scaffold
```bash
python3 scripts/scaffold_game.py --dim 2d --engine canvas2d --mode zero-build \
  --name <slug> --title "<Title>" --out <dir>
```

| `--dim` / `--mode` | What you get |
| --- | --- |
| `2d` zero-build | One `index.html`, Canvas 2D |
| `3d` zero-build | One `index.html`, Three.js from a pinned CDN |
| `2d` vite-ts | Pure `sim/` plus Canvas 2D view |
| `3d` vite-ts | The same `sim/` (a flat plane) plus Three.js view; add height or physics in `sim/` |

`--engine phaser|pixijs|babylonjs` adds notes only: **no code for those engines is generated**, so write that view layer yourself. React Three Fiber is not scaffolded. Without Python, copy from `assets/templates/`.

The starters are a working arena-survival game, not the deliverable. Replace the rules, entities, art, text, and colors with the requested game, and keep the loop, input, storage, audio unlock, and QA hooks. Do not ship "collect orbs, dodge squares" with a new title.

### 3. Lock the design
Read `references/architecture-and-loop.md`. Write down the core verb, the goal, the fail state, and what gets harder over time. Compute physics and camera constants instead of guessing:

```bash
python3 scripts/calc_game_math.py jump --apex 128 --time-to-apex 0.32 --fall-multiplier 1.7
python3 scripts/calc_game_math.py timestep --hz 60 --max-frame-ms 50 --max-substeps 5
python3 scripts/calc_game_math.py spring --freq 8 --damping-ratio 0.85
python3 scripts/calc_game_math.py fov --target-width 32 --target-height 18 --fov-deg 60 --aspect 1.7778
```

Jump numbers assume continuous motion; a 60 Hz semi-implicit Euler step peaks a few percent low, so verify reachable platform heights in the browser.

### 4. Build gameplay
Read only the guide for your dimension: `references/2d-systems.md` or `references/3d-systems.md`. Rules, collisions, and progression live in the simulation on a fixed `1/60` step; rendering only reads state.

### 5. Feel, art, and audio
Read `references/juice-audio-and-procedural.md`. Add hit feedback, particles, squash and stretch, procedural art, and synthesized sound.

### 6. HUD, controls, and QA hooks
Read `references/ui-input-and-playtest.md`. Keep the HUD to the screen edges, bind every visible button, and keep `window.render_game_to_text()` and `window.advanceTime(ms)` on the same step function the game loop uses.

### 7. Verify
`assets/checklists/playtest-rubric.json` is the full checklist.

```bash
python3 scripts/audit_game.py <dir-or-html> --strict     # static, fix every finding
node scripts/playtest_game.mjs <dir|file|url> --out <shots-dir>   # real browser
```

For `vite-ts`, run `npm install && npm run build` first. The playtest needs `playwright` in the game folder. Then:

1. Open the screenshots and look for clipping, overlap, unreadable text, and an off-screen player.
2. Play what the script cannot: scoring, collisions, difficulty ramp, sound, and win conditions, driving `window.advanceTime(ms)` and reading `window.render_game_to_text()`.
3. Keep both hooks truthful as you add entities and state, or the checks pass while testing nothing.

If no browser is available, say the game is unverified in the browser. A passing static audit is not a playtest.

## Deliverable

1. The runnable game directory or HTML file, with how to start it (serve over HTTP, not `file://`).
2. A short report: audit result, playtest `PASS`/`FAIL`/`SKIP` lines, what you checked by eye and by hand, and what remains unverified.

## Do Nots

- **Unclamped `dt`**: a tab switch produces a huge step that tunnels through walls.
- **Per-frame allocation** (`new Vector3()`, array `splice` in hot loops): garbage-collection stutter.
- **Creating GPU resources per spawn**: share geometries and materials; dispose what you do create.
- **Audio before a user gesture**: browsers block it silently.
- **Decorative touch buttons, or buttons that keep focus**: dead controls, and `Space` re-triggers them.
- **Unpinned CDN URLs**: a later major release breaks the game without warning.
- **Claiming it works without running it**: shader errors, broken import maps, and dead transitions only show at runtime.
