# Architecture, Fixed-Timestep Loop & Determinism Contract

## Table of Contents

1. [Pure `sim/` vs `render/` Separation](#pure-sim-vs-render-separation)
2. [Fixed-Timestep Accumulator Loop & Pause-on-Blur](#fixed-timestep-accumulator-loop--pause-on-blur)
3. [Finite-State Machine (`boot` to `restart`)](#finite-state-machine-boot-to-restart)
4. [Zero-GC Object Pooling & Scratch Vectors](#zero-gc-object-pooling--scratch-vectors)
5. [Agent Observability & Determinism Contract](#agent-observability--determinism-contract)

---

## Pure `sim/` vs `render/` Separation

Separate simulation state and rules from DOM, Canvas, WebGL, and Web Audio side effects:

```text
src/
├── sim/
│   ├── prng.ts        # Mulberry32 seeded PRNG (no Math.random())
│   ├── state.ts       # Pure state structs, pools, constants
│   ├── step.ts        # stepSim(state, input, FIXED_DT) -> events[]
│   └── collision.ts   # Pure AABB / circle / raycast math
└── render/
    ├── renderer.ts    # Reads sim state + alpha; draws Canvas2D / Three.js
    ├── audio.ts       # Consumes sim events[] to trigger Web Audio SFX
    └── hud.ts         # Updates minimal DOM overlay only when values change
```

**Why:** Keeping `sim/` free of `window`, `document`, `canvas`, and `AudioContext` lets you step the game deterministically from `window.advanceTime(ms)`, unit tests, or headless Node checks without mocking WebGL.

Rules for the boundary:
- `stepSim(state, input, dt)` mutates only `state` (and returns/pushes transient event flags like `hit`, `score`, `jump`, `gameover` for audio/particles).
- `render(state, alpha)` **never** mutates gameplay positions, timers, cooldowns, or PRNG state.
- Store previous-tick positions (`prevX`, `prevY`) on moving entities so `render()` interpolates smoothly: `drawX = prevX + (x - prevX) * alpha`.

---

## Fixed-Timestep Accumulator Loop & Pause-on-Blur

Variable-`dt` physics drift at different monitor refresh rates (60 Hz vs 120 Hz vs 144 Hz) and tunnel through walls when a frame spikes. Run physics at a fixed `FIXED_DT = 1 / 60` (`0.01666667 s`) inside an accumulator with a strict clamp (`MAX_FRAME_DT = 0.05 s`, `MAX_SUBSTEPS = 5` per frame):

```js
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05; // 50 ms clamp prevents spiral-of-death & tunneling
export const MAX_SUBSTEPS = 5;

export function createLoop(simState, readInput, stepSim, render, onEvents) {
  let rafId = 0;
  let lastMs = 0;
  let accum = 0;
  let manualMode = false; // Set true during window.advanceTime() stepping

  function frame(nowMs) {
    rafId = requestAnimationFrame(frame);
    if (manualMode) {
      lastMs = nowMs;
      return;
    }
    if (lastMs === 0) {
      lastMs = nowMs;
      return;
    }
    let dt = (nowMs - lastMs) / 1000;
    lastMs = nowMs;
    if (dt < 0) dt = 0;
    if (dt > MAX_FRAME_DT) dt = MAX_FRAME_DT;

    accum += dt;
    let substeps = 0;
    while (accum >= FIXED_DT && substeps < MAX_SUBSTEPS) {
      const input = readInput();
      const events = stepSim(simState, input, FIXED_DT);
      if (events.length) onEvents(events);
      accum -= FIXED_DT;
      substeps++;
    }
    if (substeps === MAX_SUBSTEPS) accum = Math.min(accum, FIXED_DT);
    render(simState, accum / FIXED_DT);
  }

  function stepFixedMs(ms) {
    manualMode = true;
    const steps = ms <= 0 ? 0 : Math.floor((ms + 1e-6) / (FIXED_DT * 1000));
    for (let i = 0; i < steps; i++) {
      const events = stepSim(simState, readInput(), FIXED_DT);
      if (events.length) onEvents(events);
    }
    accum = 0;
    render(simState, 0);
  }

  // Pause simulation automatically on tab hide or window blur
  function onVisibilityChange() {
    if (document.hidden && simState.mode === "playing") {
      simState.mode = "paused";
    }
    lastMs = 0;
    accum = 0;
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  rafId = requestAnimationFrame(frame);

  return {
    stepFixedMs,
    /** Hand the clock back to requestAnimationFrame after manual stepping. */
    resume() {
      manualMode = false;
    },
    destroy() {
      cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}
```

---

## Finite-State Machine (`boot` to `restart`)

Model top-level flow as an explicit finite-state machine with guarded lowercase states (`"boot" | "title" | "playing" | "paused" | "gameover"`):

```text
boot ──(assets ready)──▶ title ──(Start / Space / Click)──▶ playing
                           ▲                                  │   ▲
                           │                       (P / Esc / │   │ (Resume)
                           │                        blur)     ▼   │
                           │                                 paused
                           │                                  │
                           └──────(Menu)─────── gameover ◀────┘ (Quit / HP <= 0)
                                                   │
                                        (restart / R / Enter)
                                                   ▼
                                             playing (reset)
```

Transition invariants:
- **`boot -> title`:** Complete procedural texture/mesh generation and canvas sizing before entering `title`.
- **`title -> playing`:** Reset PRNG with the active seed, zero `tick`, `simTime`, `score`, and entity pools, and unlock `AudioContext` on the initiating user gesture.
- **`playing -> paused`:** Freeze `sim/` stepping while preserving scene state; clear held movement keys so releasing keys while blurred does not leave stuck motion.
- **`playing -> gameover`:** Freeze player control, trigger death/end cue, update `bestScore` (if stored in memory/localStorage with `try/catch`), and wait at least `0.25 s` before accepting `restart` so a player mashing `Space` does not skip the Game Over screen accidentally.
- **`gameover -> restart (playing)`:** Call a single `resetSim(state, seed)` function that clears all active pool slots, timers, and camera shake without re-registering DOM listeners or allocating new GPU geometries/materials.

---

## Zero-GC Object Pooling & Scratch Vectors

Never allocate `{ ... }`, `[]`, or `new Vector3()` inside `stepSim()` or `render()`. Pre-allocate fixed-capacity pools and scratch objects at boot:

```js
export function createPool(capacity, factory) {
  const items = Array.from({ length: capacity }, (_, id) => {
    const item = factory(id);
    item.active = false;
    return item;
  });

  return {
    items,
    acquire() {
      for (let i = 0; i < items.length; i++) {
        if (!items[i].active) {
          items[i].active = true;
          return items[i];
        }
      }
      return null; // Hard cap prevents runaway memory growth
    },
    releaseAll() {
      for (let i = 0; i < items.length; i++) items[i].active = false;
    },
  };
}

// Pre-allocated scratch vectors for math inside stepSim() / render()
export const SCRATCH_V2 = { x: 0, y: 0 };
```

In Three.js, reuse module-level `const _v1 = new THREE.Vector3()`, `_v2 = new THREE.Vector3()`, and `_q1 = new THREE.Quaternion()` rather than allocating inside `stepSim` or `render`. For high-count 3D projectiles or particles, use `THREE.InstancedMesh` with a fixed `maxCount` and update `setMatrixAt` + `instanceMatrix.needsUpdate = true`.

---

## Agent Observability & Determinism Contract

Every generated game **must** expose three primitives on `window` (or inside `sim/prng`) so automated playtests and human debugging reproduce bugs identically.

### 1. Mulberry32 Seeded PRNG

Never call `Math.random()` inside `sim/`. Route all spawns, wave layouts, and enemy spread through a deterministic Mulberry32 generator:

```js
export function createRng(seed = 1337) {
  let t = seed >>> 0;
  return function nextFloat() {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
```

Reset `state.rng = createRng(state.seed)` inside `resetSim()`. Allow overriding seed via `?seed=42` in URL search params when present.

### 2. `window.render_game_to_text()`

Returns a compact JSON string describing current state so an agent can verify gameplay without pixel OCR:

```js
window.render_game_to_text = () =>
  JSON.stringify({
    title: simState.title,
    mode: simState.mode,           // "boot" | "title" | "playing" | "paused" | "gameover"
    seed: simState.seed,
    tick: simState.tick,           // Integer fixed-step counter
    simTime: Number(simState.simTime.toFixed(3)),
    score: simState.score,
    bestScore: simState.bestScore,
    coords: "top-left origin, +x right, +y down, px", // Or 3D right-handed meters
    bounds: { width: simState.width, height: simState.height },
    player: {
      x: Number(simState.player.x.toFixed(2)),
      y: Number(simState.player.y.toFixed(2)),
      vx: Number(simState.player.vx.toFixed(2)),
      vy: Number(simState.player.vy.toFixed(2)),
      hp: simState.player.hp,
      alive: simState.player.alive,
    },
    entities: collectActiveEntities(simState), // Active enemies, pickups, projectiles (cap ~50)
  });
```

Keep `render_game_to_text()` side-effect free: calling it twice on the same tick must return the exact same string.

### 3. `window.advanceTime(ms)`

Advances simulation deterministically in fixed `FIXED_DT` steps (`0` steps when `ms <= 0`) and renders the resulting frame:

```js
window.advanceTime = (ms) => {
  const safeMs = Math.max(0, Number(ms) || 0);
  loop.stepFixedMs(safeMs);
  return window.render_game_to_text();
};
```

Requirements for `window.advanceTime(ms)`:
- Must execute the **exact same** `stepSim(state, input, FIXED_DT)` path as `requestAnimationFrame`.
- The first call (including `advanceTime(0)`) takes the clock away from `requestAnimationFrame`, which keeps rendering but stops stepping. Without this, real frames add ticks between test calls and no two runs match. `window.resumeRealtime()` hands the clock back.
- Window `blur` and `visibilitychange` move `playing` to `paused`.
- Ignore `KeyboardEvent.repeat` for pause, restart, mute, and dash actions.
- Particles and other cosmetics draw from a second PRNG (or `Math.random()` in `render/`), so adding an effect never changes gameplay.
- Calling `advanceTime(1000)` advances `60` ticks (`simTime += 1.0`) regardless of host CPU speed or tab throttling.
- Returns the updated `render_game_to_text()` snapshot (or resolves cleanly if async rendering is used) so playtest harnesses can assert state changes immediately after each step.
