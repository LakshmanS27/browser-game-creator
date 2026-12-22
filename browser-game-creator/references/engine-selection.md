# Engine & Delivery Mode Selection

## Table of Contents

1. [2D Engine Decision Matrix](#2d-engine-decision-matrix)
2. [3D Engine Decision Matrix](#3d-engine-decision-matrix)
3. [Delivery Mode: zero-build vs vite-ts](#delivery-mode-zero-build-vs-vite-ts)
4. [Verified Pinned CDN Examples](#verified-pinned-cdn-examples)
5. [When NOT to Reach for a Heavy Engine](#when-not-to-reach-for-a-heavy-engine)

---

## 2D Engine Decision Matrix

Pick the lightest renderer that covers the game's sprite count, physics, and shader requirements.

| Criterion | Canvas 2D (`canvas2d`) | PixiJS v8 (`pixijs`) | Phaser 3 (`phaser`) |
| --- | --- | --- | --- |
| **Best Fit** | Arcade, puzzle, platformer, geometric/neon action, custom procedural vector art | High-sprite-count bullet hell, particle-heavy roguelites, custom WebGL/WebGPU filters | Multi-scene tilemap games, built-in Arcade/Matter physics, tween/camera/audio batteries-included |
| **Sprite Budget @ 60 fps** | ~100–300 dynamic shapes/sprites | 5,000–50,000+ batched GPU sprites | 1,000–5,000 GPU sprites (WebGL renderer) |
| **Dependencies** | Zero (native browser API) | Single ESM bundle (`pixi.js`) | Single ESM/UMD bundle (`phaser`) |
| **Physics** | Custom deterministic AABB/circle/SAT in `sim/` | Custom `sim/` or Rapier 2D | Built-in Arcade Physics (fast AABB) or Matter.js (rigid bodies) |
| **Startup & Bundle** | Instant, ~0 KB overhead | Fast (~200 KB+ gzipped) | Heavier (~350 KB+ gzipped); scene lifecycle boilerplate |
| **Default Recommendation** | **Default for 2D** unless sprite count > 500 or custom GPU shaders are required | Use when WebGL batching, blend modes, or thousands of particles matter | Use when tilemaps + built-in collision/tweens/scenes speed up a multi-level game |

---

## 3D Engine Decision Matrix

| Criterion | Three.js (`threejs`) | React Three Fiber (R3F) | Babylon.js (`babylonjs`) | WebGPU (Three.js / Babylon WebGPU) |
| --- | --- | --- | --- | --- |
| **Best Fit** | Custom 3D arcade, flight, runner, FPS/TPS, procedural meshes, full loop control | React-heavy UI/configurator apps that already embed a React tree | Full 3D engine with built-in PBR, GUI, Havok physics plugin, inspector, WebGPU backend | Compute-heavy particles/instancing, where WebGPU support in the target browsers is confirmed |
| **Loop Control** | Direct `requestAnimationFrame` + `sim/` decoupling | `useFrame` tied to React tree lifecycle; requires care to avoid re-renders | `engine.runRenderLoop()` or manual fixed-step wrapper | Async adapter/device init + fallback to WebGL2 mandatory |
| **Physics Integration** | Custom raycast/AABB or `@dimforge/rapier3d-compat` | `@react-three/rapier` | Built-in physics plugin (`@babylonjs/havok`) or custom `sim/` | Same as Three.js / Babylon.js |
| **Default Recommendation** | **Default for 3D** — smallest mental overhead, zero framework lock-in, clean `zero-build` ESM | Avoid for twitch/action games unless React UI state dominates | Use when built-in shadows/PBR/inspector/Havok or native WebGPU fallback is wanted | Only use when compute shaders or >50k GPU instances are required, with WebGL2 fallback |

---

## Delivery Mode: `zero-build` vs `vite-ts`

| Dimension | `zero-build` (Native ESM + Import Map) | `vite-ts` (Vite + TypeScript) |
| --- | --- | --- |
| **When to Choose** | Single-session prototypes, instant shareable demos, minimal file tree (`index.html` + `src/`), no `npm install` latency | Multi-level games, strict TypeScript types across modules, `@dimforge/rapier2d-compat` / `rapier3d-compat`, unit-tested `sim/` |
| **How It Runs** | Any static HTTP server (`python3 -m http.server`) | `npm install` + `npm run dev` / `npm run build` |
| **External Libraries** | Pinned exact semver CDN URLs via `<script type="importmap">` | Pinned versions in `package.json` bundled locally by Vite |
| **Offline / CI Reliability** | Requires network access for CDN imports unless self-hosted | Fully self-contained bundle after `npm install` (`dist/`) |
| **Default Rule** | Default when the user asks for an HTML game, quick prototype, or single-folder demo | Default when the user asks for TypeScript, Vite, Rapier WASM physics, or modular architecture |

---

## Verified Pinned CDN Examples

Versions below were current or line-latest and resolving on jsDelivr as of December 2026; check `npm view <pkg> version` before pinning newer ones, and re-run the playtest after any bump.

Always pin exact `major.minor.patch` semver versions in `zero-build` import maps. Never use `@latest` or bare unversioned URLs because upstream major releases break live demos silently.

### Three.js (`0.188.0`) with Addons

```html
<script type="importmap">
  {
    "imports": {
      "three": "https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.js",
      "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/"
    }
  }
</script>
```

### PixiJS v8 (`8.24.0`)

Note: PixiJS v8 initialization is asynchronous (`const app = new Application(); await app.init({ ... })`).

```html
<script type="importmap">
  {
    "imports": {
      "pixi.js": "https://cdn.jsdelivr.net/npm/pixi.js@8.24.0/dist/pixi.min.mjs"
    }
  }
</script>
```

If an environment needs dependencies pre-bundled into a single ESM endpoint, `https://cdn.jsdelivr.net/npm/pixi.js@8.24.0/+esm` is an explicit alternative.

### Phaser 3 (`3.90.0`)

Phaser 4 is released with a new renderer and API changes. The notes in this skill target Phaser 3; if you choose 4, read its migration guide first.

Include the pinned UMD script directly (exposes global `Phaser`):

```html
<script src="https://cdn.jsdelivr.net/npm/phaser@3.90.0/dist/phaser.min.js"></script>
```

Or use the pinned ESM build via an import map:

```html
<script type="importmap">
  {
    "imports": {
      "phaser": "https://cdn.jsdelivr.net/npm/phaser@3.90.0/dist/phaser.esm.js"
    }
  }
</script>
```

### Babylon.js (`9.40.0`)

Use `--mode vite-ts` and install `@babylonjs/core@9.40.0`, importing granular sub-paths (`@babylonjs/core/Engines/engine.js`, `@babylonjs/core/scene.js`) to keep the bundle small. Do not map it through jsDelivr's `+esm` endpoint: that build fails for this package (HTTP 500).

---

## When NOT to Reach for a Heavy Engine

1. **Do not use Phaser or PixiJS for a simple 2D arcade game (<300 entities).** Pure Canvas 2D renders crisp vector/neon shapes, gradients, shadows, and cached offscreen sprites at 60 fps with zero network dependencies and instant startup.
2. **Do not use Phaser just for its game loop if you already want deterministic headless `sim/`.** Phaser's `Scene.update(time, delta)` passes variable `delta` and couples physics tightly to Phaser GameObjects; if you need strict `window.advanceTime(ms)` determinism, pure `Canvas 2D` or `PixiJS` + custom `sim/` is cleaner.
3. **Do not use React Three Fiber for pure action/arcade games.** Wrapping a 60 fps loop inside React component state risks accidental reconciliation stalls and makes deterministic stepping outside React awkward. Use vanilla `Three.js` with a lightweight HTML/CSS HUD overlay instead.
4. **Do not pull in Rapier/Matter physics when simple AABB, circle-vs-circle, or swept raycasts suffice.** Full rigid-body solvers add WASM load latency, non-trivial reset semantics, and overkill tuning for platformers, space shooters, or grid puzzles.
