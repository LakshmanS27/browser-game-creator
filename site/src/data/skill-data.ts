export interface InstallTarget {
  id: "antigravity" | "agents" | "claude"
  label: string
  path: string
  command: string
}

export interface WorkflowPhase {
  step: number
  id: string
  title: string
  reference: string
  script?: string
  summary: string
  outputs: string[]
  guardrail: string
}

export interface AuditRuleSpec {
  id: string
  severity: "error" | "warning"
  title: string
  summary: string
  brokenSnippet: string
  fixedSnippet: string
}

export interface ReferenceModule {
  file: string
  title: string
  lines: number
  whenToLoad: string
  highlights: string[]
}

export interface EcosystemRow {
  source: string
  strengthAdopted: string
  gapSolved: string
  status: string
}

export const GITHUB_REPO_URL = "https://github.com/LakshmanS27/browser-game-creator"

export const INSTALL_TARGETS: InstallTarget[] = [
  {
    id: "antigravity",
    label: "Antigravity",
    path: "~/.gemini/config/skills/browser-game-creator",
    command: `git clone ${GITHUB_REPO_URL}.git && mkdir -p ~/.gemini/config/skills && cp -r browser-game-creator/browser-game-creator ~/.gemini/config/skills/browser-game-creator`,
  },
  {
    id: "agents",
    label: "Codex / Cursor",
    path: ".agents/skills/browser-game-creator",
    command: `git clone ${GITHUB_REPO_URL}.git && mkdir -p .agents/skills && cp -r browser-game-creator/browser-game-creator .agents/skills/browser-game-creator`,
  },
  {
    id: "claude",
    label: "Claude Code",
    path: "~/.claude/skills/browser-game-creator",
    command: `git clone ${GITHUB_REPO_URL}.git && mkdir -p ~/.claude/skills && cp -r browser-game-creator/browser-game-creator ~/.claude/skills/browser-game-creator`,
  },
]

export const WORKFLOW_PHASES: WorkflowPhase[] = [
  {
    step: 1,
    id: "engine",
    title: "Select Engine & Delivery",
    reference: "references/engine-selection.md",
    summary:
      "Match scope to the lightest stack: Canvas 2D, PixiJS v8, or Phaser 3 for 2D; Three.js or Babylon.js for 3D; zero-build ESM importmap or Vite + TypeScript.",
    outputs: ["Locked engine choice", "Pinned semver CDN or package.json", "Zero-build vs Vite+TS decision"],
    guardrail: "Never pull a heavy framework when pure Canvas 2D (<300 entities) or core Three.js keeps simulation cleaner.",
  },
  {
    step: 2,
    id: "math",
    title: "Lock Architecture & Math",
    reference: "references/architecture-and-loop.md",
    script: "scripts/calc_game_math.py",
    summary:
      "Separate pure DOM-free sim/ from render/. Run calc_game_math.py for deterministic jump arcs, fixed timestep constants, springs, and perspective camera FOV distance.",
    outputs: ["FIXED_DT = 1/60s, MAX_FRAME_DT = 0.05s", "Lowercase FSM states", "window.render_game_to_text() + advanceTime(ms)"],
    guardrail: "Never estimate jump arcs or camera frustums in prose—compute exact constants before writing gameplay code.",
  },
  {
    step: 3,
    id: "scaffold",
    title: "Scaffold Starter",
    reference: "assets/templates/",
    script: "scripts/scaffold_game.py",
    summary:
      "Instantiate a runnable starter pre-wired with fixed-timestep accumulator, HiDPI DPR scaling, audio gesture unlock, and observability hooks.",
    outputs: ["2d-canvas-zero-build", "3d-threejs-zero-build (r188)", "vite-ts-modular (sim/ + render/)"],
    guardrail: "Refuse non-empty target overwrites unless --force is explicit; escape --title cleanly for HTML and TS.",
  },
  {
    step: 4,
    id: "systems",
    title: "Build 2D or 3D Systems",
    reference: "references/2d-systems.md | 3d-systems.md",
    summary:
      "Load ONLY the dimension reference you need. Implement spatial hashes, coyote time & jump buffering (2D) or texel-snapped shadows, InstancedMesh, and Rapier decoupling (3D).",
    outputs: ["SpatialHashGrid / AABB / SAT", "InstancedMesh & recursive .dispose()", "Zero-GC scratch vectors"],
    guardrail: "Zero allocations inside stepSim() or render() so garbage collection never stalls 60 fps pacing.",
  },
  {
    step: 5,
    id: "juice",
    title: "Juice & Procedural Audio",
    reference: "references/juice-audio-and-procedural.md",
    summary:
      "Add hitstop (15-80ms), trauma^2 camera shake, squash-and-stretch springs, swap-remove particle pools, procedural PBR/pixel textures, and Web Audio SFX synthesis.",
    outputs: ["SoundEngine + DynamicsCompressor", "Gesture-unlocked AudioContext", "Zero external broken asset URLs"],
    guardrail: "Throttle rapid SFX (25-45ms) and route all voices through a master compressor to prevent clipping.",
  },
  {
    step: 6,
    id: "hud",
    title: "Wire HUD & Input Intents",
    reference: "references/ui-input-and-playtest.md",
    summary:
      "Merge keyboard, mouse/PointerLock, virtual touch stick, and Gamepad polling into one semantic InputIntent snapshot per tick with safe-area HUD layout.",
    outputs: ["uiCache guarded HUD updates", ".blur() on toolbar buttons", "Try/catch safeStorage wrapper"],
    guardrail: "Never rebuild innerHTML 60x/sec or leave focused buttons where Space/Enter re-triggers toolbar actions.",
  },
  {
    step: 7,
    id: "verify",
    title: "Strict Audit & Live Playtest",
    reference: "assets/checklists/playtest-rubric.json",
    script: "scripts/audit_game.py + playtest_game.mjs",
    summary:
      "Run audit_game.py --strict, then playtest_game.mjs in a headless browser: deterministic stepping, pause, restart, mobile, zero console errors, and screenshots to inspect.",
    outputs: ["0 errors & 0 warnings (--strict)", "Verified title -> playing -> gameover -> restart", "Clean pool & GPU disposal on reset"],
    guardrail: "Static checks cannot catch WebGL shader errors or broken importmaps—live HTTP browser playtesting is mandatory.",
  },
]

export const AUDIT_RULES: AuditRuleSpec[] = [
  {
    id: "unclamped-dt",
    severity: "warning",
    title: "Unclamped Frame Delta",
    summary: "Tab switches produce multi-second dt spikes that tunnel entities through floors and walls.",
    brokenSnippet: `function frame(now) {\n  const dt = (now - last) / 1000;\n  updatePlayer(dt); // 8.4s spike after tab switch!\n}`,
    fixedSnippet: `const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));\naccum += dt;\nwhile (accum >= FIXED_DT && steps < 5) { stepSim(FIXED_DT); accum -= FIXED_DT; steps++; }`,
  },
  {
    id: "no-setinterval-loop",
    severity: "warning",
    title: "setInterval Render Loop",
    summary: "setInterval drifts against display vsync, causing micro-stutter and wasted background ticks.",
    brokenSnippet: `setInterval(() => {\n  stepGame(0.016);\n  drawCanvas();\n}, 16);`,
    fixedSnippet: `function loop(nowMs) {\n  rafId = requestAnimationFrame(loop);\n  // fixed-timestep accumulator\n}`,
  },
  {
    id: "missing-dpr-scaling",
    severity: "warning",
    title: "Missing HiDPI DPR Scaling",
    summary: "Unscaled canvases look blurry on Retina/HiDPI displays or allocate 9x pixels at DPR 3+.",
    brokenSnippet: `canvas.width = window.innerWidth;\ncanvas.height = window.innerHeight;`,
    fixedSnippet: `const dpr = Math.min(window.devicePixelRatio || 1, 2);\ncanvas.width = Math.round(w * dpr);\ncanvas.height = Math.round(h * dpr);\nctx.setTransform(dpr, 0, 0, dpr, 0, 0);`,
  },
  {
    id: "audiocontext-no-resume",
    severity: "error",
    title: "Un-unlocked AudioContext",
    summary: "Browsers suspend Web Audio until a user gesture—bare AudioContext silently drops SFX.",
    brokenSnippet: `const ctx = new AudioContext();\nplayLaser(ctx); // stays 'suspended'`,
    fixedSnippet: `if (ctx.state === "suspended") {\n  await ctx.resume();\n}`,
  },
  {
    id: "missing-key-preventdefault",
    severity: "warning",
    title: "Scroll-Hijacking Game Keys",
    summary: "Arrow keys and Space scroll the browser viewport or re-click focused HUD buttons mid-play.",
    brokenSnippet: `window.addEventListener("keydown", (e) => {\n  held.add(e.code);\n});`,
    fixedSnippet: `if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"].includes(e.code)) {\n  e.preventDefault();\n}`,
  },
  {
    id: "unguarded-localstorage",
    severity: "warning",
    title: "Unguarded localStorage",
    summary: "Sandboxed iframes and private browsing throw SecurityError or QuotaExceededError.",
    brokenSnippet: `const best = Number(localStorage.getItem("best") || 0);`,
    fixedSnippet: `let best = 0;\ntry { best = Number(localStorage.getItem("best") || 0); } catch {}`,
  },
  {
    id: "three-missing-dispose",
    severity: "error",
    title: "Three.js GPU Memory Leak",
    summary: "scene.remove(mesh) leaves GPU vertex buffers and textures allocated across restarts.",
    brokenSnippet: `function resetArena() {\n  scene.clear(); // leaks VRAM every restart\n}`,
    fixedSnippet: `obj.traverse((child) => {\n  child.geometry?.dispose();\n  child.material?.dispose();\n});\nrenderer.dispose();`,
  },
  {
    id: "missing-observability-hooks",
    severity: "error",
    title: "Missing QA Observability Hooks",
    summary: "Without render_game_to_text() and advanceTime(ms), agents test blindly via flaky timers.",
    brokenSnippet: `// Internal state trapped inside IIFE closure\nlet score = 0, player = { x: 0, y: 0 };`,
    fixedSnippet: `window.render_game_to_text = () => JSON.stringify({ mode, tick, simTime, score, player, entities });\nwindow.advanceTime = (ms) => { stepFixedMs(ms); return window.render_game_to_text(); };`,
  },
  {
    id: "unpinned-cdn-latest",
    severity: "error",
    title: "Unpinned @latest CDN URL",
    summary: "Unpinned CDN imports break zero-build HTML games whenever upstream ships a breaking release.",
    brokenSnippet: `"three": "https://cdn.jsdelivr.net/npm/three@latest/build/three.module.js"`,
    fixedSnippet: `"three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js"`,
  },
  {
    id: "audio-ramp-to-zero",
    severity: "error",
    title: "Audio Ramp to Zero",
    summary: "Web Audio exponential ramps cannot reach 0 and throw a RangeError.",
    brokenSnippet: `gain.gain.exponentialRampToValueAtTime(0, t + 0.1);`,
    fixedSnippet: `gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);`,
  },
  {
    id: "unresolved-placeholder",
    severity: "error",
    title: "Unresolved Template Placeholder",
    summary: "A starter copied by hand can ship with its title and slug never filled in.",
    brokenSnippet: `<title>{{GAME_TITLE}}</title>`,
    fixedSnippet: `<title>Neon Drift</title>`,
  },
  {
    id: "sim-math-random",
    severity: "error",
    title: "Unseeded Randomness in sim/",
    summary: "Math.random() in simulation code makes seeded replays diverge.",
    brokenSnippet: `const x = Math.random() * WORLD_W;`,
    fixedSnippet: `const x = state.rng() * WORLD_W;`,
  },
  {
    id: "sim-platform-access",
    severity: "warning",
    title: "DOM or Clock Access in sim/",
    summary: "Simulation that reads the DOM or wall clock cannot be stepped deterministically.",
    brokenSnippet: `const now = performance.now();`,
    fixedSnippet: `state.simTime += dt;`,
  },
]

export const REFERENCE_MODULES: ReferenceModule[] = [
  {
    file: "references/engine-selection.md",
    title: "Engine & Delivery Selection",
    lines: 126,
    whenToLoad: "Phase 1 — Choosing stack & CDN pins",
    highlights: ["2D/3D engine trade-offs", "Pinned Three/Pixi/Phaser/Babylon CDNs", "When NOT to use a framework"],
  },
  {
    file: "references/architecture-and-loop.md",
    title: "Loop, FSM & Determinism",
    lines: 248,
    whenToLoad: "Phase 2 — Locking core architecture",
    highlights: ["Pure sim/ vs render/ split", "Fixed 60 Hz accumulator", "Mulberry32 + render_game_to_text()"],
  },
  {
    file: "references/2d-systems.md",
    title: "2D Game Systems",
    lines: 531,
    whenToLoad: "Phase 4 (2D only)",
    highlights: ["Viewport2D + SpatialHashGrid", "Coyote time & jump buffering", "Pixel snapping & PixiJS v8 init"],
  },
  {
    file: "references/3d-systems.md",
    title: "3D Game Systems",
    lines: 500,
    whenToLoad: "Phase 4 (3D only)",
    highlights: ["Texel-snapped shadow frustums", "InstancedPool & .dispose()", "Rapier physics & spring-arm cam"],
  },
  {
    file: "references/juice-audio-and-procedural.md",
    title: "Juice, Procedural & Web Audio",
    lines: 689,
    whenToLoad: "Phase 5 — Feel, assets & SFX",
    highlights: ["Hitstop + trauma^2 + SquashSpring", "Zero-URL procedural PBR/sprites", "Copy-ready SoundEngine synth"],
  },
  {
    file: "references/ui-input-and-playtest.md",
    title: "HUD, Input & Playtest QA",
    lines: 250,
    whenToLoad: "Phases 6–7 — Controls & QA",
    highlights: ["Unified InputIntent + Gamepad", "Safe-area virtual touch stick", "Deterministic Playwright/browser QA"],
  },
]

export const ECOSYSTEM_SYNTHESIS: EcosystemRow[] = [
  {
    source: "openai/skills (develop-web-game)",
    strengthAdopted: "render_game_to_text(), advanceTime(ms), seeded PRNG & screenshot QA loop",
    gapSolved: "Added full 2D/3D engine guidance, procedural audio, juice, and zero-Node audit script",
    status: "Integrated",
  },
  {
    source: "majidmanzarpour/threejs-game-skills",
    strengthAdopted: "Hitstop, camera trauma, mobile safe-area HUD, explicit UI anti-patterns",
    gapSolved: "Unified into one lean skill (no 7-skill router overhead) + 100% offline procedural assets",
    status: "Integrated",
  },
  {
    source: "kawaicutout/html-game-skill",
    strengthAdopted: "Zero-dependency 2D pure sim/render split and instant single-file portability",
    gapSolved: "Expanded to 3D Three.js/Babylon, Web Audio synthesis, touch/gamepad, and Vite+TS mode",
    status: "Integrated",
  },
  {
    source: "pixijs-skills & threejs-skills",
    strengthAdopted: "PixiJS v8 async init pitfall, InstancedMesh, recursive .dispose(), zero-GC loops",
    gapSolved: "Wrapped graphics APIs inside a full boot -> play -> gameover -> restart lifecycle",
    status: "Integrated",
  },
  {
    source: "awesome-gamedev-agent-skills",
    strengthAdopted: "Deterministic CLI math helpers and progressive-disclosure reference files",
    gapSolved: "Eliminated 80-skill description truncation risk with one A+-audited entrypoint",
    status: "Integrated",
  },
]

export const ENGINE_OPTIONS = [
  { value: "canvas2d", dim: "2d", label: "Canvas 2D (Zero dependencies)", cdn: "Native HTML5 Canvas" },
  { value: "phaser", dim: "2d", label: "Phaser 3 (3.87.0)", cdn: "phaser@3.87.0" },
  { value: "pixijs", dim: "2d", label: "PixiJS v8 (8.6.6)", cdn: "pixi.js@8.6.6" },
  { value: "threejs", dim: "3d", label: "Three.js (r170)", cdn: "three@0.170.0" },
  { value: "babylonjs", dim: "3d", label: "Babylon.js (7.42.0)", cdn: "@babylonjs/core@7.42.0" },
] as const
