#!/usr/bin/env python3
"""Frame-analyzer tests: CSV dataset integrity (clip counts, frame
completeness, joint coverage) and an INDEPENDENT re-derivation of the
analyzer math from the raw CSV lines, compared against launcher.py's
implementation. Standard library only."""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import launcher  # noqa: E402

STEEP = 9.0


def independent_analysis(csv_dir):
    """A second implementation written from the spec, used to cross-check
    launcher.py's analyzer (guarding against a shared bug)."""
    clips = {}
    for path in sorted(csv_dir.glob("*.csv")):
        current = None
        for raw in path.read_text().splitlines():
            line = raw.strip()
            if not line:
                continue
            if line.startswith("#"):
                import re as _re
                m = _re.search(r"clip=([\w-]+)\s+fps=(\d+(?:\.\d+)?)\s+frames=(\d+)", line)
                if m:
                    current = {"fps": float(m.group(2)), "declared": int(m.group(3)), "frames": {}}
                    clips[m.group(1)] = current
                continue
            parts = line.split(",")
            if len(parts) < 7 or current is None:
                continue
            current["frames"].setdefault(int(parts[1]), {})[parts[3]] = float(parts[4])
    out = {}
    for clip_id, clip in clips.items():
        frames = [clip["frames"].get(i, {}) for i in range(max(clip["frames"]) + 1)]
        steep = 0
        deltas = []
        for i in range(1, len(frames)):
            frame_max = 0.0
            for joint in set().union(*(f.keys() for f in frames)) if frames else []:
                a = frames[i - 1].get(joint)
                b = frames[i].get(joint)
                if a is None or b is None:
                    continue
                frame_max = max(frame_max, abs(b - a))
            deltas.append(frame_max)
            if frame_max > STEEP:
                steep += 1
        out[clip_id] = {
            "frames": len(frames),
            "mean": round(sum(deltas) / len(deltas), 2) if deltas else 0.0,
            "max": round(max(deltas), 2) if deltas else 0.0,
            "steep": steep,
        }
    return out


def test_dataset_integrity():
    clips, errors = launcher.parse_animation_csvs()
    assert len(clips) == 25, f"expected 25 clips, found {len(clips)}"
    assert not errors, "frame-count mismatches: " + "; ".join(errors)
    joint_names = {"head", "chest", "armL_upper", "armL_lower", "armR_upper", "armR_lower",
                   "legL_upper", "legL_lower", "legR_upper", "legR_lower"}
    for clip_id, clip in clips.items():
        for frame_no, frame in clip["frames"].items():
            assert set(frame.keys()) == joint_names, f"{clip_id} frame {frame_no} joint set wrong"
    fps_values = {clip["fps"] for clip in clips.values()}
    assert fps_values == {24.0, 30.0}, f"unexpected fps values: {fps_values}"
    return "25 clips, every frame carries exactly the 10 rig joints, fps set {24,30}"


def test_analyzer_cross_check():
    report, clips, nclips, sheets, errors = launcher.analyze_dataset()
    assert nclips == 25 and sheets == 5 and not errors
    mine = independent_analysis(ROOT / "animation/frames")
    launcher_metrics = {c["clip"]: c for c in report["clips"]}
    assert set(mine) == set(launcher_metrics)
    for clip_id in mine:
        a, b = mine[clip_id], launcher_metrics[clip_id]
        assert a["frames"] == b["frames"], f"{clip_id}: frames {a['frames']} vs {b['frames']}"
        assert a["mean"] == b["meanFrameDelta"], f"{clip_id}: mean {a['mean']} vs {b['meanFrameDelta']}"
        assert a["max"] == b["maxFrameDelta"], f"{clip_id}: max {a['max']} vs {b['maxFrameDelta']}"
        assert a["steep"] == b["steepFrames"], f"{clip_id}: steep {a['steep']} vs {b['steepFrames']}"
    total_steep = sum(v["steep"] for v in mine.values())
    assert report["totalSteepTransitions"] == total_steep
    return f"launcher analyzer == independent implementation on all 25 clips ({total_steep} steep transitions)"


def test_recommendation_formula():
    report, _c, _n, _s, _e = launcher.analyze_dataset()
    worst = max(report["clips"], key=lambda c: c["maxFrameDelta"])
    recs = worst["recommendations"]
    assert recs, "worst clip should have recommendations"
    for rec in recs:
        expected = max(1, math.ceil(rec["delta"] / STEEP) - 1)
        assert f"insert {expected} in-between frame(s)" in rec["suggestion"]
    assert report["note"].startswith("Analyzer reports only")
    return f"recommendation formula verified on {worst['clip']} ({len(recs)} entries)"


def test_known_value():
    """Hand-checked value from the raw data: twin_idle head 1.0 -> 1.99 deg
    between frames 0 and 1 (delta 0.99, not steep)."""
    text = (ROOT / "animation/frames/ambient.csv").read_text()
    lines = [l.split(",") for l in text.splitlines() if l and not l.startswith("#")]
    head0 = [l for l in lines if l[0] == "twin_idle" and l[1] == "0" and l[3] == "head"][0]
    head1 = [l for l in lines if l[0] == "twin_idle" and l[1] == "1" and l[3] == "head"][0]
    delta = abs(float(head1[4]) - float(head0[4]))
    assert abs(delta - 0.99) < 1e-9
    report, _c, _n, _s, _e = launcher.analyze_dataset()
    twin = [c for c in report["clips"] if c["clip"] == "twin_idle"][0]
    assert twin["steepFrames"] == 0  # twin_idle is a gentle sway: no >9deg steps
    return "hand-checked raw-data delta (twin_idle head 0.99deg) matches; clip is non-steep as designed"


def run():
    return [
        ("dataset integrity", test_dataset_integrity()),
        ("analyzer cross-check", test_analyzer_cross_check()),
        ("recommendation formula", test_recommendation_formula()),
        ("known value", test_known_value()),
    ]


if __name__ == "__main__":
    for name, detail in run():
        print(f"[OK] {name}: {detail}")
    print("test_animator: all passed")
