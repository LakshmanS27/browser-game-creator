# UI, Unified Input, Safe Storage, and Browser Playtest Verification

## Table of Contents

- [HUD Hierarchy & Safe-Area Layout](#hud-hierarchy--safe-area-layout)
- [Explicit UI Anti-Patterns](#explicit-ui-anti-patterns)
- [Unified Input & Intent Mapper](#unified-input--intent-mapper)
  - [Semantic Intent Shape](#semantic-intent-shape)
  - [Keyboard + Blur Reset + Scroll Prevention](#keyboard--blur-reset--scroll-prevention)
  - [Mouse, Pointer Capture & PointerLock](#mouse-pointer-capture--pointerlock)
  - [Touch Virtual Joystick & Action Buttons](#touch-virtual-joystick--action-buttons)
  - [Gamepad API Polling](#gamepad-api-polling)
- [Safe `localStorage` Wrapper](#safe-localstorage-wrapper)
- [Browser Playtest Verification Loop](#browser-playtest-verification-loop)
  - [Observability & Deterministic Stepping Hooks](#observability--deterministic-stepping-hooks)
  - [Step-by-Step Playtest Protocol](#step-by-step-playtest-protocol)

---

## HUD Hierarchy & Safe-Area Layout

A browser game is a full-bleed interactive canvas first and a document second. Keep the viewport locked and reserve HUD real estate only along the perimeter:

```css
html, body {
  margin: 0;
  width: 100%;
  height: 100dvh;
  overflow: hidden;
  background: #070b14;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}

.hud-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  padding:
    max(12px, env(safe-area-inset-top))
    max(14px, env(safe-area-inset-right))
    max(12px, env(safe-area-inset-bottom))
    max(14px, env(safe-area-inset-left));
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.hud-interactive {
  pointer-events: auto;
}
```

Organize HUD elements into three strict tiers:

1. **Tier 1 — Peripheral Telemetry (always visible during play):** Score, best score, multiplier/wave, HP/shield pips, mute/pause buttons. Pin to top-left and top-right corners (`<= 10%` of viewport height). Use `font-variant-numeric: tabular-nums` so fast-changing counters never jitter horizontally.
2. **Tier 2 — Transient Diegetic Feedback (ephemeral):** Floating `+100` popups, wave banners, screen-edge damage vignette, or combo callouts rendered directly on the canvas or fading out within `600-1200ms`.
3. **Tier 3 — Modal State Overlays (`title`, `paused`, `gameover`, `victory`):** Compact centered card with clear primary action (`Play`, `Resume`, `Play Again`) and single-line control hint. Leave the live or dimmed game world visible behind the card rather than covering the screen with an opaque marketing page.

---

## Explicit UI Anti-Patterns

Avoid these common failures during browser game generation and review:

- **Generic SaaS/dashboard cards covering the playfield:** Never wrap the canvas in multi-column sidebars, stat tables, accordion FAQs, or stacked KPI cards that shrink the playable arena or force scrolling.
- **Fake touch buttons without bound intents:** Never render on-screen D-pad or action buttons as decorative HTML or CSS-only placeholders; every visible button must dispatch a real `pointerdown` / `pointerup` / `pointercancel` intent into the same input state read by the simulation.
- **Unclamped numeric reflow:** Score and timer readouts without `tabular-nums` (or monospace digits) shift neighboring badges every frame.
- **Scroll-hijacking keys:** Listening to `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, or `Space` without calling `e.preventDefault()` causes page jitter or accidental button re-triggering.
- **Stuck inputs on focus loss:** Forgetting `window.addEventListener('blur', clearKeys)` leaves the player running off-cliff if the user Alt-Tabs while holding a key.
- **Blocking browser dialogs:** Never call `window.alert()`, `confirm()`, or `prompt()` during gameplay; use canvas/DOM overlays instead.

---

## Unified Input & Intent Mapper

Decouple **raw hardware events** from **simulation intents** so keyboard, mouse, touch, and gamepad all feed one deterministic snapshot per fixed tick.

### Semantic Intent Shape

```ts
export interface InputIntent {
  moveX: number;       // clamped [-1, 1]
  moveY: number;       // clamped [-1, 1]
  lookDeltaX: number;  // accumulated pointer/mouse delta (consumed per tick)
  lookDeltaY: number;
  dashPressed: boolean;
  dashJustPressed: boolean;
  pauseJustPressed: boolean;
  restartJustPressed: boolean;
}
```

### Keyboard + Blur Reset + Scroll Prevention

```js
const BLOCKED_KEYS = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "
]);
const heldKeys = new Set();

window.addEventListener("keydown", (e) => {
  if (BLOCKED_KEYS.has(e.code) || BLOCKED_KEYS.has(e.key)) {
    e.preventDefault();
  }
  heldKeys.add(e.code);
}, { passive: false });

window.addEventListener("keyup", (e) => {
  heldKeys.delete(e.code);
});

window.addEventListener("blur", () => {
  heldKeys.clear();
});
```

Normalize diagonal keyboard vectors (`Math.hypot(vx, vy) > 1`) so diagonal movement is never `1.414x` faster than cardinal movement.

### Mouse, Pointer Capture & PointerLock

- **2D Aim / Drag:** Convert pointer coordinates relative to the canvas CSS box, not `window.innerWidth`:
  ```js
  const rect = canvas.getBoundingClientRect();
  const normX = (e.clientX - rect.left) / rect.width;
  const normY = (e.clientY - rect.top) / rect.height;
  ```
  Use `canvas.setPointerCapture(e.pointerId)` on drag start so fast swipes outside the canvas still receive `pointerup`.
- **3D Camera / Look:** Request PointerLock inside a direct user click/play transition (`canvas.requestPointerLock?.()`), guard against rejections via `pointerlockerror`, and always provide an orbital/keyboard look fallback when PointerLock is unavailable (e.g., headless browsers or mobile touch).

### Touch Virtual Joystick & Action Buttons

Track individual fingers by `e.pointerId` rather than global touch flags:

```js
class VirtualStick {
  constructor(el, maxRadius = 42, deadzone = 0.14) {
    this.el = el;
    this.maxRadius = maxRadius;
    this.deadzone = deadzone;
    this.pointerId = null;
    this.originX = 0;
    this.originY = 0;
    this.x = 0;
    this.y = 0;

    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (this.pointerId !== null) return;
      this.pointerId = e.pointerId;
      el.setPointerCapture(e.pointerId);
      const rect = el.getBoundingClientRect();
      this.originX = rect.left + rect.width / 2;
      this.originY = rect.top + rect.height / 2;
      this.update(e.clientX, e.clientY);
    });

    el.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.pointerId) return;
      this.update(e.clientX, e.clientY);
    });

    const release = (e) => {
      if (e.pointerId !== this.pointerId) return;
      this.pointerId = null;
      this.x = 0;
      this.y = 0;
    };
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
  }

  update(cx, cy) {
    const dx = cx - this.originX;
    const dy = cy - this.originY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, this.maxRadius);
    const mag = clamped / this.maxRadius;
    if (mag < this.deadzone || dist === 0) {
      this.x = 0;
      this.y = 0;
      return;
    }
    const scaled = (mag - this.deadzone) / (1 - this.deadzone);
    this.x = (dx / dist) * scaled;
    this.y = (dy / dist) * scaled;
  }
}
```

### Gamepad API Polling

Poll `navigator.getGamepads?.()` once per simulation step:
- Apply a radial deadzone (`0.15`) to axes `[0, 1]` before merging with keyboard/touch axes (`clamp(-1, 1)`).
- Compare `pad.buttons[i].pressed` against the previous tick's boolean array to synthesize `justPressed` edges for jump/dash/pause.

---

## Safe `localStorage` Wrapper

Sandboxed iframes, strict privacy extensions, and full storage quotas throw `SecurityError` or `QuotaExceededError` on bare `localStorage` calls. Always wrap storage access in `try { ... } catch` with an in-memory fallback:

```js
const memoryFallback = new Map();

export const safeStorage = {
  get(key, fallback = null) {
    try {
      const value = window.localStorage.getItem(key);
      return value !== null ? value : (memoryFallback.get(key) ?? fallback);
    } catch {
      return memoryFallback.get(key) ?? fallback;
    }
  },
  set(key, value) {
    const serialized = String(value);
    memoryFallback.set(key, serialized);
    try {
      window.localStorage.setItem(key, serialized);
      return true;
    } catch {
      return false;
    }
  }
};
```

---

## Browser Playtest Verification Loop

### Observability & Deterministic Stepping Hooks

Every generated game must expose two lightweight globals on `window`:

1. **`window.render_game_to_text()`**: Returns a compact JSON string with `title`, `mode` (`"title" | "playing" | "paused" | "gameover"`), `seed` (overridable via `?seed=`), `tick`, `simTime`, `score`, `bestScore`, `coords`, `bounds`, `player`, and `entities` (each tagged with `kind`). This lets headless QA scripts assert state transitions without brittle pixel scraping.
2. **`window.advanceTime(ms)`**: Takes the clock from `requestAnimationFrame`, then advances the fixed-timestep simulation deterministically in exact `FIXED_DT` ticks (`Math.floor((ms + 1e-6) / (FIXED_DT * 1000))`), calls `render()` once at the end, and returns `window.render_game_to_text()`.

### Step-by-Step Playtest Protocol

`scripts/playtest_game.mjs` automates the generic part of this protocol (schema, seed, manual clock, determinism, movement, pause, blur, game over, restart, HiDPI, mobile start, console and network errors) and saves screenshots:

```bash
npm i -D playwright && npx playwright install chromium   # once, in the game folder
node <skill-dir>/scripts/playtest_game.mjs ./my-game --out ./playtest-shots
```

It assumes `Enter` starts and restarts, `ArrowRight` moves toward `+x` (`player.x` increases), and `KeyP` pauses. If the game uses other controls (a platformer with auto-run, a pointer-only puzzle), treat the affected `FAIL`s as expected, say so in the report, and test those flows by hand. Collision, scoring, audio, and visual quality are never covered by the script.

For the rest, run this loop against a local HTTP server (`python3 -m http.server` or `npm run dev`) using Playwright or Chrome DevTools:

1. **Preflight Static Audit:** Run `python3 scripts/audit_game.py <project-dir> --strict` and resolve all errors/warnings before opening the browser.
2. **Boot & Title Inspection:** Load the page (optionally with `?seed=42`) at desktop (`1280x720`) and mobile (`390x844`, DPR `2`). Assert zero `console.error`, zero `pageerror`, and zero failed network requests. Capture a title screenshot and verify `JSON.parse(window.render_game_to_text()).mode === "title"` alongside valid `seed`, `tick`, `simTime`, `coords`, and `entities`.
3. **Title-to-Play & Audio Unlock:** Click the primary Start button (or press `Enter`/`Space`, blurring toolbar buttons on click). Assert `mode === "playing"` and `audio.state === "running"` (when Web Audio is enabled).
4. **Input & Physics Determinism:** Hold movement keys or dispatch pointer drag on the touch stick, call `const snap = JSON.parse(window.advanceTime(500))`, and verify `tick` advanced by `30`, `simTime` advanced by `0.5`, and `player` moved in the expected direction inside `bounds`.
5. **Collision, Scoring & Feedback:** Advance toward a collectible entity from `entities` in `render_game_to_text()`, verify `score` and `bestScore` update in both snapshot and DOM HUD.
6. **Hazard, Loss & Clean Restart:** Trigger damage until `mode === "gameover"`, confirm accidental `Space`/`Enter` within `0.25 s` does not immediately skip Game Over, capture screenshot, trigger Restart (`R` or Play Again), and verify `score === 0`, `tick === 0`, `simTime === 0`, `player.alive === true`, full HP restored, and (in Three.js) no leftover meshes or rising draw-call counts.
7. **Visual Sign-Off:** Inspect captured desktop and mobile screenshots for clipped HUD text, overlapping buttons, or blurry non-HiDPI canvas edges.
