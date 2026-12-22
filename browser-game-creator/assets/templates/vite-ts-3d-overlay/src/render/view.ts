import * as THREE from "three";
import { WORLD_HEIGHT, WORLD_WIDTH, type SimSnapshot } from "../sim/engine";

/**
 * Three.js view over the planar simulation: sim (x, y) pixels map to world
 * (x, z) units on the floor. The sim stays free of rendering concerns.
 */
const SCALE = 1 / 32;
const HALF_W = (WORLD_WIDTH * SCALE) / 2;
const HALF_D = (WORLD_HEIGHT * SCALE) / 2;
const MAX_ORBS = 16;
const MAX_HAZARDS = 16;
const MAX_PARTICLES = 256;
const CAM_DIR = new THREE.Vector3(0, 0.78, 0.63).normalize();

const toX = (x: number) => x * SCALE - HALF_W;
const toZ = (y: number) => y * SCALE - HALF_D;

export class CanvasView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.1, 400);
  private readonly camBase = new THREE.Vector3();
  private readonly player: THREE.Mesh;
  private readonly orbs: THREE.InstancedMesh;
  private readonly hazards: THREE.InstancedMesh;
  private readonly particles: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly corner = new THREE.Vector3();
  private readonly disposables: { dispose(): void }[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.scene.background = new THREE.Color(0x050814);
    this.scene.add(new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 0.9));
    const sun = new THREE.DirectionalLight(0xe0f2fe, 1.6);
    sun.position.set(10, 22, 12);
    this.scene.add(sun);

    const floor = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(HALF_W * 2, 0.5, HALF_D * 2)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x0b1222, roughness: 0.75 })),
    );
    floor.position.y = -0.25;
    const edges = new THREE.LineSegments(
      this.track(new THREE.EdgesGeometry(floor.geometry)),
      this.track(new THREE.LineBasicMaterial({ color: 0x38bdf8 })),
    );
    edges.position.copy(floor.position);
    this.scene.add(floor, edges);

    const hull = this.track(new THREE.ConeGeometry(0.5, 1.2, 4));
    hull.rotateZ(-Math.PI / 2); // nose along +x, the sim's zero heading
    this.player = new THREE.Mesh(hull, this.material(0x38bdf8, 0x0ea5e9));
    this.scene.add(this.player);

    this.orbs = this.pool(new THREE.OctahedronGeometry(1, 0), this.material(0xffffff, 0x333333), MAX_ORBS);
    this.hazards = this.pool(new THREE.BoxGeometry(2, 2, 2), this.material(0xf43f5e, 0xbe123c), MAX_HAZARDS);
    this.particles = this.pool(new THREE.BoxGeometry(2, 2, 2), this.track(new THREE.MeshBasicMaterial()), MAX_PARTICLES);
    this.resize();
  }

  resize(): void {
    const width = Math.max(320, window.innerWidth);
    const height = Math.max(240, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.fitCamera();
  }

  render(snap: SimSnapshot): void {
    const p = snap.player;
    this.player.position.set(toX(p.x), 0.6, toZ(p.y));
    this.player.rotation.y = -Math.atan2(p.facingY, p.facingX);
    this.player.visible = !(p.invuln > 0 && Math.floor(p.invuln * 18) % 2 === 0);

    this.orbs.count = Math.min(snap.orbs.length, MAX_ORBS);
    for (let i = 0; i < this.orbs.count; i++) {
      const orb = snap.orbs[i];
      this.place(this.orbs, i, orb.x, orb.y, 0.7, orb.radius * SCALE * 1.4, orb.pulse * 0.4);
      this.orbs.setColorAt(i, this.color.set(orb.gold ? 0xfbbf24 : 0x38bdf8));
    }

    this.hazards.count = Math.min(snap.hazards.length, MAX_HAZARDS);
    for (let i = 0; i < this.hazards.count; i++) {
      const h = snap.hazards[i];
      this.place(this.hazards, i, h.x, h.y, 0.5, h.radius * SCALE, h.spin);
    }

    this.particles.count = Math.min(snap.particles.length, MAX_PARTICLES);
    for (let i = 0; i < this.particles.count; i++) {
      const pt = snap.particles[i];
      this.place(this.particles, i, pt.x, pt.y, 0.6, pt.size * SCALE * (pt.life / pt.maxLife), 0);
      this.particles.setColorAt(i, this.color.set(pt.color));
    }

    for (const mesh of [this.orbs, this.hazards, this.particles]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    const shake = snap.shake * SCALE;
    this.camera.position.set(
      this.camBase.x + Math.sin(snap.simTime * 57) * shake,
      this.camBase.y,
      this.camBase.z + Math.cos(snap.simTime * 71) * shake,
    );
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    for (const item of this.disposables) item.dispose();
    this.renderer.dispose();
  }

  /** Back away along a fixed view direction until the floor corners are visible. */
  private fitCamera(): void {
    for (let dist = 12; dist <= 160; dist += 1) {
      this.camera.position.copy(CAM_DIR).multiplyScalar(dist);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateMatrixWorld();
      let fits = true;
      for (let i = 0; i < 4; i++) {
        this.corner.set(i & 1 ? HALF_W : -HALF_W, 0, i & 2 ? HALF_D : -HALF_D).project(this.camera);
        if (Math.abs(this.corner.x) > 0.96 || this.corner.y > 0.78 || this.corner.y < -0.96) fits = false;
      }
      if (fits) break;
    }
    this.camBase.copy(this.camera.position);
  }

  private place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, height: number, size: number, spin: number): void {
    this.dummy.position.set(toX(x), height, toZ(y));
    this.dummy.rotation.set(0, spin, 0);
    this.dummy.scale.setScalar(Math.max(size, 0.001));
    this.dummy.updateMatrix();
    mesh.setMatrixAt(i, this.dummy.matrix);
  }

  private pool(geometry: THREE.BufferGeometry, material: THREE.Material, max: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.track(geometry), material, max);
    mesh.count = 0;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private material(color: number, emissive: number): THREE.MeshStandardMaterial {
    return this.track(new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.6, roughness: 0.3 }));
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }
}
