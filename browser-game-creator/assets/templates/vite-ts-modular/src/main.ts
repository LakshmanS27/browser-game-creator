import {
  FIXED_DT,
  GameEngine,
  MAX_FRAME_DT,
  MAX_SUBSTEPS,
  type InputIntent,
} from "./sim/engine";
import { CanvasView } from "./render/view";

const GAME_TITLE = "{{GAME_TITLE}}";
const STORAGE_PREFIX = "{{GAME_SLUG}}";

const memoryStorage = new Map<string, string>();
const safeStorage = {
  get(key: string, fallback = "0"): string {
    try {
      const value = window.localStorage.getItem(key);
      return value !== null ? value : (memoryStorage.get(key) ?? fallback);
    } catch {
      return memoryStorage.get(key) ?? fallback;
    }
  },
  set(key: string, value: string): void {
    memoryStorage.set(key, value);
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore storage denial in sandboxed or private contexts.
    }
  },
};

class SoundSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = safeStorage.get(`${STORAGE_PREFIX}:muted`, "0") === "1";

  unlock(): void {
    const AudioCtor = window.AudioContext;
    if (!AudioCtor) return;
    if (!this.ctx) {
      this.ctx = new AudioCtor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.2;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(next: boolean): void {
    this.muted = next;
    safeStorage.set(`${STORAGE_PREFIX}:muted`, next ? "1" : "0");
    if (this.master && this.ctx) {
      this.master.gain.setValueAtTime(next ? 0 : 0.2, this.ctx.currentTime);
    }
  }

  playTone(f0: number, f1: number, dur: number, type: OscillatorType = "triangle"): void {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), now + dur);
    gain.gain.setValueAtTime(0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
}

const canvas = document.getElementById("game-canvas") as HTMLCanvasElement;
const hudScore = document.getElementById("hud-score") as HTMLElement;
const hudBest = document.getElementById("hud-best") as HTMLElement;
const hudCombo = document.getElementById("hud-combo") as HTMLElement;
const hudHp = document.getElementById("hud-hp") as HTMLElement;
const overlay = document.getElementById("overlay") as HTMLElement;
const overlayTitle = document.getElementById("overlay-title") as HTMLElement;
const overlayDesc = document.getElementById("overlay-desc") as HTMLElement;
const btnPrimary = document.getElementById("btn-primary") as HTMLButtonElement;
const btnMute = document.getElementById("btn-mute") as HTMLButtonElement;
const btnPause = document.getElementById("btn-pause") as HTMLButtonElement;
const btnTouchToggle = document.getElementById("btn-touch-toggle") as HTMLButtonElement;
const touchDeck = document.getElementById("touch-deck") as HTMLElement;
const touchStick = document.getElementById("touch-stick") as HTMLElement;
const stickKnob = document.getElementById("stick-knob") as HTMLElement;
const touchDash = document.getElementById("touch-dash") as HTMLButtonElement;

function parseSeedParam(fallback = 202501): number {
  try {
    const raw = new URLSearchParams(window.location.search).get("seed");
    if (raw !== null && raw.trim() !== "") {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed >>> 0;
    }
  } catch {
    // Ignore malformed query strings
  }
  return fallback >>> 0;
}

const initialBest = Number(safeStorage.get(`${STORAGE_PREFIX}:highscore`, "0")) || 0;
const engine = new GameEngine(GAME_TITLE, initialBest, parseSeedParam(202501));
const view = new CanvasView(canvas);
const synth = new SoundSynth();

const uiCache = {
  score: -1,
  best: -1,
  combo: -1,
  hp: -1,
  muted: null as boolean | null,
  mode: "",
};

const heldKeys = new Set<string>();
const touchState = { pointerId: null as number | null, originX: 0, originY: 0, moveX: 0, moveY: 0, dash: false };
let dashQueued = false;

function readIntent(): InputIntent {
  let kx = 0;
  let ky = 0;
  if (heldKeys.has("KeyA") || heldKeys.has("ArrowLeft")) kx -= 1;
  if (heldKeys.has("KeyD") || heldKeys.has("ArrowRight")) kx += 1;
  if (heldKeys.has("KeyW") || heldKeys.has("ArrowUp")) ky -= 1;
  if (heldKeys.has("KeyS") || heldKeys.has("ArrowDown")) ky += 1;

  const intent: InputIntent = {
    moveX: kx + touchState.moveX,
    moveY: ky + touchState.moveY,
    dashJustPressed: dashQueued || touchState.dash,
  };
  dashQueued = false;
  touchState.dash = false;
  return intent;
}

function syncUI(): void {
  const snap = engine.getSnapshot();
  if (uiCache.score !== snap.score) {
    uiCache.score = snap.score;
    hudScore.textContent = String(snap.score);
  }
  if (uiCache.best !== snap.bestScore) {
    uiCache.best = snap.bestScore;
    hudBest.textContent = String(snap.bestScore);
  }
  if (uiCache.combo !== snap.combo) {
    uiCache.combo = snap.combo;
    hudCombo.textContent = `x${snap.combo}`;
  }
  if (uiCache.hp !== snap.player.hp) {
    uiCache.hp = snap.player.hp;
    hudHp.textContent = String(snap.player.hp);
  }
  if (uiCache.muted !== synth.muted) {
    uiCache.muted = synth.muted;
    btnMute.textContent = synth.muted ? "SFX Off" : "SFX On";
    btnMute.setAttribute("aria-pressed", synth.muted ? "true" : "false");
  }

  if (uiCache.mode !== snap.mode) {
    uiCache.mode = snap.mode;
    btnPause.textContent = snap.mode === "paused" ? "Resume" : "Pause";
    if (snap.mode === "playing") {
      overlay.classList.add("hidden");
    } else {
      overlay.classList.remove("hidden");
      overlayTitle.textContent =
        snap.mode === "paused" ? "Paused" : snap.mode === "gameover" ? `Game Over (${snap.score})` : GAME_TITLE;
      overlayDesc.textContent =
        snap.mode === "paused"
          ? "Simulation paused."
          : snap.mode === "gameover"
            ? `Best score: ${snap.bestScore}. Press Play Again to restart.`
            : "Modular TypeScript simulation. Collect cores, dash cleanly, and avoid crimson drones.";
      btnPrimary.textContent = snap.mode === "paused" ? "Resume" : snap.mode === "gameover" ? "Play Again" : "Start Run";
    }
  }
}

function startRun(): void {
  dashQueued = false;
  touchState.dash = false;
  engine.reset("playing");
  syncUI();
}

function stepAndFlush(dt: number): void {
  const prevBest = engine.bestScore;
  engine.step(dt, readIntent());
  if (engine.bestScore > prevBest) {
    safeStorage.set(`${STORAGE_PREFIX}:highscore`, String(engine.bestScore));
  }
  for (const ev of engine.consumeEvents()) {
    if (ev.type === "pickup") synth.playTone(460 + (ev.combo ?? 1) * 35, 720, 0.12, "triangle");
    else if (ev.type === "dash") synth.playTone(240, 580, 0.12, "sawtooth");
    else if (ev.type === "hit") synth.playTone(170, 55, 0.22, "square");
  }
  syncUI();
}

const BLOCKED_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "]);

window.addEventListener("keydown", (e) => {
  if (BLOCKED_KEYS.has(e.code) || BLOCKED_KEYS.has(e.key)) e.preventDefault();
  // Let a keyboard-focused button handle its own activation.
  if ((e.code === "Enter" || e.code === "Space") && e.target instanceof HTMLButtonElement) return;
  synth.unlock();
  heldKeys.add(e.code);
  if (e.repeat) return; // held keys must not re-toggle pause, mute, or restart

  if (e.code === "Space" && engine.mode === "playing") dashQueued = true;
  else if (
    (e.code === "Enter" || e.code === "Space") &&
    (engine.mode === "title" || (engine.mode === "gameover" && engine.gameoverTimer >= 0.25))
  ) {
    startRun();
  } else if (e.code === "KeyP" || e.code === "Escape") {
    engine.togglePause();
    syncUI();
  } else if (e.code === "KeyR" && engine.mode !== "title") {
    startRun();
  } else if (e.code === "KeyM") {
    synth.setMuted(!synth.muted);
    syncUI();
  }
}, { passive: false });

window.addEventListener("keyup", (e) => heldKeys.delete(e.code));
function suspend(): void {
  heldKeys.clear();
  touchState.pointerId = null;
  touchState.moveX = 0;
  touchState.moveY = 0;
  stickKnob.style.transform = "translate3d(0px, 0px, 0px)";
  if (engine.mode === "playing") {
    engine.togglePause();
    syncUI();
  }
}
window.addEventListener("blur", suspend);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) suspend();
});
window.addEventListener("resize", () => view.resize());

btnPrimary.addEventListener("click", () => {
  btnPrimary.blur();
  synth.unlock();
  if (engine.mode === "paused") engine.togglePause();
  else startRun();
  syncUI();
});
btnPause.addEventListener("click", () => {
  btnPause.blur();
  synth.unlock();
  engine.togglePause();
  syncUI();
});
btnMute.addEventListener("click", () => {
  btnMute.blur();
  synth.unlock();
  synth.setMuted(!synth.muted);
  syncUI();
});
btnTouchToggle.addEventListener("click", () => {
  btnTouchToggle.blur();
  const shown = getComputedStyle(touchDeck).display !== "none";
  touchDeck.classList.toggle("off", shown);
  touchDeck.classList.toggle("visible", !shown);
});

touchStick.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  synth.unlock();
  touchState.pointerId = e.pointerId;
  touchStick.setPointerCapture(e.pointerId);
  const rect = touchStick.getBoundingClientRect();
  touchState.originX = rect.left + rect.width * 0.5;
  touchState.originY = rect.top + rect.height * 0.5;
});
touchStick.addEventListener("pointermove", (e) => {
  if (e.pointerId !== touchState.pointerId) return;
  const maxR = 40;
  const dx = e.clientX - touchState.originX;
  const dy = e.clientY - touchState.originY;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(dist, maxR);
  const ang = Math.atan2(dy, dx);
  stickKnob.style.transform = `translate3d(${(Math.cos(ang) * clamped).toFixed(1)}px, ${(Math.sin(ang) * clamped).toFixed(1)}px, 0px)`;
  touchState.moveX = dist > 6 ? (dx / dist) * (clamped / maxR) : 0;
  touchState.moveY = dist > 6 ? (dy / dist) * (clamped / maxR) : 0;
});
const resetStick = (e: PointerEvent) => {
  if (e.pointerId !== touchState.pointerId) return;
  touchState.pointerId = null;
  touchState.moveX = 0;
  touchState.moveY = 0;
  stickKnob.style.transform = "translate3d(0px, 0px, 0px)";
};
touchStick.addEventListener("pointerup", resetStick);
touchStick.addEventListener("pointercancel", resetStick);
touchDash.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  synth.unlock();
  if (engine.mode === "playing") touchState.dash = true;
});

declare global {
  interface Window {
    render_game_to_text: () => string;
    advanceTime: (ms: number) => string;
    resumeRealtime: () => void;
  }
}

window.render_game_to_text = () => engine.renderToText();
// The first advanceTime() call takes the clock from requestAnimationFrame, so
// test runs are exact. resumeRealtime() hands it back.
let manualClock = false;
window.resumeRealtime = () => {
  manualClock = false;
};
window.advanceTime = (ms: number) => {
  manualClock = true;
  accumulator = 0;
  const safeMs = Math.max(0, Number(ms) || 0);
  const steps = safeMs > 0 ? Math.floor((safeMs + 1e-6) / (FIXED_DT * 1000)) : 0;
  for (let i = 0; i < steps; i++) stepAndFlush(FIXED_DT);
  view.render(engine.getSnapshot());
  return window.render_game_to_text();
};

let lastTime = performance.now();
let accumulator = 0;

function frame(now: number): void {
  const rawDt = Math.max(0, (now - lastTime) / 1000);
  lastTime = now;
  if (!manualClock) accumulator += Math.min(rawDt, MAX_FRAME_DT);

  let substeps = 0;
  while (accumulator >= FIXED_DT && substeps < MAX_SUBSTEPS) {
    stepAndFlush(FIXED_DT);
    accumulator -= FIXED_DT;
    substeps++;
  }
  if (substeps === MAX_SUBSTEPS) accumulator = 0;

  view.render(engine.getSnapshot());
  window.requestAnimationFrame(frame);
}

syncUI();
view.render(engine.getSnapshot());
window.requestAnimationFrame(frame);
