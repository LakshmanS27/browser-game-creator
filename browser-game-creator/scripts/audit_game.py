#!/usr/bin/env python3
"""Static preflight linter for browser games.

Zero external dependencies (Python 3.10+ stdlib only).
Scans .html, .js, .ts, .tsx files for common runtime, input, memory, and QA pitfalls.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Iterable

SCAN_EXTENSIONS = {".html", ".js", ".mjs", ".jsx", ".ts", ".tsx"}
SKIP_DIRS = {"node_modules", "dist", ".git", "__pycache__", ".vite"}

RE_SETINTERVAL = re.compile(r"\bsetInterval\s*\(")
RE_RAF = re.compile(r"\brequestAnimationFrame\s*\(")
RE_DT_CALC = re.compile(r"\b(?:dt|delta|deltaTime)\s*=\s*\([^;\n]*-[^;\n]*\)\s*/\s*1000")
# A clamp counts only when it is applied to a frame delta, not any Math.min().
_DELTA = r"(?:\w*[dD]t|\w*[dD]elta\w*|elapsed\w*|MAX_FRAME\w*|MAX_DT|maxFrame\w*)"
RE_DT_CLAMP = re.compile(
    rf"(?:(?:Math\.min|\bclamp)\s*\((?:[^()\n]|\([^()\n]*\))*?\b{_DELTA}\b"
    rf"|\bif\s*\(\s*{_DELTA}\s*>)"
)
RE_RAMP_TO_ZERO = re.compile(r"exponentialRampToValueAtTime\s*\(\s*0(?:\.0*)?\s*,")
RE_MATH_RANDOM = re.compile(r"\bMath\.random\s*\(")
RE_SIM_PLATFORM = re.compile(r"\b(?:window\.|document\.|AudioContext\b|Date\.now\s*\(|performance\.now\s*\()")
RE_PLACEHOLDER = re.compile(r"\{\{GAME_(?:TITLE|SLUG)\}\}")
RE_CANVAS_OR_WEBGL = re.compile(r"(?:<canvas\b|\.getContext\s*\(|new\s+(?:THREE\.)?WebGLRenderer\b)")
RE_DPR = re.compile(r"(?:devicePixelRatio|setPixelRatio)")
RE_AUDIO_CTX = re.compile(r"\b(?:webkit)?AudioContext\b")
RE_AUDIO_RESUME = re.compile(r"\.resume\s*\(")
RE_ARROW_SPACE_KEY = re.compile(
    r"(?:ArrowUp|ArrowDown|ArrowLeft|ArrowRight|['\"]Space['\"]|['\"]\s['\"])"
)
RE_PREVENT_DEFAULT = re.compile(r"\.preventDefault\s*\(")
RE_LOCALSTORAGE = re.compile(r"\blocalStorage\b")
RE_THREE = re.compile(r"(?:from\s+['\"]three['\"]|\bTHREE\.|three(?:\.module)?\.js)")
RE_DISPOSE = re.compile(r"\.dispose\s*\(")
RE_RENDER_HOOK = re.compile(r"\brender_game_to_text\b")
RE_ADVANCE_HOOK = re.compile(r"\badvanceTime\b")
RE_URL = re.compile(r"https?://[^\s'\"`<>]+")
RE_UNPINNED_LATEST = re.compile(r"(?:@latest|/latest(?:/|$|[?#]))")
RE_NPM_CDN = re.compile(r"^https?://(?:cdn\.jsdelivr\.net/npm|unpkg\.com|esm\.sh)/([^?#]+)")
RE_SCRIPT_BLOCK = re.compile(r"(<script\b[^>]*>)([\s\S]*?)(</script>)", re.IGNORECASE)


@dataclass
class Finding:
    severity: str  # "error" | "warning"
    rule: str
    file: str
    line: int | None
    message: str
    hint: str


def _collect_files(target: Path) -> list[Path]:
    if not target.exists():
        raise FileNotFoundError(f"Path does not exist: {target}")
    if target.is_file():
        if target.suffix.lower() not in SCAN_EXTENSIONS:
            raise ValueError(f"Unsupported file extension {target.suffix!r}; expected {', '.join(sorted(SCAN_EXTENSIONS))}")
        return [target]

    files: list[Path] = []
    for path in sorted(target.rglob("*")):
        if any(part in SKIP_DIRS for part in path.relative_to(target).parts):
            continue
        if path.is_file() and path.suffix.lower() in SCAN_EXTENSIONS:
            files.append(path)
    return files


def _strip_html_comments_preserve_lines(source: str) -> str:
    """Replace <!-- ... --> HTML comments with spaces while preserving line numbers."""
    def _blank(match: re.Match[str]) -> str:
        return "".join("\n" if ch == "\n" else " " for ch in match.group(0))

    return re.sub(r"<!--[\s\S]*?-->", _blank, source)


def _extract_html_scripts_preserve_lines(html_no_comments: str) -> str:
    """Keep only inline JS/TS inside <script> blocks (excluding importmap/json), preserving line numbers."""
    chars = ["\n" if ch == "\n" else " " for ch in html_no_comments]
    for match in RE_SCRIPT_BLOCK.finditer(html_no_comments):
        open_tag = match.group(1)
        if re.search(r'\btype\s*=\s*["\'](?:importmap|application/json|application/ld\+json)["\']', open_tag, re.IGNORECASE):
            continue
        start, end = match.span(2)
        for idx in range(start, end):
            chars[idx] = html_no_comments[idx]
    return "".join(chars)


def _is_unpinned_cdn_url(url: str) -> bool:
    if RE_UNPINNED_LATEST.search(url):
        return True
    m = RE_NPM_CDN.match(url)
    if not m:
        return False
    path_part = m.group(1).strip("/")
    if not path_part:
        return False
    segments = path_part.split("/")
    if segments[0].startswith("@"):
        if len(segments) < 2:
            return True
        pkg_spec = segments[1]
    else:
        pkg_spec = segments[0]
    # Require explicit @<version> (at least a digit after '@') on the package segment
    return not bool(re.search(r"@\d", pkg_spec))


def _find_unpinned_cdn_lines(source: str) -> Iterable[tuple[int, str]]:
    for m in RE_URL.finditer(source):
        url = m.group(0).rstrip(".,;)")
        if _is_unpinned_cdn_url(url):
            yield source.count("\n", 0, m.start()) + 1, url


def _strip_comments_preserve_lines(source: str) -> str:
    """Replace JS/TS comments with spaces while preserving newlines and string literals."""
    out: list[str] = []
    i = 0
    n = len(source)
    in_str: str | None = None
    in_line_comment = False
    in_block_comment = False

    while i < n:
        ch = source[i]
        nxt = source[i + 1] if i + 1 < n else ""

        if in_line_comment:
            if ch == "\n":
                in_line_comment = False
                out.append("\n")
            else:
                out.append(" ")
            i += 1
            continue

        if in_block_comment:
            if ch == "*" and nxt == "/":
                out.append("  ")
                i += 2
                in_block_comment = False
            else:
                out.append("\n" if ch == "\n" else " ")
                i += 1
            continue

        if in_str is not None:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(nxt)
                i += 2
                continue
            if ch == in_str:
                in_str = None
            i += 1
            continue

        if ch == "/" and nxt == "/":
            out.append("  ")
            i += 2
            in_line_comment = True
            continue

        if ch == "/" and nxt == "*":
            out.append("  ")
            i += 2
            in_block_comment = True
            continue

        if ch in ('"', "'", "`"):
            in_str = ch
            out.append(ch)
            i += 1
            continue

        out.append(ch)
        i += 1

    return "".join(out)


def _find_unguarded_localstorage(code: str) -> list[int]:
    """Return 1-based line numbers where localStorage is accessed outside a try { ... } block."""
    unguarded_lines: list[int] = []
    # Tokenize braces, try keywords, strings, and localStorage occurrences.
    token_re = re.compile(
        r"""
        (?P<str>"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)
        |(?P<try>\btry\s*\{)
        |(?P<ls>\blocalStorage\b)
        |(?P<open>\{)
        |(?P<close>\})
        """,
        re.VERBOSE | re.DOTALL,
    )
    brace_depth = 0
    try_depths: list[int] = []

    for m in token_re.finditer(code):
        kind = m.lastgroup
        if kind == "str":
            continue
        if kind == "try":
            brace_depth += 1
            try_depths.append(brace_depth)
        elif kind == "open":
            brace_depth += 1
        elif kind == "close":
            if try_depths and try_depths[-1] == brace_depth:
                try_depths.pop()
            brace_depth = max(0, brace_depth - 1)
        elif kind == "ls":
            if not try_depths:
                line_no = code.count("\n", 0, m.start()) + 1
                unguarded_lines.append(line_no)

    return unguarded_lines


def _first_match_line(code: str, pattern: re.Pattern[str]) -> int | None:
    m = pattern.search(code)
    if not m:
        return None
    return code.count("\n", 0, m.start()) + 1


def _all_match_lines(code: str, pattern: re.Pattern[str]) -> Iterable[int]:
    for m in pattern.finditer(code):
        yield code.count("\n", 0, m.start()) + 1


def audit_path(target: Path) -> dict[str, object]:
    files = _collect_files(target)
    if not files:
        raise FileNotFoundError(f"No {'/'.join(sorted(SCAN_EXTENSIONS))} files found under: {target}")

    base_dir = target if target.is_dir() else target.parent
    stripped_by_file: dict[str, str] = {}
    url_scan_by_file: dict[str, str] = {}
    has_html_canvas = False

    for path in files:
        raw = path.read_text(encoding="utf-8", errors="replace")
        rel = path.relative_to(base_dir).as_posix() if path != target else path.name
        if path.suffix.lower() == ".html":
            html_no_comments = _strip_html_comments_preserve_lines(raw)
            if re.search(r"<canvas\b", html_no_comments, re.IGNORECASE):
                has_html_canvas = True
            script_only = _extract_html_scripts_preserve_lines(html_no_comments)
            stripped_by_file[rel] = _strip_comments_preserve_lines(script_only)
            url_scan_by_file[rel] = html_no_comments
        else:
            stripped_by_file[rel] = _strip_comments_preserve_lines(raw)
            url_scan_by_file[rel] = stripped_by_file[rel]

    combined = "\n".join(stripped_by_file.values())
    findings: list[Finding] = []

    # 1. Unclamped dt / missing delta clamp
    has_clamp = bool(RE_DT_CLAMP.search(combined))
    if (RE_RAF.search(combined) or RE_DT_CALC.search(combined)) and not has_clamp:
        dt_file, dt_line = None, None
        for rel, code in stripped_by_file.items():
            line = _first_match_line(code, RE_DT_CALC) or _first_match_line(code, RE_RAF)
            if line is not None:
                dt_file, dt_line = rel, line
                break
        findings.append(
            Finding(
                severity="warning",
                rule="unclamped-dt",
                file=dt_file or "<project>",
                line=dt_line,
                message="Frame delta / requestAnimationFrame loop appears to lack dt clamping (e.g., Math.min(rawDt, 0.05)).",
                hint="Clamp frame delta (<= 0.05s) before accumulating fixed timesteps to avoid spiral-of-death after tab switches.",
            )
        )

    # 2. setInterval( used for game loop
    for rel, code in stripped_by_file.items():
        for line_no in _all_match_lines(code, RE_SETINTERVAL):
            findings.append(
                Finding(
                    severity="warning",
                    rule="no-setinterval-loop",
                    file=rel,
                    line=line_no,
                    message="setInterval() detected; avoid using setInterval for game simulation or render loops.",
                    hint="Use requestAnimationFrame with a fixed-timestep accumulator instead of setInterval().",
                )
            )

    # 3. Missing devicePixelRatio scaling
    if (has_html_canvas or RE_CANVAS_OR_WEBGL.search(combined)) and not RE_DPR.search(combined):
        canvas_file, canvas_line = None, None
        for rel, code in stripped_by_file.items():
            line = _first_match_line(code, RE_CANVAS_OR_WEBGL)
            if line is not None:
                canvas_file, canvas_line = rel, line
                break
        if canvas_file is None:
            for rel, raw_html in url_scan_by_file.items():
                line = _first_match_line(raw_html, RE_CANVAS_OR_WEBGL)
                if line is not None:
                    canvas_file, canvas_line = rel, line
                    break
        findings.append(
            Finding(
                severity="warning",
                rule="missing-dpr-scaling",
                file=canvas_file or "<project>",
                line=canvas_line,
                message="Canvas/WebGL rendering detected without devicePixelRatio or setPixelRatio scaling.",
                hint="Scale canvas backing store by Math.min(window.devicePixelRatio || 1, 2) or call renderer.setPixelRatio(...).",
            )
        )

    # 4. AudioContext without .resume() unlock
    if RE_AUDIO_CTX.search(combined) and not RE_AUDIO_RESUME.search(combined):
        audio_file, audio_line = None, None
        for rel, code in stripped_by_file.items():
            line = _first_match_line(code, RE_AUDIO_CTX)
            if line is not None:
                audio_file, audio_line = rel, line
                break
        findings.append(
            Finding(
                severity="error",
                rule="audiocontext-no-resume",
                file=audio_file or "<project>",
                line=audio_line,
                message="AudioContext created without a .resume() unlock call.",
                hint="Call ctx.resume() inside a user gesture handler (pointerdown / keydown) so Web Audio plays on iOS/Chrome.",
            )
        )

    # 5. Missing preventDefault for Arrow/Space keys
    if RE_ARROW_SPACE_KEY.search(combined) and not RE_PREVENT_DEFAULT.search(combined):
        key_file, key_line = None, None
        for rel, code in stripped_by_file.items():
            line = _first_match_line(code, RE_ARROW_SPACE_KEY)
            if line is not None:
                key_file, key_line = rel, line
                break
        findings.append(
            Finding(
                severity="warning",
                rule="missing-key-preventdefault",
                file=key_file or "<project>",
                line=key_line,
                message="Arrow/Space key handling detected without e.preventDefault().",
                hint="Call e.preventDefault() on ArrowUp/ArrowDown/ArrowLeft/ArrowRight/Space to prevent page scrolling.",
            )
        )

    # 6. Unguarded localStorage access
    for rel, code in stripped_by_file.items():
        for line_no in _find_unguarded_localstorage(code):
            findings.append(
                Finding(
                    severity="error",
                    rule="unguarded-localstorage",
                    file=rel,
                    line=line_no,
                    message="localStorage accessed outside a try { ... } catch block.",
                    hint="Wrap localStorage reads/writes in try { ... } catch with an in-memory fallback for sandboxed/private browsing.",
                )
            )

    # 7. Three.js import/usage without .dispose() cleanup
    if RE_THREE.search(combined) and not RE_DISPOSE.search(combined):
        three_file, three_line = None, None
        for rel, code in stripped_by_file.items():
            line = _first_match_line(code, RE_THREE)
            if line is not None:
                three_file, three_line = rel, line
                break
        findings.append(
            Finding(
                severity="warning",
                rule="three-missing-dispose",
                file=three_file or "<project>",
                line=three_line,
                message="Three.js usage detected without any .dispose() resource cleanup.",
                hint="Dispose geometries, materials, textures, and renderer on restart/unmount to avoid WebGL memory leaks.",
            )
        )

    # 8. Missing render_game_to_text or advanceTime observability hooks
    missing_hooks: list[str] = []
    if not RE_RENDER_HOOK.search(combined):
        missing_hooks.append("window.render_game_to_text()")
    if not RE_ADVANCE_HOOK.search(combined):
        missing_hooks.append("window.advanceTime(ms)")
    if missing_hooks:
        findings.append(
            Finding(
                severity="warning",
                rule="missing-observability-hooks",
                file="<project>",
                line=None,
                message=f"Missing QA observability hook(s): {', '.join(missing_hooks)}.",
                hint="Expose window.render_game_to_text() and window.advanceTime(ms) for deterministic playtest verification.",
            )
        )

    # 9. Unpinned @latest or unversioned npm CDN URLs
    for rel, source_text in url_scan_by_file.items():
        for line_no, bad_url in _find_unpinned_cdn_lines(source_text):
            findings.append(
                Finding(
                    severity="error",
                    rule="unpinned-cdn-latest",
                    file=rel,
                    line=line_no,
                    message=f"Unpinned CDN URL detected: {bad_url}",
                    hint="Pin an explicit major.minor.patch version (e.g. three@0.170.0) so builds never break unexpectedly.",
                )
            )

    # 10-13. Per-line rules. sim/ rules protect deterministic replays.
    def flag(severity: str, rule: str, pattern: re.Pattern[str], sources: dict[str, str],
             message: str, hint: str, only_sim: bool = False) -> None:
        for rel, code in sources.items():
            if only_sim and "sim" not in Path(rel).parts[:-1] and not (target.is_dir() and target.name == "sim"):
                continue
            for line_no in _all_match_lines(code, pattern):
                findings.append(Finding(severity, rule, rel, line_no, message, hint))

    flag("error", "audio-ramp-to-zero", RE_RAMP_TO_ZERO, stripped_by_file,
         "exponentialRampToValueAtTime(0, ...) throws RangeError.", "Ramp to 0.001 instead of 0.")
    flag("error", "unresolved-placeholder", RE_PLACEHOLDER, url_scan_by_file,
         "Template placeholder was never substituted.", "Scaffold with scaffold_game.py or replace it by hand.")
    flag("error", "sim-math-random", RE_MATH_RANDOM, stripped_by_file,
         "Math.random() inside sim/ breaks seeded replays.", "Use the seeded PRNG held in sim state.", only_sim=True)
    flag("warning", "sim-platform-access", RE_SIM_PLATFORM, stripped_by_file,
         "sim/ reads the DOM, audio, or wall clock.", "Pass input and dt in; emit events out.", only_sim=True)

    errors = sum(1 for f in findings if f.severity == "error")
    warnings = sum(1 for f in findings if f.severity == "warning")

    return {
        "target": str(target),
        "files_scanned": list(stripped_by_file.keys()),
        "summary": {
            "files": len(stripped_by_file),
            "errors": errors,
            "warnings": warnings,
            "passed": errors == 0,
        },
        "findings": [asdict(f) for f in findings],
    }


def _print_human(report: dict[str, object], strict: bool) -> None:
    summary = report["summary"]
    assert isinstance(summary, dict)
    print(f"Audit target : {report['target']}")
    print(f"Files scanned: {summary['files']} ({', '.join(report['files_scanned'])})")
    print(f"Results      : {summary['errors']} error(s), {summary['warnings']} warning(s)")

    findings = report["findings"]
    assert isinstance(findings, list)
    if findings:
        print("\nFindings:")
        for item in findings:
            loc = f"{item['file']}:{item['line']}" if item["line"] is not None else item["file"]
            tag = "ERROR" if item["severity"] == "error" else "WARN "
            print(f"  [{tag}] {item['rule']} ({loc})")
            print(f"          {item['message']}")
            print(f"          Hint: {item['hint']}")
    else:
        print("\nAll preflight checks passed cleanly.")

    if strict and (summary["errors"] > 0 or summary["warnings"] > 0):
        print("\nStrict mode failed (warnings or errors present).")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="audit_game.py",
        description="Static preflight linter for browser game HTML/JS/TS files.",
    )
    parser.add_argument("path", help="File or directory containing .html/.js/.ts/.tsx files.")
    parser.add_argument("--strict", action="store_true", help="Exit 1 on any warning or error.")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report.")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        report = audit_path(Path(args.path))
    except (FileNotFoundError, ValueError, OSError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    summary = report["summary"]
    assert isinstance(summary, dict)
    failed = summary["errors"] > 0 or (args.strict and summary["warnings"] > 0)

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        _print_human(report, strict=args.strict)

    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
