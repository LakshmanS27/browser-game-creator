# browser-game-creator

An agent skill and zero-dependency tooling kit for building complete, playable, QA-verified 2D and 3D browser games (zero-build single-file HTML starters and modular Vite + TypeScript projects).

**Interactive Landing Page & Live Demos:** https://lakshmans27.github.io/browser-game-creator/

## Directory Layout

```text
browser-game-creator/               # Repository root
├── README.md
└── browser-game-creator/           # Installable skill folder
    ├── SKILL.md
    ├── scripts/
    │   ├── calc_game_math.py       # Jump, fixed timestep, spring, and 3D FOV calculator
    │   ├── scaffold_game.py        # Project scaffolder for 2D/3D zero-build & Vite+TS
    │   └── audit_game.py           # Static preflight linter (9 runtime/QA checks)
    ├── references/
    │   ├── 2d-systems.md
    │   ├── 3d-systems.md
    │   ├── architecture-and-loop.md
    │   ├── engine-selection.md
    │   ├── juice-audio-and-procedural.md
    │   └── ui-input-and-playtest.md
    └── assets/
        ├── checklists/
        │   └── playtest-rubric.json
        └── templates/
            ├── 2d-canvas-zero-build/
            ├── 3d-threejs-zero-build/
            └── vite-ts-modular/
```

## Installation

From inside the cloned repository root, copy (or symlink) the inner `./browser-game-creator` skill directory (the folder containing `SKILL.md`) into your agent's skills directory:

- **Antigravity:**
  ```bash
  mkdir -p ~/.gemini/config/skills
  cp -r ./browser-game-creator ~/.gemini/config/skills/browser-game-creator
  ```
- **Codex / Cursor / Project-local `.agents/skills/`:**
  ```bash
  mkdir -p .agents/skills
  cp -r ./browser-game-creator .agents/skills/browser-game-creator
  ```
- **Claude Code:**
  ```bash
  mkdir -p ~/.claude/skills
  cp -r ./browser-game-creator ~/.claude/skills/browser-game-creator
  ```

## Bundled Scripts (Python 3.10+ stdlib only)

### 1. Game Math Calculator (`calc_game_math.py`)

```bash
python3 browser-game-creator/scripts/calc_game_math.py jump --apex 120 --time-to-apex 0.36 --fall-multiplier 1.5
python3 browser-game-creator/scripts/calc_game_math.py timestep --hz 60 --max-frame-ms 50 --max-substeps 5 --json
python3 browser-game-creator/scripts/calc_game_math.py spring --freq 6 --damping-ratio 0.85
python3 browser-game-creator/scripts/calc_game_math.py fov --target-width 28 --target-height 18 --fov-deg 52 --aspect 1.7778
```

### 2. Project Scaffolder (`scaffold_game.py`)

```bash
# 2D zero-build Canvas starter
python3 browser-game-creator/scripts/scaffold_game.py \
  --dim 2d --engine canvas2d --mode zero-build \
  --name neon-drift --title "Neon Drift" --out ./neon-drift

# 3D zero-build Three.js starter
python3 browser-game-creator/scripts/scaffold_game.py \
  --dim 3d --engine threejs --mode zero-build \
  --name orbital-run --title "Orbital Run" --out ./orbital-run

# Modular Vite + TypeScript starter (pure sim/ separated from render/)
python3 browser-game-creator/scripts/scaffold_game.py \
  --dim 2d --engine canvas2d --mode vite-ts \
  --name pulse-arena --title "Pulse Arena" --out ./pulse-arena
```

### 3. Static Preflight Auditor (`audit_game.py`)

Checks `.html`, `.js`, `.ts`, and `.tsx` files for unclamped `dt`, `setInterval` loops, missing `devicePixelRatio` scaling, unlocked `AudioContext`, missing `preventDefault` on Arrow/Space keys, unguarded `localStorage`, missing Three.js `.dispose()`, missing `render_game_to_text`/`advanceTime` hooks, and unpinned `@latest` CDN URLs:

```bash
python3 browser-game-creator/scripts/audit_game.py ./neon-drift --strict
```
