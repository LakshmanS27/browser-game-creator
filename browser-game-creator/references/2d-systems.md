# 2D Browser Game Systems Reference

Practitioner thresholds, math, and production patterns for HTML5 Canvas 2D and PixiJS v8 games.

## Table of Contents

- [1. HiDPI Canvas Sizing, Virtual Resolution & Pointer Mapping](#1-hidpi-canvas-sizing-virtual-resolution--pointer-mapping)
- [2. Collision Detection & Spatial Hash Broadphase](#2-collision-detection--spatial-hash-broadphase)
- [3. Platformer & Action Movement Feel](#3-platformer--action-movement-feel)
- [4. 2D Camera Systems & Pixel-Art Snapping](#4-2d-camera-systems--pixel-art-snapping)
- [5. Tilemaps, Sprite Atlases & Rendering Pipelines](#5-tilemaps-sprite-atlases--rendering-pipelines)

---

## 1. HiDPI Canvas Sizing, Virtual Resolution & Pointer Mapping

### Thresholds & Rules
- **DPR cap:** `const dpr = Math.min(window.devicePixelRatio || 1, 2);` — mobile devices with `dpr = 3` or `4` multiply fragment/fill-rate cost by `9x–16x` for imperceptible sharpness gains.
- **Logical virtual resolution:** Author gameplay in fixed logical units (e.g., `1280x720` for HD vector/hand-drawn, `480x270` or `320x180` for pixel art; both divide cleanly into 16:9).
- **Transform hygiene:** Always reset the transform at the start of every frame with `ctx.setTransform(dpr * scale, 0, 0, dpr * scale, offsetX * dpr, offsetY * dpr)` instead of accumulating `ctx.scale()` calls.

### Viewport Fit + Letterbox + Pointer Conversion

```js
export class Viewport2D {
  constructor(canvas, virtualWidth = 1280, virtualHeight = 720, pixelArt = false) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.vw = virtualWidth;
    this.vh = virtualHeight;
    this.pixelArt = pixelArt;

    this.dpr = 1;
    this.scale = 1;
    this.offsetX = 0; // CSS px
    this.offsetY = 0; // CSS px
    this.cssWidth = virtualWidth;
    this.cssHeight = virtualHeight;

    this.resize();
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas.parentElement || document.documentElement);
  }

  resize() {
    const parent = this.canvas.parentElement || document.documentElement;
    const rect = parent.getBoundingClientRect();
    this.cssWidth = Math.max(1, Math.floor(rect.width));
    this.cssHeight = Math.max(1, Math.floor(rect.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Backing store matches CSS size * capped DPR
    this.canvas.style.width = `${this.cssWidth}px`;
    this.canvas.style.height = `${this.cssHeight}px`;
    this.canvas.width = Math.floor(this.cssWidth * this.dpr);
    this.canvas.height = Math.floor(this.cssHeight * this.dpr);

    let scale = Math.min(this.cssWidth / this.vw, this.cssHeight / this.vh);
    if (this.pixelArt && scale >= 1) {
      // Integer zoom prevents shimmer on crisp pixel art when viewport >= virtual size
      scale = Math.floor(scale);
    }
    this.scale = scale;
    this.offsetX = (this.cssWidth - this.vw * scale) * 0.5;
    this.offsetY = (this.cssHeight - this.vh * scale) * 0.5;
  }

  beginFrame(letterboxColor = '#0b0d12', bgColor = '#141824') {
    const { ctx, canvas, dpr, scale, offsetX, offsetY, vw, vh } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = letterboxColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Clip and transform into virtual coordinate space
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, offsetX * dpr, offsetY * dpr);
    ctx.imageSmoothingEnabled = !this.pixelArt;
    ctx.beginPath();
    ctx.rect(0, 0, vw, vh);
    ctx.clip();

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, vw, vh);
  }

  /** Convert PointerEvent clientX/Y -> Virtual Screen -> World coordinates */
  clientToWorld(clientX, clientY, camera = { x: 0, y: 0 }, out = { x: 0, y: 0 }) {
    const rect = this.canvas.getBoundingClientRect();
    const cssX = clientX - rect.left;
    const cssY = clientY - rect.top;
    const vx = (cssX - this.offsetX) / this.scale;
    const vy = (cssY - this.offsetY) / this.scale;
    out.x = vx + camera.x;
    out.y = vy + camera.y;
    return out;
  }

  destroy() {
    this._ro.disconnect();
  }
}
```

**Failure modes:**
- **CSS-only scaling without `canvas.width/height` sync:** Stretching a `300x150` default backing canvas via CSS `width: 100%` produces blurry pixels and wrong hitboxes.
- **Unclamped `scale < 1` integer floor:** `Math.floor(scale)` when `cssWidth < virtualWidth` gives `0`, causing `NaN`/`Infinity` in `clientToWorld`. Only apply `Math.floor(scale)` when `scale >= 1`.
- **Resizing `canvas.width` every frame:** Assigning `canvas.width = ...` clears the entire GPU surface and forces backing-store reallocation. Only mutate inside `ResizeObserver` when dimensions actually change.

---

## 2. Collision Detection & Spatial Hash Broadphase

### Narrowphase Primitives

```js
/** AABB-AABB overlap + Minimum Translation Vector (pushes `a` out of `b`) */
export function resolveAABB(a, b, outMtv = { x: 0, y: 0 }) {
  const dx = (a.x + a.w * 0.5) - (b.x + b.w * 0.5);
  const px = (a.w + b.w) * 0.5 - Math.abs(dx);
  if (px <= 0) return false;

  const dy = (a.y + a.h * 0.5) - (b.y + b.h * 0.5);
  const py = (a.h + b.h) * 0.5 - Math.abs(dy);
  if (py <= 0) return false;

  if (px < py) {
    outMtv.x = dx < 0 ? -px : px;
    outMtv.y = 0;
  } else {
    outMtv.x = 0;
    outMtv.y = dy < 0 ? -py : py;
  }
  return true;
}

/** Circle-Circle using squared distance (avoids sqrt on misses) */
export function intersectCircleCircle(ax, ay, ar, bx, by, br, out = null) {
  const dx = ax - bx;
  const dy = ay - by;
  const rSum = ar + br;
  const distSq = dx * dx + dy * dy;
  if (distSq >= rSum * rSum) return false;

  if (out) {
    const dist = Math.sqrt(distSq);
    if (dist > 1e-6) {
      const pen = rSum - dist;
      out.nx = dx / dist;
      out.ny = dy / dist;
      out.pen = pen;
    } else {
      out.nx = 0;
      out.ny = -1;
      out.pen = rSum;
    }
  }
  return true;
}

/** Circle-AABB with deep-center edge case handled */
export function resolveCircleAABB(cx, cy, r, rx, ry, rw, rh, out = { nx: 0, ny: 0, pen: 0 }) {
  const closestX = Math.max(rx, Math.min(cx, rx + rw));
  const closestY = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= r * r) return false;

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    out.nx = dx / dist;
    out.ny = dy / dist;
    out.pen = r - dist;
    return true;
  }

  // Circle center is inside AABB: push out along nearest face
  const left = cx - rx;
  const right = (rx + rw) - cx;
  const top = cy - ry;
  const bottom = (ry + rh) - cy;
  const minEdge = Math.min(left, right, top, bottom);

  if (minEdge === left)        { out.nx = -1; out.ny = 0; }
  else if (minEdge === right)  { out.nx = 1;  out.ny = 0; }
  else if (minEdge === top)    { out.nx = 0;  out.ny = -1; }
  else                         { out.nx = 0;  out.ny = 1; }
  out.pen = r + minEdge;
  return true;
}
```

### Swept / Continuous Fast Projectiles (Anti-Tunneling)
Any projectile moving `> 0.5 * targetMinThickness` per step will tunnel through walls or thin enemies under discrete overlap checks. Use **Minkowski-expanded slab raycasting** (swept circle/AABB vs static AABB):

```js
/**
 * Ray from (ox, oy) with delta (dx, dy) over t in [0, 1] against AABB expanded by radius `pad`.
 * Returns hit fraction `t` in [0, 1] and normal, or null if no hit.
 */
export function sweepPointVsAABB(ox, oy, dx, dy, rx, ry, rw, rh, pad = 0, out = { t: 1, nx: 0, ny: 0 }) {
  const minX = rx - pad, maxX = rx + rw + pad;
  const minY = ry - pad, maxY = ry + rh + pad;

  let tNearX = dx !== 0 ? (minX - ox) / dx : (ox >= minX && ox <= maxX ? -Infinity : Infinity);
  let tFarX  = dx !== 0 ? (maxX - ox) / dx : (ox >= minX && ox <= maxX ?  Infinity : -Infinity);
  let tNearY = dy !== 0 ? (minY - oy) / dy : (oy >= minY && oy <= maxY ? -Infinity : Infinity);
  let tFarY  = dy !== 0 ? (maxY - oy) / dy : (oy >= minY && oy <= maxY ?  Infinity : -Infinity);

  if (tNearX > tFarX) { const tmp = tNearX; tNearX = tFarX; tFarX = tmp; }
  if (tNearY > tFarY) { const tmp = tNearY; tNearY = tFarY; tFarY = tmp; }

  const tEnter = Math.max(tNearX, tNearY);
  const tExit  = Math.min(tFarX, tFarY);

  if (tEnter > tExit || tExit < 0 || tEnter > 1) return false;
  if (tEnter < 0) {
    // Started inside expanded box
    out.t = 0;
    out.nx = 0;
    out.ny = 0;
    return true;
  }

  out.t = tEnter;
  if (tNearX > tNearY) {
    out.nx = dx > 0 ? -1 : 1;
    out.ny = 0;
  } else {
    out.nx = 0;
    out.ny = dy > 0 ? -1 : 1;
  }
  return true;
}
```

### Spatial Hash Grid (`> 50` Entities)
- **Cell size rule:** `cellSize = 2 * maxEntityRadius` (or `~2x` typical collider width). Too small explodes cell insertions per entity; too large degenerates to `O(N^2)`.
- **Zero-allocation key:** Pack signed 16-bit cell coordinates into a single 32-bit integer `((cx & 0xffff) << 16) | (cy & 0xffff)` instead of string concatenation `` `${cx},${cy}` `` (avoids GC churn on 500+ entities/frame).
- **Deduplication stamp:** Increment a monotonically increasing `queryId` counter per `query()` call and compare `entity._qStamp === this._queryId` to avoid allocating a `Set` per query.

```js
export class SpatialHashGrid {
  constructor(cellSize = 64) {
    this.cellSize = cellSize;
    this.invCell = 1 / cellSize;
    this.buckets = new Map();
    this._pool = []; // Reuse bucket arrays across frames
    this._queryId = 0;
  }

  _key(cx, cy) {
    return ((cx & 0xffff) << 16) | (cy & 0xffff);
  }

  clear() {
    for (const arr of this.buckets.values()) {
      arr.length = 0;
      this._pool.push(arr);
    }
    this.buckets.clear();
  }

  insert(entity, x, y, halfW, halfH) {
    const minCx = Math.floor((x - halfW) * this.invCell);
    const maxCx = Math.floor((x + halfW) * this.invCell);
    const minCy = Math.floor((y - halfH) * this.invCell);
    const maxCy = Math.floor((y + halfH) * this.invCell);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const k = this._key(cx, cy);
        let bucket = this.buckets.get(k);
        if (!bucket) {
          bucket = this._pool.length ? this._pool.pop() : [];
          this.buckets.set(k, bucket);
        }
        bucket.push(entity);
      }
    }
  }

  query(x, y, halfW, halfH, results = []) {
    results.length = 0;
    const qId = ++this._queryId;
    const minCx = Math.floor((x - halfW) * this.invCell);
    const maxCx = Math.floor((x + halfW) * this.invCell);
    const minCy = Math.floor((y - halfH) * this.invCell);
    const maxCy = Math.floor((y + halfH) * this.invCell);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(this._key(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          if (e._qStamp !== qId) {
            e._qStamp = qId;
            results.push(e);
          }
        }
      }
    }
    return results;
  }
}
```

**Failure mode:** If entities span `> 32767` cells from origin (`> 2,000,000 px` at `cellSize=64`), 16-bit packing wraps. For gigantic open worlds, use `BigInt` or `Map<number, Map<number, Array>>`.

---

## 3. Platformer & Action Movement Feel

### Exact Tuning Thresholds
| Mechanic | Recommended Range | Purpose |
| --- | --- | --- |
| Fixed physics step | `1/60s` (`16.67ms`) or `1/120s` (`8.33ms`) | Deterministic jump arcs across 60Hz/120Hz/144Hz monitors |
| Frame `dt` clamp | `<= 0.05s` (`50ms`) | Prevents spiral of death on tab-switch |
| Coyote time | `80–120ms` (`0.10s` default) | Forgives late jump press after running off ledge |
| Jump buffer | `100–140ms` (`0.12s` default) | Registers jump pressed slightly before touching ground |
| Variable jump cut | `vy *= 0.45–0.5` on release (while `vy < 0`) | Crisp tap hops vs full-hold arcs |
| Fall gravity multiplier | `1.6x–2.2x` base gravity | Snappy descent without floatiness |
| Apex hang threshold | `|vy| < 60 px/s` -> `0.5x` gravity, `1.2x` air accel | Gives mid-air micro-control at peak of jump |
| Ground accel / decel | Reach max speed in `60–110ms`; stop in `50–90ms` | Responsive start without ice-skating |
| Air accel / decel | `0.55x–0.75x` ground accel; `0.3x` ground decel | Preserves momentum while allowing course correction |

### Production Platformer Controller Pattern

```js
const MOVE_CFG = {
  maxSpeed: 280,
  groundAccel: 3200,
  groundDecel: 3600,
  turnBoost: 1.6,        // Extra snap when reversing direction on ground
  airAccel: 2000,
  airDecel: 900,
  jumpVelocity: -520,
  gravity: 1450,
  fallGravityMult: 1.85,
  apexThreshold: 55,
  apexGravityMult: 0.5,
  maxFallSpeed: 760,
  coyoteSec: 0.10,       // 100ms
  jumpBufferSec: 0.12,   // 120ms
  jumpCutMult: 0.48,
};

function approach(curr, target, maxDelta) {
  if (curr < target) return Math.min(curr + maxDelta, target);
  if (curr > target) return Math.max(curr - maxDelta, target);
  return target;
}

export function stepPlatformerBody(p, input, dt) {
  // Timers
  p.coyoteTimer = p.onGround ? MOVE_CFG.coyoteSec : Math.max(0, p.coyoteTimer - dt);
  if (input.jumpPressed) p.jumpBufferTimer = MOVE_CFG.jumpBufferSec;
  else p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);

  // Horizontal accel/decel curve
  const desiredVx = input.moveX * MOVE_CFG.maxSpeed;
  const reversing = input.moveX !== 0 && Math.sign(input.moveX) !== Math.sign(p.vx) && Math.abs(p.vx) > 10;
  let rate;
  if (p.onGround) {
    rate = input.moveX !== 0
      ? MOVE_CFG.groundAccel * (reversing ? MOVE_CFG.turnBoost : 1)
      : MOVE_CFG.groundDecel;
  } else {
    rate = input.moveX !== 0 ? MOVE_CFG.airAccel : MOVE_CFG.airDecel;
  }
  p.vx = approach(p.vx, desiredVx, rate * dt);

  // Jump trigger (consumes both coyote and buffer so double-jump doesn't misfire)
  if (p.jumpBufferTimer > 0 && p.coyoteTimer > 0) {
    p.vy = MOVE_CFG.jumpVelocity;
    p.onGround = false;
    p.coyoteTimer = 0;
    p.jumpBufferTimer = 0;
  }

  // Variable jump height on early button release
  if (input.jumpReleased && p.vy < 0) {
    p.vy *= MOVE_CFG.jumpCutMult;
  }

  // Asymmetric gravity + apex hang
  let gravMult = 1;
  if (!p.onGround && Math.abs(p.vy) < MOVE_CFG.apexThreshold && input.jumpHeld) {
    gravMult = MOVE_CFG.apexGravityMult;
  } else if (p.vy > 0) {
    gravMult = MOVE_CFG.fallGravityMult;
  }
  p.vy = Math.min(MOVE_CFG.maxFallSpeed, p.vy + MOVE_CFG.gravity * gravMult * dt);
}
```

**Failure modes:**
- **Forgetting to clear `coyoteTimer = 0` on jump:** Rapidly tapping jump lets the player double-jump within the `100ms` window.
- **Tying `dt` directly to `requestAnimationFrame` without an accumulator:** On 144Hz monitors, `vy += g * dt` integrated over smaller steps changes jump apex height by 4–8% unless using a fixed `1/60s` or `1/120s` step or velocity-Verlet integration (`y += vy * dt + 0.5 * a * dt * dt`).

---

## 4. 2D Camera Systems & Pixel-Art Snapping

### Framing Rules
- **Framerate-independent smoothing:** Never use `cam.x += (targetX - cam.x) * 0.1` — it runs twice as fast at 120Hz as at 60Hz. Use `1 - Math.exp(-followSpeed * dt)`. Typical `followSpeed`: `6–10` (snappy action), `3–5` (cinematic).
- **Deadzone:** Inner box (e.g., `±32px` X, `±20px` Y in virtual pixels) around camera center where micro-movements do not drag the camera.
- **Look-ahead:** Offset target by `facing * lookAheadDist` (`40–100px` in HD, `16–40px` in low-res pixel art), smoothed independently at speed `2.5–4.0` so rapid left-right tapping doesn't whip the camera.

```js
export class Camera2D {
  constructor(viewW, viewH, worldW, worldH, pixelArt = false) {
    this.viewW = viewW;
    this.viewH = viewH;
    this.worldW = worldW;
    this.worldH = worldH;
    this.pixelArt = pixelArt;

    this.x = 0; // Top-left in world units (unrounded float!)
    this.y = 0;
    this.focusX = 0;
    this.focusY = 0;
    this.lookAheadX = 0;
  }

  update(targetX, targetY, targetVx, dt) {
    // 1. Deadzone around focus point
    const dzX = 28;
    const dzY = 18;
    const dx = targetX - this.focusX;
    const dy = targetY - this.focusY;
    if (Math.abs(dx) > dzX) this.focusX = targetX - Math.sign(dx) * dzX;
    if (Math.abs(dy) > dzY) this.focusY = targetY - Math.sign(dy) * dzY;

    // 2. Smooth look-ahead
    const desiredLook = Math.abs(targetVx) > 20 ? Math.sign(targetVx) * 48 : 0;
    const lookAlpha = 1 - Math.exp(-3.5 * dt);
    this.lookAheadX += (desiredLook - this.lookAheadX) * lookAlpha;

    // 3. Exponential follow
    const desiredX = this.focusX + this.lookAheadX - this.viewW * 0.5;
    const desiredY = this.focusY - this.viewH * 0.55;
    const followAlpha = 1 - Math.exp(-8.0 * dt);

    this.x += (desiredX - this.x) * followAlpha;
    this.y += (desiredY - this.y) * followAlpha;

    // 4. Clamp to world bounds (center if world < viewport)
    if (this.worldW <= this.viewW) this.x = (this.worldW - this.viewW) * 0.5;
    else this.x = Math.max(0, Math.min(this.x, this.worldW - this.viewW));

    if (this.worldH <= this.viewH) this.y = (this.worldH - this.viewH) * 0.5;
    else this.y = Math.max(0, Math.min(this.y, this.worldH - this.viewH));
  }

  /** Render-time snap ONLY. Never write snapped coordinates back to `this.x/y`. */
  getRenderOrigin() {
    if (!this.pixelArt) return { x: this.x, y: this.y };
    return { x: Math.round(this.x), y: Math.round(this.y) };
  }
}
```

### Pixel-Art Crispness Checklist
1. `ctx.imageSmoothingEnabled = false` **after** every `canvas.width/height` resize and every transform reset.
2. CSS on canvas: `image-rendering: pixelated; image-rendering: crisp-edges;`.
3. Snap **both** camera origin and sprite draw positions (`Math.round(entity.x - camX)`) **only inside `render()`**.
4. **Failure mode:** Writing `Math.round` back into `entity.x` or `camera.x` kills sub-pixel velocity accumulation (`vx = 25 px/s` at `60fps` = `0.41px/frame`, which rounds to `0` forever).

---

## 5. Tilemaps, Sprite Atlases & Rendering Pipelines

### Tilemap Viewport Culling + Offscreen Chunk Caching
Never iterate an entire `200x200` map every frame. Two complementary layers:
1. **Viewport culling** for dynamic/animated tiles:
   ```js
   const startCol = Math.max(0, Math.floor(camX / tileSize));
   const endCol = Math.min(mapCols - 1, Math.floor((camX + viewW) / tileSize));
   const startRow = Math.max(0, Math.floor(camY / tileSize));
   const endRow = Math.min(mapRows - 1, Math.floor((camY + viewH) / tileSize));
   ```
2. **Offscreen chunk caching** (`512x512` logical px chunks, or `16x16` tiles at `32px`): pre-render static ground/wall layers into offscreen `<canvas>` instances (or `OffscreenCanvas` if supported). Re-bake only the touched chunk when a destructible tile changes. This reduces `1,200` `drawImage` tile calls/frame down to `4–9` chunk blits.

**Failure mode (Tile Seams):** Non-integer camera offsets or scaling a tightly packed sprite sheet without padding causes adjacent atlas pixels to bleed into tile edges as `1px` shimmering lines.
- **Fix:** Extrude tile borders by `1–2px` in the atlas **or** render static tile chunks at `1:1` into an offscreen integer canvas with `imageSmoothingEnabled = false` and snap camera origin to integers.

### Canvas 2D Batched Draw Order
Canvas 2D state changes (`ctx.save()/restore()`, `ctx.font`, `ctx.shadowBlur`, `ctx.globalAlpha`, `ctx.fillStyle`) are expensive:
- Sort draw calls by `(layer, blendMode, textureId)` rather than issuing interleaved `shadowBlur` or `globalAlpha` switches.
- **Never use `ctx.shadowBlur` per frame on 50+ moving sprites** — it runs a CPU Gaussian blur every frame and drops mobile FPS below 20. Pre-bake glow into an offscreen sprite stamp once at startup.

### PixiJS v8 Migration & Async Pitfall
PixiJS v8 breaks v7 synchronous setup. Attempting to access `app.stage` or `app.canvas` before awaiting `app.init(...)` throws or renders a blank screen.

```js
import { Application, Assets, Container, Sprite } from 'pixi.js';

export async function createPixiGame(mountEl) {
  const app = new Application();
  // PITFALL: In PixiJS v8, options belong in `await app.init(...)`, NOT `new Application(...)`.
  await app.init({
    resizeTo: mountEl,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
    antialias: false, // Set false for pixel art; true for vector/smooth sprites
    backgroundColor: 0x10141f,
    powerPreference: 'high-performance',
  });
  mountEl.appendChild(app.canvas); // Note: `app.canvas` in v8 (was `app.view` in v7)

  const atlas = await Assets.load('sprites/atlas.json');
  // For pixel art in Pixi v8, set scaleMode on the TextureSource:
  atlas.textureSource.scaleMode = 'nearest';

  const world = new Container();
  app.stage.addChild(world);

  // Batching rule: Keep sprites sharing the same atlas texture contiguous in `world.children`
  // so Pixi's SpritePipe batches them into 1 draw call (<= 16 textures per shader batch).
  const hero = new Sprite(atlas.textures['hero_idle_0']);
  world.addChild(hero);

  return app;
}
```

**PixiJS v8 failure modes:**
- **Using `app.view` or `PIXI.SCALE_MODES.NEAREST`:** Both were removed/renamed in v8 (`app.canvas`, `texture.source.scaleMode = 'nearest'`).
- **Breaking texture batches:** Interleaving `Graphics`, `Text`, and `Sprite` from 20 separate images forces a flush per child. Keep `BitmapText` for HUD numbers/damage popups and pack sprites into 1–2 texture atlases (`<= 2048x2048` for universal WebGL mobile support).
