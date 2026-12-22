# Game Feel ("Juice"), Procedural Assets & Web Audio Synthesizer

Production-ready juice primitives, zero-URL procedural 2D/3D generators, and a self-contained Web Audio `SoundEngine`.

## Table of Contents

- [1. Game Feel ("Juice") Primitives & Tuning Ranges](#1-game-feel-juice-primitives--tuning-ranges)
- [2. Procedural 2D & 3D Asset Generation (Zero External URLs)](#2-procedural-2d--3d-asset-generation-zero-external-urls)
- [3. Procedural Web Audio Synthesizer (`SoundEngine`)](#3-procedural-web-audio-synthesizer-soundengine)

---

## 1. Game Feel ("Juice") Primitives & Tuning Ranges

### Tuning Matrix
| Primitive | Light Hit / Action | Heavy Impact / Boss Hit | Failure Mode Guardrail |
| --- | --- | --- | --- |
| **Hitstop** | `15–25ms` | `35–80ms` (cap `<= 100ms`) | Add `hitstopCooldown` (`120ms`) so AoE multi-hits don't freeze 500ms; keep camera shake & particles ticking during hitstop |
| **Camera Trauma** | `+0.20` to `+0.35` | `+0.55` to `+1.0` | Clamp `trauma` to `[0, 1]`; use `shake = trauma * trauma` (squared); decay `1.6–2.4 / sec` |
| **Squash & Stretch** | `(0.88, 1.14)` | `(1.32, 0.72)` | Preserve area/volume (`sx = 1 / sy` in 2D, `sxz = 1 / sqrt(sy)` in 3D); clamp min scale `>= 0.4` |
| **Flash-White Tint** | `60ms` | `80–100ms` | Never mutate a shared `THREE.Material` across enemies; clone or use per-entity `emissive` / offscreen mask |
| **Pooled Particles** | `6–12` sparks | `24–64` burst | Pre-allocate fixed pool (`256–2048`); swap-with-last removal; zero `new Particle()` or `.splice()` in loop |

### Hitstop + Trauma Camera Shake + Spring Squash-Stretch

```js
export class JuiceController {
  constructor() {
    this.hitstopTimer = 0;
    this.hitstopCooldown = 0;
    this.trauma = 0;
    this.time = 0;
  }

  triggerHitstop(durationSec = 0.055) {
    if (this.hitstopCooldown > 0) return;
    this.hitstopTimer = Math.max(this.hitstopTimer, Math.min(durationSec, 0.09));
    this.hitstopCooldown = 0.12; // Prevents multi-frame AoE lockups
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Returns `simDt` (`0` during hitstop) and camera shake offsets */
  step(rawDt, maxOffset = 14, maxAngleRad = 0.035) {
    this.time += rawDt;
    this.hitstopCooldown = Math.max(0, this.hitstopCooldown - rawDt);

    // Trauma decays even during hitstop so impacts feel electric, not stalled
    this.trauma = Math.max(0, this.trauma - 2.0 * rawDt);
    const shake = this.trauma * this.trauma;

    // Multi-frequency pseudo-noise (no external noise lib needed)
    const t = this.time * 42;
    const ox = (Math.sin(t * 1.0) + Math.sin(t * 1.73) * 0.5) * 0.66 * maxOffset * shake;
    const oy = (Math.cos(t * 1.17) + Math.sin(t * 2.11) * 0.5) * 0.66 * maxOffset * shake;
    const angle = Math.sin(t * 1.43) * maxAngleRad * shake;

    let simDt = rawDt;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      simDt = 0;
    }
    return { simDt, ox, oy, angle };
  }
}

/** Damped harmonic spring for volume-preserving squash & stretch */
export class SquashSpring {
  constructor(stiffness = 260, damping = 18) {
    this.scaleY = 1;
    this.velY = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  impulse(targetScaleY) {
    this.scaleY = Math.max(0.45, Math.min(1.8, targetScaleY));
  }

  update(dt) {
    const force = -this.stiffness * (this.scaleY - 1) - this.damping * this.velY;
    this.velY += force * dt;
    this.scaleY = Math.max(0.45, this.scaleY + this.velY * dt);
    return { scaleX: 1 / this.scaleY, scaleY: this.scaleY }; // 3D: scaleXZ = 1 / Math.sqrt(this.scaleY)
  }
}
```

### Flash-White Tint (`60–100ms`)
- **Canvas 2D sprite flash:** Pre-generate a white silhouette stamp per sprite once at load (`ctx.drawImage(sprite, 0, 0); ctx.globalCompositeOperation = 'source-in'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);`), or composite onto a tiny reusable `64x64` scratch canvas using `'source-atop'`. **Never** toggle `ctx.filter = 'brightness(10)'` on 30+ enemies per frame (causes heavy software/CPU stalls in Safari/Firefox).
- **Three.js flash:** Ensure each enemy owns its `material` (or use `InstancedMesh` color/custom uniform), set `mat.emissive.setHex(0xffffff); mat.emissiveIntensity = 1.0;` for `0.075s`, then restore `0`.

### Pooled Particle Emitter (Zero-Allocation Swap-Remove)

```js
export class ParticlePool2D {
  constructor(capacity = 512) {
    this.capacity = capacity;
    this.count = 0;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.color = new Array(capacity).fill('#ffffff');
  }

  spawn(x, y, vx, vy, lifeSec = 0.35, size = 4, color = '#ffd166') {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.x[i] = x; this.y[i] = y;
    this.vx[i] = vx; this.vy[i] = vy;
    this.life[i] = lifeSec; this.maxLife[i] = lifeSec;
    this.size[i] = size; this.color[i] = color;
  }

  updateAndDraw(ctx, dt, gravity = 420, additive = true) {
    if (this.count === 0) return;
    const prevComp = ctx.globalCompositeOperation;
    if (additive) ctx.globalCompositeOperation = 'lighter';

    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // Swap with last active element (O(1), zero array shift)
        const last = --this.count;
        if (i < last) {
          this.x[i] = this.x[last]; this.y[i] = this.y[last];
          this.vx[i] = this.vx[last]; this.vy[i] = this.vy[last];
          this.life[i] = this.life[last]; this.maxLife[i] = this.maxLife[last];
          this.size[i] = this.size[last]; this.color[i] = this.color[last];
        }
        continue;
      }

      this.vy[i] += gravity * dt;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;

      const t = this.life[i] / this.maxLife[i];
      const r = this.size[i] * t;
      ctx.globalAlpha = t;
      ctx.fillStyle = this.color[i];
      ctx.fillRect(this.x[i] - r * 0.5, this.y[i] - r * 0.5, r, r);
      i++;
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = prevComp;
  }
}
```

---

## 2. Procedural 2D & 3D Asset Generation (Zero External URLs)

### Seeded PRNG + Seamless Value Noise Tile Generator (Canvas 2D)

```js
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generates a seamless wraparound tileable noise heightmap in [0, 1] */
export function generateSeamlessHeightmap(size = 64, octaves = 3, baseFreq = 4, seed = 1337) {
  const rng = mulberry32(seed);
  const out = new Float32Array(size * size);

  let amp = 1;
  let ampSum = 0;
  for (let o = 0; o < octaves; o++) {
    const period = baseFreq << o;
    const grid = new Float32Array(period * period);
    for (let i = 0; i < grid.length; i++) grid[i] = rng();

    for (let y = 0; y < size; y++) {
      const gy = (y / size) * period;
      const y0 = Math.floor(gy) % period;
      const y1 = (y0 + 1) % period;
      const ty = gy - Math.floor(gy);
      const sy = ty * ty * (3 - 2 * ty);

      for (let x = 0; x < size; x++) {
        const gx = (x / size) * period;
        const x0 = Math.floor(gx) % period;
        const x1 = (x0 + 1) % period;
        const tx = gx - Math.floor(gx);
        const sx = tx * tx * (3 - 2 * tx);

        const n00 = grid[y0 * period + x0], n10 = grid[y0 * period + x1];
        const n01 = grid[y1 * period + x0], n11 = grid[y1 * period + x1];
        const nx0 = n00 + (n10 - n00) * sx;
        const nx1 = n01 + (n11 - n01) * sx;
        out[y * size + x] += (nx0 + (nx1 - nx0) * sy) * amp;
      }
    }
    ampSum += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= ampSum;
  return out;
}
```

### Procedural Symmetrical Pixel-Art Sprite with Outline

```js
export function generatePixelSprite(gridW = 12, gridH = 12, scale = 3, bodyColor = '#4cc9f0', seed = 42) {
  const rng = mulberry32(seed);
  const halfW = Math.ceil(gridW / 2);
  const mask = new Uint8Array(gridW * gridH);

  // Fill mirrored body biased toward center
  for (let y = 1; y < gridH - 1; y++) {
    for (let x = 1; x < halfW; x++) {
      const distCenter = Math.abs(x - halfW + 0.5) / halfW + Math.abs(y - gridH * 0.5) / (gridH * 0.55);
      if (rng() > distCenter * 0.65) {
        mask[y * gridW + x] = 1;
        mask[y * gridW + (gridW - 1 - x)] = 1;
      }
    }
  }

  const c = document.createElement('canvas');
  c.width = gridW * scale;
  c.height = gridH * scale;
  const ctx = c.getContext('2d');

  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      const v = mask[y * gridW + x];
      if (v === 1) {
        ctx.fillStyle = bodyColor;
        ctx.fillRect(x * scale, y * scale, scale, scale);
      } else {
        // 1px dark outline if adjacent to solid pixel
        const adj =
          (x > 0 && mask[y * gridW + x - 1]) ||
          (x < gridW - 1 && mask[y * gridW + x + 1]) ||
          (y > 0 && mask[(y - 1) * gridW + x]) ||
          (y < gridH - 1 && mask[(y + 1) * gridW + x]);
        if (adj) {
          ctx.fillStyle = '#101218';
          ctx.fillRect(x * scale, y * scale, scale, scale);
        }
      }
    }
  }
  return c;
}
```

### SVG-to-Image Crisp Vector Sprite Stamp
Rasterize inline SVG once at `targetSize * dpr` into an offscreen `<canvas>` so game rendering uses fast `drawImage()` with zero SVG parse overhead per frame.

```js
export async function svgToCanvasSprite(svgMarkup, width, height, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}
```

### Three.js Procedural PBR Normal + Roughness Maps & Low-Poly Rock Helper

```js
import * as THREE from 'three';

/** Converts a seamless Float32Array heightmap into Three.js RepeatWrapping Normal + Roughness maps */
export function createProceduralPBRMaps(size = 128, strength = 3.0, seed = 99) {
  const h = generateSeamlessHeightmap(size, 4, 6, seed);

  // 1. Normal map via wrapping finite differences (DataTexture, NoColorSpace!)
  const normalData = new Uint8Array(size * size * 4);
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dx = (h[y * size + xp] - h[y * size + xm]) * strength;
      const dy = (h[yp * size + x] - h[ym * size + x]) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);

      const idx = (y * size + x) * 4;
      normalData[idx]     = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;

      // Roughness in [0.45, 0.92] mapped to grayscale [115, 235]
      const g = Math.round((0.45 + h[y * size + x] * 0.47) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = g;
      rImg.data[idx + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);

  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  return { normalMap, roughnessMap };
}

/** Low-poly faceted rock with deterministic vertex jitter + height-based vertex tint */
export function createLowPolyRockGeometry(radius = 1, detail = 1, seed = 7) {
  const rng = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;

  // Hash vertex coordinates so shared seam vertices move identically (no cracks!)
  const offsets = new Map();
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    const key = `${vx.toFixed(3)},${vy.toFixed(3)},${vz.toFixed(3)}`;
    let scale = offsets.get(key);
    if (scale === undefined) {
      scale = 0.78 + rng() * 0.42;
      offsets.set(key, scale);
    }
    pos.setXYZ(i, vx * scale, vy * scale * 0.78, vz * scale);
  }

  // PolyhedronGeometry (and so IcosahedronGeometry) is already non-indexed:
  // recomputing normals is all that faceting needs.
  geo.computeVertexNormals();
  return geo;
}
```

**Failure modes:**
- **Jittering indexed sphere vertices independently:** Leaves gaping holes along UV/triangle seams. Always key displacement by quantized `(x, y, z)` position so duplicated vertices move together.
- **Marking normal/roughness maps `SRGBColorSpace`:** Skews flat normals off `(0.5, 0.5, 1.0)`, tilting lighting across the entire ground plane. Keep `THREE.NoColorSpace`.

---

## 3. Procedural Web Audio Synthesizer (`SoundEngine`)

### Architecture & Guardrails
- **Autoplay policy unlock:** Create or `resume()` `AudioContext` on the first user gesture (`pointerdown`, `keydown`, `touchstart`). Check `ctx.state === 'suspended'` safely before scheduling notes.
- **Anti-clipping master bus:** Route all voices through `masterGain -> DynamicsCompressorNode -> ctx.destination` so 10 simultaneous hits/explosions never clip past `0 dBFS`.
- **Per-SFX throttle (`25–45ms`):** Prevents 20 collisions in one frame from spawning 20 stacked oscillators.
- **Sandboxed storage:** Wrap `localStorage` mute persistence in `try/catch` (sandboxed iframes and private tabs throw `SecurityError`).
- **Pre-baked noise buffer:** Generate a single `1.5s` white noise `AudioBuffer` once on init rather than filling `Float32Array` on every explosion.

### Copy-Ready `SoundEngine` ES Module

```js
export class SoundEngine {
  constructor(storageKey = 'game_muted_v1') {
    this.storageKey = storageKey;
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this.lastPlayed = new Map();
    this._ambient = null;
    this.muted = this._loadMute();
    this._boundUnlock = () => this.unlock();
    this._attachGestureUnlock();
  }

  _loadMute() {
    try {
      return localStorage.getItem(this.storageKey) === '1';
    } catch {
      return false;
    }
  }

  _saveMute(val) {
    try {
      localStorage.setItem(this.storageKey, val ? '1' : '0');
    } catch {
      // Ignore sandboxed iframe storage blocks
    }
  }

  _attachGestureUnlock() {
    const opts = { passive: true };
    window.addEventListener('pointerdown', this._boundUnlock, opts);
    window.addEventListener('keydown', this._boundUnlock, opts);
    window.addEventListener('touchstart', this._boundUnlock, opts);
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    this.ctx = new AudioCtx();
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -12;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 8;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.15;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.7;

    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.ctx.destination);

    // Pre-allocate 1.5s white noise buffer once
    const len = Math.floor(this.ctx.sampleRate * 1.5);
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    return this.ctx;
  }

  async unlock() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }
    if (ctx.state === 'running') {
      window.removeEventListener('pointerdown', this._boundUnlock);
      window.removeEventListener('keydown', this._boundUnlock);
      window.removeEventListener('touchstart', this._boundUnlock);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._saveMute(this.muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.015);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  _canPlay(key, minIntervalMs = 30) {
    if (this.muted) return false;
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== 'running') return false;
    const now = performance.now();
    const prev = this.lastPlayed.get(key) || 0;
    if (now - prev < minIntervalMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  /** 1. Jump / Chirp: upward triangle sweep with slight pitch jitter */
  playJump() {
    if (!this._canPlay('jump', 50)) return;
    const t = this.ctx.currentTime;
    const jitter = 0.95 + Math.random() * 0.1;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(540 * jitter, t + 0.11);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.24, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);

    osc.connect(gain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  /** 2. Laser / Shoot: fast downward sawtooth + sweeping lowpass filter */
  playLaser() {
    if (!this._canPlay('laser', 35)) return;
    const t = this.ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(920 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(140 * jitter, t + 0.1);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3400, t);
    filter.frequency.exponentialRampToValueAtTime(420, t + 0.1);

    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

    osc.connect(filter).connect(gain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  /** 3. Explosion: filtered white noise burst + sub-bass pitch drop */
  playExplosion() {
    if (!this._canPlay('explosion', 45)) return;
    const t = this.ctx.currentTime;

    // Noise layer
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1250, t);
    lp.frequency.exponentialRampToValueAtTime(85, t + 0.45);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.45, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);

    src.connect(lp).connect(nGain).connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.5);

    // Sub-bass punch
    const sub = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.28);
    sGain.gain.setValueAtTime(0.42, t);
    sGain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);

    sub.connect(sGain).connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 0.32);
  }

  /** 4. Coin / Pickup Arpeggio: crisp 3-note triad */
  playCoin() {
    if (!this._canPlay('coin', 30)) return;
    const t = this.ctx.currentTime;
    const notes = [987.77, 1318.51, 1567.98]; // B5, E6, G6

    notes.forEach((freq, idx) => {
      const start = t + idx * 0.05;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);

      osc.connect(gain).connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  }

  /** 5. Hit Thud: low-mid body drop + short bandpass noise transient */
  playHitThud() {
    if (!this._canPlay('thud', 35)) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.075);
    oGain.gain.setValueAtTime(0.35, t);
    oGain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    osc.connect(oGain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.09);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(780, t);
    bp.Q.value = 2.0;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.18, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    src.connect(bp).connect(nGain).connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.04);
  }

  /** 6. Lightweight Ambient Pulse Loop (zero timers, pure Web Audio LFO) */
  startAmbientPulse(baseHz = 55, pulseHz = 1.5) {
    if (this._ambient) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const carrier = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const ambGain = ctx.createGain();

    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(baseHz, t);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(180, t);
    filter.Q.value = 3.5;

    // LFO gently opens/closes the lowpass cutoff for a rhythmic pulse
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(pulseHz, t);
    lfoGain.gain.setValueAtTime(110, t);

    ambGain.gain.setValueAtTime(0.001, t);
    ambGain.gain.linearRampToValueAtTime(0.09, t + 0.8);

    lfo.connect(lfoGain).connect(filter.frequency);
    carrier.connect(filter).connect(ambGain).connect(this.masterGain);

    carrier.start(t);
    lfo.start(t);
    this._ambient = { carrier, lfo, ambGain };
  }

  stopAmbientPulse() {
    if (!this._ambient || !this.ctx) return;
    const { carrier, lfo, ambGain } = this._ambient;
    const t = this.ctx.currentTime;
    ambGain.gain.setTargetAtTime(0.0001, t, 0.08);
    carrier.stop(t + 0.3);
    lfo.stop(t + 0.3);
    this._ambient = null;
  }

  destroy() {
    this.stopAmbientPulse();
    window.removeEventListener('pointerdown', this._boundUnlock);
    window.removeEventListener('keydown', this._boundUnlock);
    window.removeEventListener('touchstart', this._boundUnlock);
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
```

**Web Audio failure modes:**
- **Exponential ramps starting or ending at `0`:** `gain.exponentialRampToValueAtTime(0, ...)` throws `RangeError` in Web Audio. Always ramp to/from `0.001` or `0.0001`.
- **Creating a `new AudioContext()` on every SFX call:** Browsers cap active `AudioContext` instances (often 6–8 in Chrome), throwing `NotSupportedError` after a few shots. Always reuse a single `AudioContext` and allocate cheap `OscillatorNode`/`BufferSourceNode` voices that auto-GC after `stop()`.
