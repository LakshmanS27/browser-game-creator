# 3D Browser Game Systems Reference

Practitioner thresholds, architecture patterns, and GPU/memory failure-mode guardrails for Three.js, Babylon.js, and Rapier/Cannon-es.

## Table of Contents

- [1. Renderer Initialization & Resize Guardrails](#1-renderer-initialization--resize-guardrails)
- [2. Lighting & Shadow Frustum Discipline](#2-lighting--shadow-frustum-discipline)
- [3. Performance Budgets, Instancing & Memory Disposal](#3-performance-budgets-instancing--memory-disposal)
- [4. Physics Decoupling, Camera Rigs & Layer-Masked Raycasting](#4-physics-decoupling-camera-rigs--layer-masked-raycasting)
- [5. GLTF / Draco / KTX2 Asset Pipeline & Normalization](#5-gltf--draco--ktx2-asset-pipeline--normalization)

---

## 1. Renderer Initialization & Resize Guardrails

### Practitioner Budgets
- **Pixel ratio cap:** `Math.min(window.devicePixelRatio || 1, 2)` — never exceed `2`; 3x/4x mobile screens trigger severe fragment-shader throttling.
- **Draw calls:** `< 100` for mobile 60fps, `< 250` for desktop 60fps.
- **Triangles:** `< 150k–300k` visible triangles on mid-tier mobile GPUs; `< 1.5M` on desktop.

### Three.js Setup (r152+ Color Management)

```js
import * as THREE from 'three';

export function createThreeRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true, // Set `false` if using EffectComposer multisampling/FXAA
    powerPreference: 'high-performance',
    stencil: false,
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap is deprecated in current releases

  // Handle GPU context loss gracefully
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    // Pause loop & show recovery banner
  });

  return renderer;
}

export function attachResizeObserver(container, renderer, camera) {
  const updateSize = () => {
    const w = Math.max(1, Math.floor(container.clientWidth));
    const h = Math.max(1, Math.floor(container.clientHeight));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // `false` keeps CSS styling in control of layout size while updating drawing buffer
    renderer.setSize(w, h, false);
  };
  updateSize();
  const ro = new ResizeObserver(updateSize);
  ro.observe(container);
  return () => ro.disconnect();
}
```

### Babylon.js Equivalent Guardrails

```js
import { Engine, Scene, ImageProcessingConfiguration } from '@babylonjs/core';

export function createBabylonSetup(canvas) {
  const engine = new Engine(canvas, true, {
    preserveDrawingBuffer: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  engine.setHardwareScalingLevel(1 / dpr);

  const scene = new Scene(engine);
  scene.imageProcessingConfiguration.toneMappingEnabled = true;
  scene.imageProcessingConfiguration.toneMappingType =
    ImageProcessingConfiguration.TONEMAPPING_ACES;
  scene.imageProcessingConfiguration.exposure = 1.0;

  const ro = new ResizeObserver(() => engine.resize());
  ro.observe(canvas.parentElement || canvas);
  return { engine, scene, disposeResize: () => ro.disconnect() };
}
```

**Failure modes:**
- **Double tone mapping / double sRGB with `EffectComposer`:** When using Three.js `EffectComposer`, renderers skip automatic tone mapping unless `OutputPass` is the final pass. Conversely, setting `OutputPass` *plus* custom gamma shader washes out highlights.
- **Data textures marked sRGB:** Normal maps, roughness maps, metalness maps, and AO maps MUST stay `THREE.NoColorSpace` (default). Only albedo (`map`) and `emissiveMap` use `THREE.SRGBColorSpace`.
- **Forgetting `camera.updateProjectionMatrix()` on resize:** Stretches geometry without updating frustum culling bounds.

### Fit the Arena to Any Aspect Ratio
A camera placed for 16:9 crops the sides of the playfield on a portrait phone. For fixed-view games, move back along the view direction until the floor corners project inside the frustum, on load and on every resize (the 3D starters do this in `fitCamera()`). Apply camera shake as a render-only offset from that base position; adding it into the camera position each tick accumulates drift.

---

## 2. Lighting & Shadow Frustum Discipline

### Light Budget
- **Base rig:** `HemisphereLight(skyHex, groundHex, 0.45–0.7)` + 1 shadow-casting `DirectionalLight(0xfff5e4, 1.8–2.8)`.
- **Dynamic lights:** Keep active `PointLight`/`SpotLight` count `<= 4` (every dynamic light compiles into every PBR fragment shader). Bake static glow into emissive textures or lightmaps, or fake local glow with additive billboard sprites.

### Tight Shadow Camera Frustum (Critical)
A `2048x2048` shadow map spread across a `1000x1000m` orthographic frustum gives `~0.5m` per shadow texel—producing blocky, swimming shadows. Keep the frustum tight around the active play area or snap it to follow the player in **texel-sized increments**.

```js
export function createKeyLight(scene, mobileSafe = true) {
  const dir = new THREE.DirectionalLight(0xfff4e0, 2.2);
  dir.position.set(18, 28, 14);
  dir.castShadow = true;

  const mapSize = mobileSafe ? 1024 : 2048; // Never exceed 2048 on mobile-safe builds
  dir.shadow.mapSize.set(mapSize, mapSize);

  const halfExtent = 22; // 44m x 44m active shadow box (~2-4cm/texel)
  const cam = dir.shadow.camera;
  cam.left = -halfExtent;
  cam.right = halfExtent;
  cam.top = halfExtent;
  cam.bottom = -halfExtent;
  cam.near = 1;
  cam.far = 75;
  cam.updateProjectionMatrix();

  // Eliminate shadow acne vs peter-panning
  dir.shadow.bias = -0.0005;
  dir.shadow.normalBias = 0.03; // Tune 0.02-0.05 based on world scale

  scene.add(dir);
  scene.add(dir.target);
  return dir;
}

const _lightOffset = new THREE.Vector3(18, 28, 14);

/** Snap shadow frustum to texel grid so shadows don't shimmer as player moves */
export function followShadowTarget(dirLight, focusPos) {
  const mapSize = dirLight.shadow.mapSize.x;
  const frustumWidth = dirLight.shadow.camera.right - dirLight.shadow.camera.left;
  const texelSize = frustumWidth / mapSize;

  const snappedX = Math.round(focusPos.x / texelSize) * texelSize;
  const snappedZ = Math.round(focusPos.z / texelSize) * texelSize;

  dirLight.target.position.set(snappedX, 0, snappedZ);
  dirLight.position.set(
    snappedX + _lightOffset.x,
    _lightOffset.y,
    snappedZ + _lightOffset.z
  );
}
```

**Failure modes:**
- **`castShadow = true` on grass, particles, or distant background props:** Wastes shadow pass vertex throughput; enable `castShadow` only on hero/enemies/key props and `receiveShadow` on ground/walls.
- **High positive `bias` without `normalBias`:** Causes "peter-panning" (objects appear detached from their shadows). Keep `bias` tiny (`-0.0003` to `-0.0008`) and rely on `normalBias` (`0.02–0.05`).

---

## 3. Performance Budgets, Instancing & Memory Disposal

### Pre-Allocated Scratch Objects (Zero-GC Update Loops)
Never call `new THREE.Vector3()`, `new THREE.Quaternion()`, or `new THREE.Matrix4()` inside `update(dt)` or per-entity loops.

```js
// Module-scoped scratch pool (safe for synchronous single-thread JS)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _m4 = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
```

### `InstancedMesh` for Repeated Props, Trees & Projectiles
Use `THREE.InstancedMesh` whenever rendering `>= 10` identical geometries (trees, crates, bullets, coins, debris). Maintain an active count and swap-with-last on removal rather than allocating/destroying meshes.

```js
export class InstancedPool {
  constructor(scene, geometry, material, maxCount = 512) {
    this.maxCount = maxCount;
    this.mesh = new THREE.InstancedMesh(geometry, material, maxCount);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    // Dynamic instances spread across the map: either disable frustum culling
    // or recompute boundingSphere when bounds expand significantly.
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  beginFrame() {
    this.mesh.count = 0;
  }

  pushTransform(pos, quat, scale, color = null) {
    const i = this.mesh.count;
    if (i >= this.maxCount) return -1;
    _m4.compose(pos, quat, scale);
    this.mesh.setMatrixAt(i, _m4);
    if (color) this.mesh.setColorAt(i, color);
    this.mesh.count = i + 1;
    return i;
  }

  endFrame(hasColors = false) {
    this.mesh.instanceMatrix.needsUpdate = true;
    if (hasColors && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }
}
```

**Failure mode:** Leaving `InstancedMesh.frustumCulled = true` with default initial matrices causes the entire batch to pop out of view whenever world origin `(0, 0, 0)` leaves the camera frustum. Either call `mesh.computeBoundingSphere()` after populating static instances or set `frustumCulled = false` for dynamic pools.

### Strict Recursive Disposal Helper
Removing a mesh with `scene.remove(mesh)` does **not** free GPU buffers or WebGL textures. Restarting a level 5 times without disposal leaks hundreds of MBs of VRAM and crashes mobile Safari.

```js
const TEXTURE_KEYS = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap',
  'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap',
  'displacementMap', 'lightMap', 'envMap', 'specularMap',
];

function disposeMaterial(mat) {
  if (!mat) return;
  for (let i = 0; i < TEXTURE_KEYS.length; i++) {
    const tex = mat[TEXTURE_KEYS[i]];
    if (tex && typeof tex.dispose === 'function') {
      tex.dispose();
    }
  }
  mat.dispose();
}

export function disposeObject3D(root, { sharedGeometries = null, sharedMaterials = null } = {}) {
  root.traverse((obj) => {
    if (obj.geometry && (!sharedGeometries || !sharedGeometries.has(obj.geometry))) {
      obj.geometry.dispose();
    }
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          if (!sharedMaterials || !sharedMaterials.has(m)) disposeMaterial(m);
        }
      } else if (!sharedMaterials || !sharedMaterials.has(obj.material)) {
        disposeMaterial(obj.material);
      }
    }
  });
  root.removeFromParent();
}

/** Full teardown on game unmount / hard restart */
export function disposeSceneAndRenderer(scene, renderer, extraDisposables = []) {
  for (const child of [...scene.children]) {
    disposeObject3D(child);
  }
  if (scene.environment && scene.environment.dispose) scene.environment.dispose();
  if (scene.background && scene.background.dispose) scene.background.dispose();
  for (const item of extraDisposables) {
    if (item && typeof item.dispose === 'function') item.dispose();
  }
  renderer.dispose();
}
```

**Failure mode:** Disposing a `BufferGeometry` or `Material` that is still shared by active `InstancedMesh` or surviving enemies immediately turns those survivors invisible or crashes WebGL (`attempt to access deleted buffer`). Pass `sharedGeometries` / `sharedMaterials` `Set`s if entities share assets.

---

## 4. Physics Decoupling, Camera Rigs & Layer-Masked Raycasting

### Fixed-Step Physics + Visual Interpolation (Rapier / Cannon-es)
Physics steps must never run with variable `requestAnimationFrame` `dt`. Run a fixed `1/60s` (`0.01667s`) accumulator and store `prevPos/prevQuat` vs `currPos/currQuat` to interpolate rendered Three.js meshes cleanly on 120Hz/144Hz displays.

```js
export class FixedPhysicsLoop {
  constructor(world, fixedDt = 1 / 60) {
    this.world = world; // RAPIER.World or CANNON.World
    this.fixedDt = fixedDt;
    this.accumulator = 0;
    this.bodies = []; // { body, mesh, prevPos, prevQuat, currPos, currQuat }
  }

  step(frameDt) {
    const clampedDt = Math.min(frameDt, 0.05); // Spiral-of-death cap (50ms)
    this.accumulator += clampedDt;

    while (this.accumulator >= this.fixedDt) {
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        b.prevPos.copy(b.currPos);
        b.prevQuat.copy(b.currQuat);
      }

      this.world.step(); // Rapier: world.timestep = fixedDt; Cannon: world.step(fixedDt)

      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        const t = b.body.translation(); // Cannon: b.body.position
        const r = b.body.rotation();    // Cannon: b.body.quaternion
        b.currPos.set(t.x, t.y, t.z);
        b.currQuat.set(r.x, r.y, r.z, r.w);
      }
      this.accumulator -= this.fixedDt;
    }

    const alpha = this.accumulator / this.fixedDt;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      b.mesh.position.lerpVectors(b.prevPos, b.currPos, alpha);
      b.mesh.quaternion.slerpQuaternions(b.prevQuat, b.currQuat, alpha);
    }
  }
}
```

### 3rd-Person Spring-Arm Collision Camera
Instant pull-in on wall obstruction + smooth exponential recovery prevents wall clipping without jarring snap-outs:

```js
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

export class SpringArmCamera {
  constructor(camera, colliders, layersMask = 1) {
    this.camera = camera;
    this.colliders = colliders; // Array of static level meshes ONLY (never player/FX)
    this.raycaster = new THREE.Raycaster();
    this.raycaster.layers.set(layersMask);

    this.yaw = 0;
    this.pitch = 0.35;
    this.targetDist = 6.5;
    this.currentDist = 6.5;
    this.minDist = 1.1;
    this.wallMargin = 0.35;
  }

  update(pivotPos, dt) {
    const cosP = Math.cos(this.pitch);
    // Direction from pivot toward desired camera position
    _v1.set(
      Math.sin(this.yaw) * cosP,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cosP
    ).normalize();

    this.raycaster.set(pivotPos, _v1);
    this.raycaster.near = 0.2;
    this.raycaster.far = this.targetDist + this.wallMargin;

    const hits = this.raycaster.intersectObjects(this.colliders, false);
    const obstructedDist = hits.length > 0
      ? Math.max(this.minDist, hits[0].distance - this.wallMargin)
      : this.targetDist;

    if (obstructedDist < this.currentDist) {
      // Snap in immediately so camera never penetrates walls
      this.currentDist = obstructedDist;
    } else {
      // Smoothly relax back out
      const alpha = 1 - Math.exp(-8 * dt);
      this.currentDist += (obstructedDist - this.currentDist) * alpha;
    }

    _v2.copy(pivotPos).addScaledVector(_v1, this.currentDist);
    this.camera.position.copy(_v2);
    this.camera.lookAt(pivotPos);
  }
}
```

### FPS Pointer-Lock Rig & Layer-Masked Raycasting

```js
export function attachPointerLockFPS(canvas, state, sensitivity = 0.0022) {
  const MAX_PITCH = Math.PI * 0.5 - 0.05; // Prevent gimbal flip at +/-90 deg

  const onClick = () => {
    if (document.pointerLockElement !== canvas) {
      canvas.requestPointerLock?.();
    }
  };

  const onMouseMove = (e) => {
    if (document.pointerLockElement !== canvas) return;
    // GUARDRAIL: Chrome/Windows occasionally emits a 500-2000px movement spike on lock acquisition
    if (Math.abs(e.movementX) > 200 || Math.abs(e.movementY) > 200) return;

    state.yaw -= e.movementX * sensitivity;
    state.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, state.pitch - e.movementY * sensitivity));
  };

  canvas.addEventListener('click', onClick);
  document.addEventListener('mousemove', onMouseMove);
  return () => {
    canvas.removeEventListener('click', onClick);
    document.removeEventListener('mousemove', onMouseMove);
  };
}

// Layer-masked shooting raycast (avoids testing scene.children recursively)
export const LAYER_DEFAULT = 0;
export const LAYER_LEVEL_GEO = 1;
export const LAYER_HITBOX = 2;

export function fireHitscan(camera, targetGroup, raycaster) {
  raycaster.layers.set(LAYER_HITBOX);
  raycaster.setFromCamera(_v1.set(0, 0, 0), camera); // Crosshair center NDC (0, 0)
  raycaster.far = 120;
  // Pass flat list or targeted group; avoid `scene.children` with `recursive=true` on 500+ nodes
  return raycaster.intersectObjects(targetGroup.children, false);
}
```

**Failure modes:**
- **Raycasting against `scene.children` with `recursive = true`:** Walks every particle, grass blade, and UI mesh every shot. Isolate hitboxes/colliders into dedicated arrays or `Group`s and filter with `raycaster.layers.set(...)`.
- **Missing `movementX/Y` spike guard:** First frame after `requestPointerLock()` frequently snaps the player's view 180° downward on Windows/Chrome.

---

## 5. GLTF / Draco / KTX2 Asset Pipeline & Normalization

### Loaders Setup
Always share a single `GLTFLoader`, `DRACOLoader`, and `KTX2Loader` instance across loads. Dispose `dracoLoader.dispose()` only when tearing down the app.

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

export function createAssetLoaders(renderer, decoderBasePath = '/decoders/') {
  const draco = new DRACOLoader();
  draco.setDecoderPath(`${decoderBasePath}draco/`);

  const ktx2 = new KTX2Loader();
  ktx2.setTranscoderPath(`${decoderBasePath}basis/`);
  ktx2.detectSupport(renderer);

  const gltf = new GLTFLoader();
  gltf.setDRACOLoader(draco);
  gltf.setKTX2Loader(ktx2);

  return {
    gltf,
    dispose: () => {
      draco.dispose();
      ktx2.dispose();
    },
  };
}
```

### Bounding-Box Normalization & Ground Alignment
Imported `.glb` models often arrive at `100x` scale (cm vs m), offset off-origin, or floating/sunk along Y. Normalize every loaded asset inside a wrapper `THREE.Group` so its base sits cleanly at `(0, 0, 0)`.

```js
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

export function normalizeModelToGround(rawScene, targetHeight = 2.0, { castShadow = true, receiveShadow = true } = {}) {
  const root = new THREE.Group();
  root.add(rawScene);

  // Measure raw bounds
  rawScene.updateMatrixWorld(true);
  _box.setFromObject(rawScene);
  _box.getSize(_size);

  const safeH = Math.max(_size.y, 1e-5);
  const scale = targetHeight / safeH;
  rawScene.scale.multiplyScalar(scale);

  // Re-measure after scaling to center X/Z and snap min.y to y = 0
  rawScene.updateMatrixWorld(true);
  _box.setFromObject(rawScene);
  _box.getCenter(_center);

  rawScene.position.x -= _center.x;
  rawScene.position.z -= _center.z;
  rawScene.position.y -= _box.min.y;

  rawScene.traverse((node) => {
    if (node.isMesh) {
      node.castShadow = castShadow;
      node.receiveShadow = receiveShadow;
    }
  });

  return root;
}
```

**Failure modes:**
- **Scaling `Box3` before calling `updateMatrixWorld(true)`:** `Box3.setFromObject` reads stale world matrices on newly attached models, leaving the character floating or buried underground.
- **Animating a `SkinnedMesh` directly instead of the wrapper `Group`:** Mutating `rawScene.position` during gameplay clobbers the normalization offset; always move/rotate the returned `root` `Group`.
