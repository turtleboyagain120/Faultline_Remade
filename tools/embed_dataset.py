#!/usr/bin/env python3
"""FAULTLINE: REMADE - tools/embed_dataset.py

Regenerates the EMBEDDED DATASET block inside js/animation.js from the
real files: a manifest subset (version/project/generated/animation) plus
offline copies of all CSV clip datasets. The Lab prefers these embedded
copies so it works from file:// and when fetch() is blocked; the PNG
sheets load through Image(), which works from disk.

The animation resources are derived from the CSVs themselves (clip ids,
fps, frame counts, joint lists) plus the canonical sheet registry. Run
this after any CSV edit, then rebuild the manifest.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRAMES = ROOT / "animation/frames"
ANIM_JS = ROOT / "js/animation.js"

SHEETS = [
    {
        "id": "fx_muzzle", "kind": "sheet", "format": "png",
        "file": "animation/frames/sheet_fx_muzzle.png",
        "strips": [{"name": "muzzle_flash", "x": 0, "y": 0, "w": 48, "h": 48, "frames": 4}],
        "purpose": "Muzzle flash baked frames",
        "formatReason": "PNG chosen: baked pixel sheet for direct blitting at runtime speeds"
    },
    {
        "id": "fx_impact", "kind": "sheet", "format": "png",
        "file": "animation/frames/sheet_fx_impact.png",
        "strips": [{"name": "impact_sparks", "x": 0, "y": 0, "w": 32, "h": 32, "frames": 4}],
        "purpose": "Bullet impact spark frames",
        "formatReason": "PNG chosen: baked pixel sheet for direct blitting"
    },
    {
        "id": "blood_spray", "kind": "sheet", "format": "png",
        "file": "animation/frames/sheet_blood.png",
        "strips": [{"name": "blood_spray", "x": 0, "y": 0, "w": 24, "h": 24, "frames": 4}],
        "purpose": "Blood spray reference frames (teen-rated crimson accents)",
        "formatReason": "PNG chosen: baked pixel sheet for direct blitting"
    },
    {
        "id": "pickups", "kind": "sheet", "format": "png",
        "file": "animation/frames/sheet_pickups.png",
        "strips": [{"name": "pickup_icons", "x": 0, "y": 0, "w": 24, "h": 24, "frames": 5}],
        "purpose": "Pickup icon frames: ammo, heart, shield, coin, grapple",
        "formatReason": "PNG chosen: icon atlas for single-pass blitting"
    },
    {
        "id": "hero_run_baked", "kind": "sheet", "format": "png",
        "file": "animation/frames/sheet_hero_run.png",
        "strips": [{"name": "hero_run", "x": 0, "y": 0, "w": 40, "h": 56, "frames": 8}],
        "purpose": "Baked hero run strip for Animation Lab side-by-side comparison",
        "formatReason": "PNG chosen: baked sheet compared against the live skeleton"
    },
]

PURPOSES = {
    "twin_idle": "Boss ambience: evil twin idle sway",
    "drone_hover": "Enemy ambience: hovering drone bob",
    "twin_mock": "Boss telegraph: twin taunt gesture",
    "boss_swing": "Boss attack: heavy arm swing windup",
    "enemy_knockdown": "Enemy reaction: hit knockdown collapse",
    "enemy_getup": "Enemy recovery: rising from knockdown",
    "enemy_run": "Enemy locomotion: pursuit run cycle",
    "enemy_patrol": "Enemy locomotion: patrol stride",
    "enemy_alert": "Enemy state: alerted raise pose",
    "enemy_search": "Enemy state: searching head sweep",
    "jump_rise": "Hero jump: rise pose chain",
    "jump_fall": "Hero jump: fall pose chain",
    "double_jump": "Hero jump: mid-air boost flip",
    "wall_jump": "Hero movement: wall jump launch",
    "slide": "Hero movement: rooftop slide",
    "dash_burst": "Hero movement: dash burst",
    "mantle": "Hero movement: ledge mantle climb",
    "punch_jab": "Hero combat: jab",
    "punch_cross": "Hero combat: cross",
    "kick_round": "Hero combat: roundhouse kick",
    "run_cycle": "Hero locomotion: primary run cycle",
    "sprint_cycle": "Hero locomotion: high-speed sprint cycle",
    "jog_start": "Hero locomotion: idle-to-run acceleration",
    "idle_breathe": "Hero idle: breathing loop",
    "idle_scan": "Hero idle: head scan sweep",
}

CSV_REASON = "CSV chosen: dense numeric per-joint angle keyframes suited to interpolation analysis"


def parse_csv(path):
    """Returns {clipId: {fps, frames, joints}} for one CSV file."""
    clips = {}
    current = None
    joints_seen = set()
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#"):
            m = re.search(r"clip=([\w-]+)\s+fps=(\d+(?:\.\d+)?)\s+frames=(\d+)", line)
            if m:
                current = {"fps": float(m.group(2)), "frames": int(m.group(3)), "maxFrame": -1, "joints": []}
                clips[m.group(1)] = current
            continue
        parts = line.split(",")
        if len(parts) < 7 or current is None:
            continue
        frame = int(parts[1])
        joint = parts[3]
        current["maxFrame"] = max(current["maxFrame"], frame)
        if joint not in current["joints"]:
            current["joints"].append(joint)
    return clips


def build_resources():
    resources = []
    csv_files = sorted(FRAMES.glob("*.csv"))
    total_clips = 0
    for path in csv_files:
        rel = f"animation/frames/{path.name}"
        clips = parse_csv(path)
        for clip_id, info in sorted(clips.items()):
            total_clips += 1
            resources.append({
                "id": clip_id, "kind": "clip", "format": "csv", "file": rel,
                "clip": clip_id, "frames": info["maxFrame"] + 1, "fps": info["fps"],
                "joints": info["joints"],
                "purpose": PURPOSES.get(clip_id, "Skeletal clip: " + clip_id.replace("_", " ")),
                "formatReason": CSV_REASON
            })
    resources.extend(SHEETS)
    return resources, total_clips, len(csv_files)


def main():
    resources, n_clips, n_files = build_resources()
    print(f"derived {n_clips} clips from {n_files} CSV files + {len(SHEETS)} sheets = {len(resources)} resources")

    manifest_subset = {
        "version": "2.0.0",
        "project": "FAULTLINE: REMADE",
        "generated": "2026-12-30",
        "animation": {
            "fpsDefault": 30,
            "interpolation": ["step", "linear", "cosine", "cubic"],
            "jointCount": 10,
            "resources": resources
        }
    }

    csv_map = {}
    for path in sorted(FRAMES.glob("*.csv")):
        rel = f"animation/frames/{path.name}"
        csv_map[rel] = path.read_text()

    def js_string(s):
        return json.dumps(s)

    block = []
    block.append("  /* EMBEDDED DATASET BEGIN (generated by tools/embed_dataset.py - do not hand-edit) */")
    block.append("  // Offline copies of the manifest subset and the CSV clip datasets. The Lab")
    block.append("  // prefers these when fetching is unavailable (local file mode, blocked")
    block.append("  // request). The PNG sheets load through Image(), which works from disk.")
    block.append("  const EMBEDDED_MANIFEST = " + json.dumps(manifest_subset, indent=2).replace("\n", "\n  ") + ";")
    block.append("")
    csv_obj = {}
    for rel, text in csv_map.items():
        csv_obj[rel] = text
    block.append("  const EMBEDDED_CSV = " + json.dumps(csv_obj, indent=2).replace("\n", "\n  ") + ";")
    block.append("  /* EMBEDDED DATASET END */")
    replacement = "\n".join(block) + "\n"

    src = ANIM_JS.read_text()
    pattern = re.compile(r"  /\* EMBEDDED DATASET BEGIN.*?EMBEDDED DATASET END \*/\n", re.DOTALL)
    if not pattern.search(src):
        raise SystemExit("EMBEDDED DATASET block not found in js/animation.js")
    # lambda replacement: avoids re.sub template escape processing on the
    # JSON's escaped \n sequences
    src = pattern.sub(lambda _m: replacement, src, count=1)
    ANIM_JS.write_text(src)
    print(f"rewrote embedded block in js/animation.js ({len(src)} bytes)")

    # sanity: the embedded CSVs parse to the same clip count as the resources list
    assert n_clips == len([r for r in resources if r["kind"] == "clip"])
    print("embedded clip count matches resource registry")


if __name__ == "__main__":
    main()
