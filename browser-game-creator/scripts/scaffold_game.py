#!/usr/bin/env python3
"""Scaffold a runnable browser game starter from bundled templates.

Zero external dependencies (Python 3.10+ stdlib only).
"""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import sys
from pathlib import Path

VALID_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")

DIM_ENGINES: dict[str, tuple[str, ...]] = {
    "2d": ("canvas2d", "phaser", "pixijs"),
    "3d": ("threejs", "babylonjs"),
}

ENGINE_NOTES: dict[str, dict[str, str]] = {
    "phaser": {
        "pkg": "phaser@3.87.0",
        "cdn": "https://cdn.jsdelivr.net/npm/phaser@3.87.0/dist/phaser.esm.js",
        "note": (
            "Scaffolded for Phaser 3 (2D). The runnable Canvas2D loop, fixed timestep, "
            "Web Audio unlock, input mapper, and render_game_to_text/advanceTime hooks are pre-wired. "
            "To swap rendering to Phaser, import the pinned phaser@3.87.0 ESM module and drive Phaser.Game "
            "from the same fixed-step state snapshot."
        ),
    },
    "pixijs": {
        "pkg": "pixi.js@8.6.6",
        "cdn": "https://cdn.jsdelivr.net/npm/pixi.js@8.6.6/+esm",
        "note": (
            "Scaffolded for PixiJS v8 (2D). The runnable Canvas2D loop, fixed timestep, "
            "Web Audio unlock, input mapper, and render_game_to_text/advanceTime hooks are pre-wired. "
            "To swap rendering to PixiJS, import the pinned pixi.js@8.6.6 ESM module and mirror entity "
            "positions onto PIXI.Graphics / Sprite display objects."
        ),
    },
    "babylonjs": {
        "pkg": "@babylonjs/core@7.42.0",
        "cdn": "https://cdn.jsdelivr.net/npm/@babylonjs/core@7.42.0/+esm",
        "note": (
            "Scaffolded for Babylon.js (3D). The runnable Three.js 3D arena, fixed timestep, "
            ".dispose() cleanup, Web Audio unlock, and debug hooks are pre-wired. "
            "To migrate the view layer to Babylon.js, import pinned @babylonjs/core@7.42.0 "
            "and preserve mesh/material disposal on reset."
        ),
    },
    "threejs": {
        "pkg": "three@0.170.0",
        "cdn": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
        "note": (
            "Scaffolded for Three.js r170 (3D). Keep pure simulation state decoupled from "
            "THREE.Mesh instances and call .dispose() on geometries/materials/textures on reset."
        ),
    },
    "canvas2d": {
        "pkg": "native-canvas2d",
        "cdn": "",
        "note": "Zero-dependency HTML5 Canvas 2D renderer with HiDPI DPR scaling.",
    },
}

TEXT_EXTENSIONS = {".html", ".ts", ".tsx", ".js", ".jsx", ".json", ".css", ".md"}


def _templates_root() -> Path:
    return Path(__file__).resolve().parent.parent / "assets" / "templates"


def _validate_args(dim: str, engine: str, name: str, title: str) -> None:
    if not VALID_SLUG_RE.match(name):
        raise ValueError(
            f"--name must be a lowercase kebab-case slug matching ^[a-z0-9][a-z0-9-]*$ (got {name!r})"
        )
    if not title.strip():
        raise ValueError("--title cannot be empty")
    allowed = DIM_ENGINES[dim]
    if engine not in allowed:
        raise ValueError(
            f"Engine {engine!r} is incompatible with --dim {dim}. "
            f"Supported engines for {dim}: {', '.join(allowed)}"
        )


def _select_template(dim: str, mode: str) -> str:
    if mode == "vite-ts":
        return "vite-ts-modular"
    return "2d-canvas-zero-build" if dim == "2d" else "3d-threejs-zero-build"


def _substitute_placeholders(content: str, suffix: str, title: str, slug: str) -> str:
    if suffix == ".html":
        safe_title = html.escape(title, quote=True)
        return content.replace("{{GAME_TITLE}}", safe_title).replace("{{GAME_SLUG}}", slug)
    if suffix in (".json", ".ts", ".tsx", ".js", ".jsx"):
        escaped_title = json.dumps(title)[1:-1]
        escaped_slug = json.dumps(slug)[1:-1]
        return content.replace("{{GAME_TITLE}}", escaped_title).replace("{{GAME_SLUG}}", escaped_slug)
    return content.replace("{{GAME_TITLE}}", title).replace("{{GAME_SLUG}}", slug)


def _inject_engine_note_html(content: str, engine: str, mode: str) -> str:
    if mode != "zero-build" or engine in ("canvas2d", "threejs"):
        return content
    info = ENGINE_NOTES[engine]
    block = (
        f'  <meta name="scaffold-engine" content="{html.escape(engine, quote=True)}" />\n'
        f"  <!--\n"
        f"    SCAFFOLD NOTE ({info['pkg']}):\n"
        f"    {info['note']}\n"
        f"    Pinned CDN: {info['cdn']}\n"
        f"  -->\n"
    )
    marker = '<meta name="viewport"'
    if marker in content:
        return content.replace(marker, block + "  " + marker, 1)
    if "</head>" in content:
        return content.replace("</head>", block + "</head>", 1)
    return block + content


def _inject_engine_note_ts(content: str, dim: str, engine: str, mode: str) -> str:
    if mode != "vite-ts" or engine == "canvas2d":
        return content
    info = ENGINE_NOTES[engine]
    header = (
        f"/**\n"
        f" * SCAFFOLD NOTE: dim={dim}, target_engine={engine} ({info['pkg']})\n"
        f" * {info['note']}\n"
        f" */\n\n"
    )
    return header + content


def scaffold(
    dim: str,
    engine: str,
    mode: str,
    name: str,
    title: str,
    out_dir: Path,
    force: bool = False,
) -> dict[str, object]:
    _validate_args(dim, engine, name, title)

    template_name = _select_template(dim, mode)
    src_dir = _templates_root() / template_name
    if not src_dir.is_dir():
        raise FileNotFoundError(f"Template directory not found: {src_dir}")

    if out_dir.exists():
        if out_dir.is_file():
            raise FileExistsError(f"Target path exists and is a file: {out_dir}")
        has_entries = any(out_dir.iterdir())
        if has_entries and not force:
            raise FileExistsError(
                f"Target directory is not empty: {out_dir}. Pass --force to overwrite."
            )
    out_dir.mkdir(parents=True, exist_ok=True)

    copied_files: list[str] = []
    for src_file in sorted(src_dir.rglob("*")):
        if src_file.is_dir():
            continue
        rel = src_file.relative_to(src_dir)
        dst_file = out_dir / rel
        dst_file.parent.mkdir(parents=True, exist_ok=True)

        if src_file.suffix.lower() in TEXT_EXTENSIONS:
            text = src_file.read_text(encoding="utf-8")
            text = _substitute_placeholders(text, src_file.suffix.lower(), title, name)
            if rel.as_posix() == "index.html":
                text = _inject_engine_note_html(text, engine, mode)
            if rel.as_posix() == "src/render/view.ts":
                text = _inject_engine_note_ts(text, dim, engine, mode)
            dst_file.write_text(text, encoding="utf-8")
        else:
            shutil.copy2(src_file, dst_file)
        copied_files.append(rel.as_posix())

    return {
        "template": template_name,
        "dim": dim,
        "engine": engine,
        "mode": mode,
        "name": name,
        "title": title,
        "out": str(out_dir),
        "files": copied_files,
        "engine_note": ENGINE_NOTES[engine]["note"],
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="scaffold_game.py",
        description="Scaffold a browser game project from verified 2D/3D zero-build or Vite+TS templates.",
    )
    parser.add_argument("--dim", required=True, choices=("2d", "3d"), help="Game dimension (2d or 3d).")
    parser.add_argument(
        "--engine",
        required=True,
        choices=("canvas2d", "threejs", "phaser", "pixijs", "babylonjs"),
        help="Target rendering engine.",
    )
    parser.add_argument(
        "--mode",
        required=True,
        choices=("zero-build", "vite-ts"),
        help="Project build mode (zero-build single HTML or vite-ts modular TypeScript).",
    )
    parser.add_argument("--name", required=True, help="Kebab-case game slug (e.g. neon-drift).")
    parser.add_argument("--title", required=True, help="Human-readable game title (e.g. 'Neon Drift').")
    parser.add_argument("--out", required=True, help="Target output directory.")
    parser.add_argument("--force", action="store_true", help="Overwrite files in a non-empty target directory.")
    parser.add_argument("--json", action="store_true", help="Output JSON summary.")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        result = scaffold(
            dim=args.dim,
            engine=args.engine,
            mode=args.mode,
            name=args.name,
            title=args.title,
            out_dir=Path(args.out),
            force=args.force,
        )
    except (ValueError, FileExistsError, FileNotFoundError, OSError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(f"Scaffolded '{result['title']}' ({result['name']}) -> {result['out']}")
        print(f"Template : {result['template']} (dim={result['dim']}, engine={result['engine']}, mode={result['mode']})")
        print(f"Files    : {', '.join(result['files'])}")
        print(f"Note     : {result['engine_note']}")
        print("Next steps:")
        if result["mode"] == "zero-build":
            print(f"  cd {result['out']} && python3 -m http.server 8080")
        else:
            print(f"  cd {result['out']} && npm install && npm run dev")
    return 0


if __name__ == "__main__":
    sys.exit(main())
