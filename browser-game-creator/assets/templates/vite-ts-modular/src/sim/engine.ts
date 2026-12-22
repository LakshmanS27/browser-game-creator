export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;
export const MAX_SUBSTEPS = 5;
export const WORLD_WIDTH = 960;
export const WORLD_HEIGHT = 600;
export const MAX_HP = 3;

export type GameMode = "title" | "playing" | "paused" | "gameover";

export interface InputIntent {
  moveX: number;
  moveY: number;
  dashJustPressed: boolean;
}

export interface SimEvent {
  type: "pickup" | "dash" | "hit";
  combo?: number;
}

export interface OrbEntity {
  x: number;
  y: number;
  radius: number;
  gold: boolean;
  value: number;
  pulse: number;
}

export interface HazardEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  spin: number;
  spinRate: number;
}

export interface ParticleEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface SimSnapshot {
  title: string;
  mode: GameMode;
  seed: number;
  tick: number;
  simTime: number;
  score: number;
  bestScore: number;
  combo: number;
  wave: number;
  shake: number;
  player: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    radius: number;
    hp: number;
    alive: boolean;
    invuln: number;
    dashTimer: number;
    dashCooldown: number;
    facingX: number;
    facingY: number;
  };
  orbs: readonly OrbEntity[];
  hazards: readonly HazardEntity[];
  particles: readonly ParticleEntity[];
}

function createRng(seed = 202501): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pure deterministic simulation engine (no DOM, Canvas, or WebAudio dependencies). */
export class GameEngine {
  readonly title: string;
  readonly seed: number;
  mode: GameMode = "title";
  tick = 0;
  simTime = 0;
  gameoverTimer = 0;
  score = 0;
  bestScore = 0;
  combo = 1;
  comboTimer = 0;
  wave = 1;
  collected = 0;
  shake = 0;
  hitstop = 0;
  spawnTimer = 1.6;
  events: SimEvent[] = [];

  private rng: () => number;
  /** Cosmetic randomness, kept apart so effects never change gameplay. */
  private fxRng: () => number;

  player = {
    x: WORLD_WIDTH * 0.5,
    y: WORLD_HEIGHT * 0.5,
    vx: 0,
    vy: 0,
    radius: 14,
    hp: MAX_HP,
    alive: true,
    invuln: 0,
    dashTimer: 0,
    dashCooldown: 0,
    facingX: 1,
    facingY: 0,
  };

  orbs: OrbEntity[] = [];
  hazards: HazardEntity[] = [];
  particles: ParticleEntity[] = [];

  constructor(title: string, initialBestScore = 0, seed = 202501) {
    this.title = title;
    this.bestScore = initialBestScore;
    this.seed = seed >>> 0;
    this.rng = createRng(this.seed);
    this.fxRng = createRng(this.seed ^ 0x9e3779b9);
    this.reset("title");
  }

  reset(nextMode: GameMode = "playing"): void {
    this.mode = nextMode;
    this.tick = 0;
    this.simTime = 0;
    this.gameoverTimer = 0;
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.wave = 1;
    this.collected = 0;
    this.shake = 0;
    this.hitstop = 0;
    this.spawnTimer = 1.6;
    this.events = [];
    this.rng = createRng(this.seed);
    this.fxRng = createRng(this.seed ^ 0x9e3779b9);

    this.player = {
      x: WORLD_WIDTH * 0.5,
      y: WORLD_HEIGHT * 0.5,
      vx: 0,
      vy: 0,
      radius: 14,
      hp: MAX_HP,
      alive: true,
      invuln: 0,
      dashTimer: 0,
      dashCooldown: 0,
      facingX: 1,
      facingY: 0,
    };

    this.orbs = [];
    this.hazards = [];
    this.particles = [];
    for (let i = 0; i < 4; i++) this.spawnOrb();
    for (let i = 0; i < 3; i++) this.spawnHazard();
  }

  togglePause(): void {
    if (this.mode === "playing") this.mode = "paused";
    else if (this.mode === "paused") this.mode = "playing";
  }

  consumeEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  step(dt: number, intent: InputIntent): void {
    this.shake = Math.max(0, this.shake - dt * 28);
    if (this.mode === "gameover") {
      this.gameoverTimer += dt;
      return;
    }
    if (this.mode !== "playing") return;

    this.tick += 1;
    this.simTime += dt;
    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
      return;
    }

    const p = this.player;
    p.invuln = Math.max(0, p.invuln - dt);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    p.dashTimer = Math.max(0, p.dashTimer - dt);

    if (this.combo > 1) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }

    const mag = Math.hypot(intent.moveX, intent.moveY);
    const mx = mag > 1 ? intent.moveX / mag : intent.moveX;
    const my = mag > 1 ? intent.moveY / mag : intent.moveY;

    if (Math.hypot(mx, my) > 0.1) {
      const n = Math.hypot(mx, my);
      p.facingX = mx / n;
      p.facingY = my / n;
    }

    if (intent.dashJustPressed && p.dashCooldown <= 0) {
      p.dashTimer = 0.16;
      p.dashCooldown = 0.95;
      p.invuln = Math.max(p.invuln, 0.22);
      p.vx = p.facingX * 720;
      p.vy = p.facingY * 720;
      this.shake = Math.max(this.shake, 4.5);
      this.emitParticles(p.x, p.y, "#38bdf8", 12);
      this.events.push({ type: "dash" });
    }

    if (p.dashTimer <= 0) {
      const maxSpeed = 305;
      const accel = 1850;
      const blend = Math.min(1, (accel * dt) / maxSpeed);
      p.vx += (mx * maxSpeed - p.vx) * blend;
      p.vy += (my * maxSpeed - p.vy) * blend;
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    const wallPad = p.radius + 14;
    p.x = Math.max(wallPad, Math.min(WORLD_WIDTH - wallPad, p.x));
    p.y = Math.max(wallPad, Math.min(WORLD_HEIGHT - wallPad, p.y));

    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const orb = this.orbs[i];
      orb.pulse += dt * 4.5;
      if (Math.hypot(p.x - orb.x, p.y - orb.y) <= p.radius + orb.radius + 4) {
        this.orbs.splice(i, 1);
        this.score += orb.value * this.combo;
        if (this.score > this.bestScore) this.bestScore = this.score;
        this.combo = Math.min(10, this.combo + 1);
        this.comboTimer = 3.2;
        this.collected += 1;
        this.wave = 1 + Math.floor(this.collected / 6);
        this.emitParticles(orb.x, orb.y, orb.gold ? "#fbbf24" : "#38bdf8", 12);
        this.events.push({ type: "pickup", combo: this.combo });
        this.spawnOrb();
      }
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = Math.max(1.2, 3.6 - this.wave * 0.25);
      if (this.hazards.length < Math.min(11, 3 + this.wave)) {
        this.spawnHazard();
      }
    }

    for (const h of this.hazards) {
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.spin += h.spinRate * dt;
      const pad = h.radius + 14;
      if (h.x < pad) {
        h.x = pad;
        h.vx = Math.abs(h.vx);
      } else if (h.x > WORLD_WIDTH - pad) {
        h.x = WORLD_WIDTH - pad;
        h.vx = -Math.abs(h.vx);
      }
      if (h.y < pad) {
        h.y = pad;
        h.vy = Math.abs(h.vy);
      } else if (h.y > WORLD_HEIGHT - pad) {
        h.y = WORLD_HEIGHT - pad;
        h.vy = -Math.abs(h.vy);
      }

      if (p.invuln <= 0 && Math.hypot(p.x - h.x, p.y - h.y) < p.radius + h.radius - 2) {
        p.hp -= 1;
        p.invuln = 1.25;
        this.combo = 1;
        this.comboTimer = 0;
        this.hitstop = 0.065;
        this.shake = 12;
        this.emitParticles(p.x, p.y, "#f43f5e", 18);
        this.events.push({ type: "hit" });
        if (p.hp <= 0) {
          p.hp = 0;
          p.alive = false;
          this.mode = "gameover";
          this.gameoverTimer = 0;
          return;
        }
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles[i] = this.particles[this.particles.length - 1];
        this.particles.pop();
      }
    }
  }

  getSnapshot(): SimSnapshot {
    return {
      title: this.title,
      mode: this.mode,
      seed: this.seed,
      tick: this.tick,
      simTime: this.simTime,
      score: this.score,
      bestScore: this.bestScore,
      combo: this.combo,
      wave: this.wave,
      shake: this.shake,
      player: { ...this.player },
      orbs: this.orbs,
      hazards: this.hazards,
      particles: this.particles,
    };
  }

  renderToText(): string {
    const entities: Array<Record<string, unknown>> = [];
    for (const o of this.orbs) {
      if (entities.length >= 50) break;
      entities.push({
        kind: o.gold ? "orb-gold" : "orb",
        x: Number(o.x.toFixed(1)),
        y: Number(o.y.toFixed(1)),
      });
    }
    for (const h of this.hazards) {
      if (entities.length >= 50) break;
      entities.push({
        kind: "hazard",
        x: Number(h.x.toFixed(1)),
        y: Number(h.y.toFixed(1)),
        vx: Number(h.vx.toFixed(1)),
        vy: Number(h.vy.toFixed(1)),
      });
    }
    return JSON.stringify({
      title: this.title,
      mode: this.mode,
      seed: this.seed,
      tick: this.tick,
      simTime: Number(this.simTime.toFixed(3)),
      score: this.score,
      bestScore: this.bestScore,
      combo: this.combo,
      wave: this.wave,
      coords: "top-left origin, +x right, +y down, px",
      bounds: { width: WORLD_WIDTH, height: WORLD_HEIGHT },
      player: {
        x: Number(this.player.x.toFixed(2)),
        y: Number(this.player.y.toFixed(2)),
        vx: Number(this.player.vx.toFixed(2)),
        vy: Number(this.player.vy.toFixed(2)),
        hp: this.player.hp,
        alive: this.player.alive,
        dashReady: this.player.dashCooldown <= 0,
      },
      entities,
    });
  }

  private spawnOrb(): void {
    const margin = 52;
    const x = margin + this.rng() * (WORLD_WIDTH - margin * 2);
    const y = margin + this.rng() * (WORLD_HEIGHT - margin * 2);
    const gold = this.rng() < 0.22;
    this.orbs.push({
      x,
      y,
      radius: gold ? 11 : 9,
      gold,
      value: gold ? 250 : 100,
      pulse: this.rng() * Math.PI * 2,
    });
  }

  private spawnHazard(): void {
    const edge = Math.floor(this.rng() * 4);
    const x = edge === 1 ? WORLD_WIDTH - 22 : edge === 3 ? 22 : this.rng() * WORLD_WIDTH;
    const y = edge === 0 ? 22 : edge === 2 ? WORLD_HEIGHT - 22 : this.rng() * WORLD_HEIGHT;
    const angle = Math.atan2(this.player.y - y, this.player.x - x);
    const speed = 125 + Math.min(180, this.wave * 18);
    this.hazards.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 13,
      spin: 0,
      spinRate: 2.8,
    });
  }

  private emitParticles(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = this.fxRng() * Math.PI * 2;
      const spd = 65 + this.fxRng() * 180;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.45,
        maxLife: 0.45,
        size: 3,
        color,
      });
    }
  }
}
