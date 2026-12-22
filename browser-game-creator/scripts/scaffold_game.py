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
# Captures script bodies, so split() yields them at the odd indices.
SCRIPT_BLOCK_RE = re.compile(r"(?:(?<=<script>)|(?<=<script type=\"module\">))([\s\S]*?)(?=</script>)")

DIM_ENGINES: dict[str, tuple[str, ...]] = {
    "2d": ("canvas2d", "phaser", "pixijs"),
    "3d": ("threejs", "babylonjs"),
}

def _starter_note(engine: str, pkg: str, renderer: str, hint: str) -> str:
    return (
        f"NO {engine} CODE IS GENERATED. The starter renders with {renderer}; its fixed timestep, "
        f"input, audio, and QA hooks carry over. Replace the view layer with {pkg}: {hint}"
    )


ENGINE_NOTES: dict[str, dict[str, str]] = {
    "phaser": {
        "pkg": "phaser@3.90.0",
        "cdn": "https://cdn.jsdelivr.net/npm/phaser@3.90.0/dist/phaser.esm.js",
        "note": _starter_note("Phaser", "phaser@3.90.0", "Canvas 2D", "drive Phaser.Game from the fixed-step state."),
    },
    "pixijs": {
        "pkg": "pixi.js@8.24.0",
        "cdn": "https://cdn.jsdelivr.net/npm/pixi.js@8.24.0/dist/pixi.min.mjs",
        "note": _starter_note("PixiJS", "pixi.js@8.24.0", "Canvas 2D", "mirror entities onto Sprite/Graphics objects."),
    },
    "babylonjs": {
        "pkg": "@babylonjs/core@9.40.0",
        "cdn": "",
        "note": _starter_note(
            "Babylon.js", "@babylonjs/core@9.40.0", "Three.js", "use --mode vite-ts so npm can bundle it."
        ),
    },
    "threejs": {
        "pkg": "three@0.188.0",
        "cdn": "https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.js",
        "note": "Three.js r188. Keep simulation state apart from meshes; dispose GPU resources you create.",
    },
    "canvas2d": {
        "pkg": "native-canvas2d",
        "cdn": "",
        "note": "Zero-dependency HTML5 Canvas 2D renderer with HiDPI scaling.",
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


def _js_escape(text: str) -> str:
    """Escape text for the inside of a double-quoted JS string literal."""
    return json.dumps(text)[1:-1].replace("<", "\\u003c").replace(">", "\\u003e")


def _substitute_placeholders(content: str, suffix: str, title: str, slug: str) -> str:
    if suffix == ".html":
        # Markup and <script> bodies need different escaping: entities are not
        # decoded inside scripts, and a raw "</script>" would end the block.
        parts = SCRIPT_BLOCK_RE.split(content)
        for i, part in enumerate(parts):
            safe_title = _js_escape(title) if i % 2 else html.escape(title, quote=True)
            parts[i] = part.replace("{{GAME_TITLE}}", safe_title).replace("{{GAME_SLUG}}", slug)
        return "".join(parts)
    if suffix in (".json", ".ts", ".tsx", ".js", ".jsx"):
        safe_title = _js_escape(title) if suffix != ".json" else json.dumps(title)[1:-1]
        return content.replace("{{GAME_TITLE}}", safe_title).replace("{{GAME_SLUG}}", slug)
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
        f"    Pinned CDN: {info['cdn'] or 'bundle from npm'}\n"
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

    sources = {f.relative_to(src_dir): f for f in src_dir.rglob("*") if f.is_file()}
    if mode == "vite-ts" and dim == "3d":
        overlay = _templates_root() / "vite-ts-3d-overlay"
        sources.update({f.relative_to(overlay): f for f in overlay.rglob("*") if f.is_file()})

    copied_files: list[str] = []
    for rel, src_file in sorted(sources.items()):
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
