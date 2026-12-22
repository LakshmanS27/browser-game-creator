import { WORLD_HEIGHT, WORLD_WIDTH, type SimSnapshot } from "../sim/engine";

export class CanvasView {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private cssW = 960;
  private cssH = 600;
  private dpr = 1;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;

  constructor(canvas: HTMLCanvasElement) {
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("2D canvas context unavailable");
    }
    this.canvas = canvas;
    this.ctx = context;
    this.resize();
  }

  resize(): void {
    this.cssW = Math.max(320, window.innerWidth);
    this.cssH = Math.max(240, window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.cssW * this.dpr);
    this.canvas.height = Math.floor(this.cssH * this.dpr);
    // Portrait screens would shrink the whole arena to a thin strip, so zoom and pan.
    const contain = Math.min(this.cssW / WORLD_WIDTH, this.cssH / WORLD_HEIGHT);
    this.scale = this.cssH > this.cssW ? Math.min(contain * 1.5, this.cssH / WORLD_HEIGHT) : contain;
    this.offsetX = (this.cssW - WORLD_WIDTH * this.scale) * 0.5;
    this.offsetY = (this.cssH - WORLD_HEIGHT * this.scale) * 0.5;
  }

  render(snap: SimSnapshot): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = "#070b14";
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    const shakeX = snap.shake > 0 ? Math.sin(snap.simTime * 57) * snap.shake : 0;
    const shakeY = snap.shake > 0 ? Math.cos(snap.simTime * 71) * snap.shake : 0;

    const overflow = WORLD_WIDTH * this.scale - this.cssW;
    const panX = overflow > 0
      ? -Math.max(0, Math.min(overflow, snap.player.x * this.scale - this.cssW * 0.5))
      : this.offsetX;

    ctx.translate(panX + shakeX, this.offsetY + shakeY);
    ctx.scale(this.scale, this.scale);

    ctx.fillStyle = "#0b1222";
    ctx.fillRect(10, 10, WORLD_WIDTH - 20, WORLD_HEIGHT - 20);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.38)";
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, WORLD_WIDTH - 20, WORLD_HEIGHT - 20);

    for (const orb of snap.orbs) {
      const r = orb.radius + Math.sin(orb.pulse) * 2;
      ctx.fillStyle = orb.gold ? "#fbbf24" : "#38bdf8";
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const h of snap.hazards) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.spin);
      ctx.fillStyle = "#f43f5e";
      ctx.fillRect(-h.radius, -h.radius, h.radius * 2, h.radius * 2);
      ctx.restore();
    }

    const p = snap.player;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.facingY, p.facingX));
    ctx.fillStyle = p.dashTimer > 0 ? "#fbbf24" : "#38bdf8";
    ctx.beginPath();
    ctx.moveTo(p.radius + 3, 0);
    ctx.lineTo(-p.radius * 0.85, -p.radius * 0.8);
    ctx.lineTo(-p.radius * 0.85, p.radius * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    for (const pt of snap.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}
