#!/usr/bin/env python3
"""Deterministic game-feel math calculator for browser games.

Zero external dependencies (Python 3.10+ stdlib only).
Subcommands: jump, timestep, spring, fov.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from typing import Any


def _positive(value: float, name: str) -> float:
    if not math.isfinite(value) or value <= 0:
        raise ValueError(f"{name} must be a finite number > 0 (got {value})")
    return value


def _non_negative(value: float, name: str) -> float:
    if not math.isfinite(value) or value < 0:
        raise ValueError(f"{name} must be a finite number >= 0 (got {value})")
    return value


def calc_jump(apex: float, time_to_apex: float, fall_multiplier: float) -> dict[str, Any]:
    """Compute jump velocity, upward/downward gravity, and total air time."""
    apex = _positive(apex, "--apex")
    time_to_apex = _positive(time_to_apex, "--time-to-apex")
    fall_multiplier = _positive(fall_multiplier, "--fall-multiplier")

    gravity_up = (2.0 * apex) / (time_to_apex ** 2)
    jump_velocity = (2.0 * apex) / time_to_apex
    gravity_down = gravity_up * fall_multiplier
    fall_time = time_to_apex / math.sqrt(fall_multiplier)
    total_air_time = time_to_apex + fall_time
    variable_jump_cut_velocity = jump_velocity * 0.45
    max_fall_speed = gravity_down * fall_time * 1.5

    return {
        "command": "jump",
        "inputs": {
            "apex": apex,
            "time_to_apex_sec": time_to_apex,
            "fall_multiplier": fall_multiplier,
        },
        "results": {
            "jump_velocity": round(jump_velocity, 4),
            "gravity_up": round(gravity_up, 4),
            "gravity_down": round(gravity_down, 4),
            "fall_time_sec": round(fall_time, 4),
            "total_air_time_sec": round(total_air_time, 4),
            "suggested_cut_velocity": round(variable_jump_cut_velocity, 4),
            "suggested_max_fall_speed": round(max_fall_speed, 4),
        },
        "notes": [
            "Apply negative velocity (-jump_velocity) when Y points downward (Canvas 2D).",
            "Apply positive velocity (+jump_velocity) when Y points upward (Three.js).",
            "On jump key release while ascending, clamp vertical speed toward suggested_cut_velocity.",
        ],
    }


def calc_timestep(hz: float, max_frame_ms: float, max_substeps: int) -> dict[str, Any]:
    """Compute fixed-timestep accumulator constants and slow-motion threshold."""
    hz = _positive(hz, "--hz")
    max_frame_ms = _positive(max_frame_ms, "--max-frame-ms")
    if max_substeps < 1:
        raise ValueError(f"--max-substeps must be >= 1 (got {max_substeps})")

    fixed_dt_sec = 1.0 / hz
    fixed_dt_ms = 1000.0 / hz
    max_frame_sec = max_frame_ms / 1000.0
    max_sim_ms_per_frame = min(max_frame_ms, fixed_dt_ms * max_substeps)
    min_realtime_fps = 1000.0 / max_sim_ms_per_frame

    return {
        "command": "timestep",
        "inputs": {
            "hz": hz,
            "max_frame_ms": max_frame_ms,
            "max_substeps": max_substeps,
        },
        "results": {
            "fixed_dt_sec": round(fixed_dt_sec, 8),
            "fixed_dt_ms": round(fixed_dt_ms, 4),
            "max_frame_dt_sec": round(max_frame_sec, 6),
            "max_sim_ms_per_frame": round(max_sim_ms_per_frame, 4),
            "slowmo_below_fps": round(min_realtime_fps, 2),
        },
        "constants": {
            "FIXED_DT": round(fixed_dt_sec, 8),
            "MAX_FRAME_DT": round(max_frame_sec, 6),
            "MAX_SUBSTEPS": max_substeps,
        },
    }


def calc_spring(freq: float, damping_ratio: float) -> dict[str, Any]:
    """Compute angular frequency, stiffness k, damping c, and settling metrics."""
    freq = _positive(freq, "--freq")
    damping_ratio = _non_negative(damping_ratio, "--damping-ratio")

    omega = 2.0 * math.pi * freq
    stiffness_k = omega ** 2
    damping_c = 2.0 * damping_ratio * omega

    if abs(damping_ratio - 1.0) < 1e-9:
        regime = "critically_damped"
        overshoot_pct = 0.0
        settling_time_2pct = 5.8335 / omega
    elif damping_ratio < 1.0:
        regime = "underdamped"
        if damping_ratio == 0.0:
            overshoot_pct = 100.0
            settling_time_2pct = None
        else:
            overshoot_pct = 100.0 * math.exp(
                (-math.pi * damping_ratio) / math.sqrt(1.0 - (damping_ratio ** 2))
            )
            settling_time_2pct = 4.0 / (damping_ratio * omega)
    else:
        regime = "overdamped"
        overshoot_pct = 0.0
        slow_root = omega * (damping_ratio - math.sqrt((damping_ratio ** 2) - 1.0))
        settling_time_2pct = 4.0 / slow_root

    max_stable_dt_sec = 1.0 / (2.0 * omega)

    return {
        "command": "spring",
        "inputs": {
            "frequency_hz": freq,
            "damping_ratio": damping_ratio,
        },
        "results": {
            "angular_freq_rad_s": round(omega, 4),
            "stiffness_k": round(stiffness_k, 4),
            "damping_c": round(damping_c, 4),
            "regime": regime,
            "overshoot_pct": round(overshoot_pct, 3),
            "settling_time_2pct_sec": round(settling_time_2pct, 4) if settling_time_2pct is not None else None,
            "recommended_max_dt_sec": round(max_stable_dt_sec, 6),
        },
        "equation": "a = -k * (x - target) - c * v",
    }


def calc_fov(
    target_width: float,
    target_height: float,
    fov_deg: float,
    aspect: float,
) -> dict[str, Any]:
    """Compute camera distance to frame a target box given vertical FOV and aspect ratio."""
    target_width = _positive(target_width, "--target-width")
    target_height = _positive(target_height, "--target-height")
    fov_deg = _positive(fov_deg, "--fov-deg")
    if fov_deg >= 180.0:
        raise ValueError(f"--fov-deg must be < 180 (got {fov_deg})")
    aspect = _positive(aspect, "--aspect")

    vfov_rad = math.radians(fov_deg)
    tan_half_v = math.tan(vfov_rad / 2.0)
    tan_half_h = tan_half_v * aspect
    hfov_deg = math.degrees(2.0 * math.atan(tan_half_h))

    dist_vertical = (target_height / 2.0) / tan_half_v
    dist_horizontal = (target_width / 2.0) / tan_half_h
    required_distance = max(dist_vertical, dist_horizontal)
    limiting_axis = "horizontal" if dist_horizontal > dist_vertical else "vertical"

    visible_height = 2.0 * required_distance * tan_half_v
    visible_width = 2.0 * required_distance * tan_half_h

    return {
        "command": "fov",
        "inputs": {
            "target_width": target_width,
            "target_height": target_height,
            "vertical_fov_deg": fov_deg,
            "aspect": aspect,
        },
        "results": {
            "horizontal_fov_deg": round(hfov_deg, 4),
            "distance_for_height": round(dist_vertical, 4),
            "distance_for_width": round(dist_horizontal, 4),
            "required_distance": round(required_distance, 4),
            "limiting_axis": limiting_axis,
            "visible_width_at_distance": round(visible_width, 4),
            "visible_height_at_distance": round(visible_height, 4),
            "suggested_near": round(max(0.05, required_distance * 0.01), 4),
            "suggested_far": round(required_distance * 20.0, 2),
        },
    }


def _print_human(data: dict[str, Any]) -> None:
    cmd = data["command"]
    print(f"[{cmd.upper()}]")
    print("Inputs:")
    for k, v in data["inputs"].items():
        print(f"  {k}: {v}")
    print("Results:")
    for k, v in data["results"].items():
        print(f"  {k}: {v}")
    if "constants" in data:
        print("JS/TS Constants:")
        for k, v in data["constants"].items():
            print(f"  const {k} = {v};")
    if "equation" in data:
        print(f"Equation: {data['equation']}")
    if "notes" in data:
        print("Notes:")
        for note in data["notes"]:
            print(f"  - {note}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="calc_game_math.py",
        description="Deterministic physics, timestep, spring, and camera FOV calculator for browser games.",
    )
    sub = parser.add_subparsers(dest="subcommand", required=True)

    p_jump = sub.add_parser("jump", help="Calculate jump velocity and asymmetric gravity from apex & time-to-apex.")
    p_jump.add_argument("--apex", type=float, required=True, help="Desired jump peak height (px or world units).")
    p_jump.add_argument("--time-to-apex", type=float, required=True, help="Seconds to reach apex (> 0).")
    p_jump.add_argument("--fall-multiplier", type=float, default=1.4, help="Downward gravity multiplier (default: 1.4).")
    p_jump.add_argument("--json", action="store_true", help="Output JSON.")

    p_ts = sub.add_parser("timestep", help="Calculate fixed-timestep accumulator constants.")
    p_ts.add_argument("--hz", type=float, default=60.0, help="Simulation tick rate in Hz (default: 60).")
    p_ts.add_argument("--max-frame-ms", type=float, default=50.0, help="Maximum clamped frame delta in ms (default: 50).")
    p_ts.add_argument("--max-substeps", type=int, default=5, help="Maximum simulation substeps per RAF (default: 5).")
    p_ts.add_argument("--json", action="store_true", help="Output JSON.")

    p_spring = sub.add_parser("spring", help="Calculate damped spring stiffness k and damping c.")
    p_spring.add_argument("--freq", type=float, required=True, help="Natural oscillation frequency in Hz (> 0).")
    p_spring.add_argument("--damping-ratio", type=float, required=True, help="Damping ratio zeta (1.0 = critical).")
    p_spring.add_argument("--json", action="store_true", help="Output JSON.")

    p_fov = sub.add_parser("fov", help="Calculate 3D perspective camera distance to frame a target bounds box.")
    p_fov.add_argument("--target-width", type=float, required=True, help="World width to fit.")
    p_fov.add_argument("--target-height", type=float, required=True, help="World height to fit.")
    p_fov.add_argument("--fov-deg", type=float, required=True, help="Vertical FOV in degrees (0 < fov < 180).")
    p_fov.add_argument("--aspect", type=float, required=True, help="Viewport width / height aspect ratio.")
    p_fov.add_argument("--json", action="store_true", help="Output JSON.")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        if args.subcommand == "jump":
            data = calc_jump(args.apex, args.time_to_apex, args.fall_multiplier)
        elif args.subcommand == "timestep":
            data = calc_timestep(args.hz, args.max_frame_ms, args.max_substeps)
        elif args.subcommand == "spring":
            data = calc_spring(args.freq, args.damping_ratio)
        elif args.subcommand == "fov":
            data = calc_fov(args.target_width, args.target_height, args.fov_deg, args.aspect)
        else:
            parser.error(f"Unknown subcommand: {args.subcommand}")
            return 2
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(data, indent=2))
    else:
        _print_human(data)
    return 0


if __name__ == "__main__":
    sys.exit(main())
