"""Tests for the skill's Python scripts: python3 -m unittest discover -s tests"""

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "browser-game-creator" / "scripts"))

from audit_game import audit_path  # noqa: E402
from calc_game_math import calc_jump  # noqa: E402
from scaffold_game import scaffold  # noqa: E402

ENGINES = {"2d": "canvas2d", "3d": "threejs"}


def rules(files: dict[str, str]) -> set[str]:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp) / "dist" / "game"  # an ancestor named dist must not hide files
        for name, text in files.items():
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            (root / name).write_text(text, encoding="utf-8")
        return {f["rule"] for f in audit_path(root)["findings"]}


class ScaffoldTests(unittest.TestCase):
    def test_every_supported_starter_passes_its_own_audit(self):
        for dim, engine in ENGINES.items():
            for mode in ("zero-build", "vite-ts"):
                with self.subTest(dim=dim, mode=mode), tempfile.TemporaryDirectory() as tmp:
                    scaffold(dim, engine, mode, "demo", "Demo", Path(tmp))
                    report = audit_path(Path(tmp))
                    self.assertEqual(report["findings"], [])

    def test_3d_vite_renders_with_three(self):
        with tempfile.TemporaryDirectory() as tmp:
            scaffold("3d", "threejs", "vite-ts", "demo", "Demo", Path(tmp))
            self.assertIn("WebGLRenderer", (Path(tmp) / "src/render/view.ts").read_text())
            self.assertIn('"three"', (Path(tmp) / "package.json").read_text())

    def test_title_is_escaped_for_its_context(self):
        with tempfile.TemporaryDirectory() as tmp:
            scaffold("2d", "canvas2d", "zero-build", "demo", 'A "B" </script>', Path(tmp))
            page = (Path(tmp) / "index.html").read_text()
            self.assertIn("<title>A &quot;B&quot; &lt;/script&gt;</title>", page)
            self.assertIn('const GAME_TITLE = "A \\"B\\" \\u003c/script\\u003e";', page)


class AuditTests(unittest.TestCase):
    def test_unrelated_math_min_is_not_a_dt_clamp(self):
        code = "const x = Math.min(1, 2); function f(t) { requestAnimationFrame(f); }"
        self.assertIn("unclamped-dt", rules({"a.js": code}))
        self.assertNotIn("unclamped-dt", rules({"a.js": code + " Math.min((t - p) / 1000, MAX_FRAME_DT);"}))

    def test_sim_and_audio_rules(self):
        found = rules({
            "src/sim/step.ts": "const r = Math.random(); const w = window.innerWidth;",
            "src/render/fx.ts": "g.gain.exponentialRampToValueAtTime(0, t); Math.random();",
        })
        self.assertLessEqual({"sim-math-random", "sim-platform-access", "audio-ramp-to-zero"}, found)


class MathTests(unittest.TestCase):
    def test_jump(self):
        results = calc_jump(128, 0.32, 1.7)["results"]
        self.assertEqual((results["jump_velocity"], results["gravity_up"]), (800.0, 2500.0))


if __name__ == "__main__":
    unittest.main()
