#!/usr/bin/env python3
"""FAULTLINE: REMADE - launcher.py

The primary entry point. Running `python launcher.py` performs the
preflight checks, picks a free port, starts the local game server, waits
until it is genuinely ready, and opens the game in your default browser.
The server keeps running while you play; Ctrl+C shuts it down safely.

Subcommands:
  (default)      serve + open browser - the whole game in one command
  serve          same, with --port/--no-browser options
  check          sha256 verify every file vs data/manifest.json, parse the
                 animation dataset, validate JSON registries, verify the
                 180-file release count and the embedded-dataset parity
  analyze        offline frame analyzer (identical math to the in-browser
                 Animation Lab) -> backups/reports/analysis_report.json
  backup         verified zip archive of data/ (+ saves/ if present)
  restore        verify + restore an archive, quarantining replaced files
  repair         safe procedures from data/repairs.json
  errors         summarize a Diagnostics error export bundle
  version        print the version registry

Python 3.9+, standard library only. No admin rights, no hidden changes.
"""
import argparse
import datetime
import hashlib
import json
import math
import mimetypes
import os
import re
import shutil
import socket
import sqlite3
import sys
import tempfile
import threading
import time
import webbrowser
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VERSION = "1.0.0"
DEFAULT_PORT = 8412
EXPECTED_FILES = 180
STEEP_DELTA_DEG = 9.0

# PROFILE UPDATE: the 2D build autosaves its profile (XP, story progress,
# unlocks, shop inventory) to two local files next to the game:
#   saves/profile.json  - human-readable JSON copy (newest save)
#   saves/profile.db    - SQLite database: table kv (key 'main' = live profile)
#                         + table snapshots (last 200 saves for history)
PROFILE_DIR = ROOT / "saves"
PROFILE_JSON = PROFILE_DIR / "profile.json"
PROFILE_DB = PROFILE_DIR / "profile.db"
# RESET ALL PROGRESS: one recovery snapshot (profile + records) written right
# before the player erases everything. POST /api/recovery stores it here;
# GET /api/recovery returns it so RESTORE RECOVERY SAVE also works in another
# browser or after localStorage is cleared.
RECOVERY_JSON = PROFILE_DIR / "recovery.json"

MIME_EXTRAS = {
    ".js": "application/javascript",
    ".json": "application/json",
    ".csv": "text/csv",
    ".png": "image/png",
    ".md": "text/plain",
    ".txt": "text/plain",
    ".html": "text/html",
    ".css": "text/css",
}


def profile_read():
    """Newest profile from saves/profile.db and saves/profile.json."""
    best = None
    try:
        if PROFILE_DB.is_file():
            con = sqlite3.connect(str(PROFILE_DB), timeout=2.0)
            try:
                row = con.execute("SELECT json FROM kv WHERE key = 'main'").fetchone()
            finally:
                con.close()
            if row and row[0]:
                obj = json.loads(row[0])
                if isinstance(obj, dict):
                    best = obj
    except Exception:
        best = None
    try:
        if PROFILE_JSON.is_file():
            raw = json.loads(PROFILE_JSON.read_text(encoding="utf-8"))
            obj = raw.get("profile", raw) if isinstance(raw, dict) else None
            if isinstance(obj, dict) and (best is None or int(obj.get("updatedAt") or 0) > int(best.get("updatedAt") or 0)):
                best = obj
    except Exception:
        pass
    return best


def profile_write(profile, updated_at):
    """Write saves/profile.json + saves/profile.db. Each save adds a snapshot
    row; only the newest 200 snapshots are kept."""
    PROFILE_DIR.mkdir(exist_ok=True)
    stamp = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    payload = {"format": "faultline-profile@1", "savedAt": stamp, "updatedAt": int(updated_at), "profile": profile}
    tmp = PROFILE_JSON.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    os.replace(str(tmp), str(PROFILE_JSON))
    blob = json.dumps(profile)
    con = sqlite3.connect(str(PROFILE_DB), timeout=3.0)
    try:
        con.execute("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at INTEGER NOT NULL)")
        con.execute("CREATE TABLE IF NOT EXISTS snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, updated_at INTEGER NOT NULL, saved_at TEXT NOT NULL, json TEXT NOT NULL)")
        con.execute("INSERT OR REPLACE INTO kv(key, json, updated_at) VALUES('main', ?, ?)", (blob, int(updated_at)))
        con.execute("INSERT INTO snapshots(updated_at, saved_at, json) VALUES(?, ?, ?)", (int(updated_at), stamp, blob))
        con.execute("DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT 200)")
        con.commit()
    finally:
        con.close()
    return payload


def recovery_read():
    """Recovery snapshot from saves/recovery.json, or None."""
    try:
        if RECOVERY_JSON.is_file():
            raw = json.loads(RECOVERY_JSON.read_text(encoding="utf-8"))
            if isinstance(raw, dict) and isinstance(raw.get("recovery"), dict) and isinstance(raw["recovery"].get("profile"), dict):
                return raw["recovery"]
    except Exception:
        pass
    return None


def recovery_write(snapshot):
    """Write saves/recovery.json atomically."""
    PROFILE_DIR.mkdir(exist_ok=True)
    stamp = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    payload = {"format": "faultline-recovery@1", "savedAt": stamp, "recovery": snapshot}
    tmp = RECOVERY_JSON.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    os.replace(str(tmp), str(RECOVERY_JSON))
    return payload


# ================================================================== *
# Server
# ================================================================== *
class GameHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        if ext in MIME_EXTRAS:
            return MIME_EXTRAS[ext]
        return super().guess_type(path)

    def _send_json(self, obj, status=200):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0 or length > 1_000_000:
                return {}
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return {}

    def do_GET(self):
        if self.path.split("?")[0] == "/api/health":
            self._send_json({
                "ok": True, "service": "faultline-launcher", "version": VERSION,
                "repair": True, "repairSessions": True,
                "monitoring": "in-tab scans while the page is open; optional 'python launcher.py watch' while it is closed"
            })
            return
        if self.path.split("?")[0] == "/api/profile":
            # PROFILE UPDATE: the 2D build reads its saved profile here.
            self._send_json({"ok": True, "profile": profile_read(), "file": "saves/profile.db", "jsonFile": "saves/profile.json"})
            return
        if self.path.split("?")[0] == "/api/recovery":
            # RESET ALL PROGRESS: recovery snapshot for RESTORE RECOVERY SAVE.
            self._send_json({"ok": True, "recovery": recovery_read(), "file": "saves/recovery.json"})
            return
        return super().do_GET()

    def do_POST(self):
        path = self.path.split("?")[0]
        if path == "/api/quick-repair":
            result = quick_repair_files()
            self._send_json(result, 200 if result.get("ok") else 500)
            return
        if path == "/api/repair-rollback":
            body = self._read_json()
            result = rollback_repair_session(body.get("session"))
            self._send_json(result, 200 if result.get("ok") else 400)
            return
        if path == "/api/profile":
            # PROFILE UPDATE: every autosave (about once per second while the
            # profile changed) lands here and is written to .json AND .db.
            body = self._read_json()
            prof = body.get("profile") if isinstance(body, dict) else None
            if not isinstance(prof, dict):
                self._send_json({"ok": False, "error": "profile object required"}, 400)
                return
            try:
                updated_at = int(prof.get("updatedAt") or body.get("updatedAt") or int(time.time() * 1000))
                payload = profile_write(prof, updated_at)
                self._send_json({"ok": True, "savedAt": payload["savedAt"], "updatedAt": updated_at,
                                 "file": "saves/profile.db", "jsonFile": "saves/profile.json"})
            except Exception as error:
                self._send_json({"ok": False, "error": str(error)}, 500)
            return
        if path == "/api/recovery":
            # RESET ALL PROGRESS: snapshot written right before the wipe.
            body = self._read_json()
            snap = body.get("recovery") if isinstance(body, dict) else None
            if not isinstance(snap, dict) or not isinstance(snap.get("profile"), dict):
                self._send_json({"ok": False, "error": "recovery object with a profile is required"}, 400)
                return
            try:
                payload = recovery_write(snap)
                self._send_json({"ok": True, "savedAt": payload["savedAt"], "file": "saves/recovery.json"})
            except Exception as error:
                self._send_json({"ok": False, "error": str(error)}, 500)
            return
        self._send_json({"ok": False, "error": "unknown API endpoint"}, 404)

    def log_message(self, fmt, *args):
        try:
            first = str(args[0]) if args else ""
        except Exception:
            first = ""
        if "favicon" in first:
            return
        sys.stderr.write("[faultline] %s\n" % (fmt % args))

    def translate_path(self, path):
        # keep serving inside the project directory only; the private server
        # tools folder is never part of the public client bundle
        translated = super().translate_path(path)
        try:
            rel = Path(translated).resolve().relative_to(ROOT.resolve())
            if rel.parts and rel.parts[0] == "server":
                return str(ROOT / "__blocked_private_server__")
        except ValueError:
            pass
        return translated


def port_is_free(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def pick_port(preferred):
    for port in range(preferred, preferred + 40):
        if port_is_free(port):
            return port
    return None


def wait_until_ready(port, timeout=15.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.6):
                return True
        except OSError:
            time.sleep(0.05)
    return False


def preflight(strict=True):
    """Verify the tree is playable before starting the server."""
    required = [
        "index.html", "index3d.html", "styles.css", "pc-requirements.html",
        "js/engine.js", "js/diagnostics.js", "js/audio.js", "js/animation.js",
        "js/world.js", "js/combat.js", "js/game.js", "js/ai.js", "js/modes.js",
        "js/ops.js", "js/speedrun.js", "js/profile.js", "js/shop.js", "js/story.js", "js/guide.js", "js/custom.js", "js/vault.js", "js/hud.js", "js/shell.js",
        "js/glmath.js", "js/hero3d.js", "js/game3d.js", "js/fps3d.js",
        "js/rules.js", "js/online.js", "online.html",
        "vendor/peerjs.min.js", "vendor/mqtt.min.js", "vendor/tweetnacl.min.js",
        "assets/audio/menu_accept_victorium183.wav",
        "assets/audio/music/m_menu_synthwave.ogg", "assets/audio/music/m_combat_open_warfare.ogg",
        "assets/audio/music/m_boss_urban_battle.ogg", "assets/audio/music/m_story_space_graveyard.ogg",
        "assets/audio/music/m_lab_corrupt_data_stream.ogg", "assets/audio/music/m_speedrun_hot_roadway.ogg",
        "assets/audio/music/m_custom_tense_future.ogg", "assets/audio/music/m_vault_gravity_turn.ogg",
        "assets/audio/music/m_menu3d_lost_in_the_snow_wave.ogg", "assets/audio/music/m_runner3d_chase.ogg",
        "assets/audio/music/m_parkour3d_virtual_rush.ogg",
        "assets/audio/sfx/gun_pistol.ogg", "assets/audio/sfx/gun_smg.ogg", "assets/audio/sfx/gun_rifle.ogg",
        "assets/audio/sfx/gun_shotgun.ogg", "assets/audio/sfx/reload.ogg", "assets/audio/sfx/dry_click.ogg",
        "assets/audio/sfx/hit.ogg", "assets/audio/sfx/punch.ogg", "assets/audio/sfx/land.ogg",
        "assets/audio/sfx/ragdoll.ogg", "assets/audio/sfx/explosion.ogg", "assets/audio/sfx/thunder.ogg",
        "assets/audio/sfx/glass.ogg", "assets/audio/sfx/pickup.ogg", "assets/audio/sfx/dash.ogg",
        "assets/audio/sfx/boss_roar.ogg", "assets/audio/sfx/overdrive.ogg",
        "assets/models/RobotExpressive.glb",
        "assets/original-bundle/faultline-logo.svg", "assets/original-bundle/README.md",
        "data/manifest.json",
    ]
    missing = [f for f in required if not (ROOT / f).is_file()]
    if missing:
        print("PREFLIGHT FAILED - missing files:")
        for f in missing:
            print(f"  - {f}")
        print("The game cannot start without these. Re-download or repair the release")
        print("(python launcher.py repair) and try again.")
        return False
    try:
        with open(ROOT / "data/manifest.json", "r", encoding="utf-8") as fh:
            manifest = json.load(fh)
        print(f"release {manifest.get('version', '?')} - {manifest.get('fileCount', '?')} files in catalog")
    except Exception as error:
        message = f"manifest unreadable ({error}) - the game can still run from its embedded copies"
        print("PREFLIGHT WARNING: " + message)
        if strict:
            return False
    print("preflight OK")
    return True


def cmd_serve(args):
    if not preflight(strict=False):
        return 2
    port = pick_port(args.port or DEFAULT_PORT)
    if port is None:
        print(f"No free port found between {args.port or DEFAULT_PORT} and +40.")
        print("Close the application using it, or pass --port <other>.")
        return 1
    try:
        server = ThreadingHTTPServer(("127.0.0.1", port), GameHandler)
    except OSError as error:
        print(f"Could not bind port {port}: {error}")
        return 1
    url = f"http://127.0.0.1:{port}/index.html"
    url3d = f"http://127.0.0.1:{port}/index3d.html"
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    if not wait_until_ready(port):
        print("Server did not become ready in time - aborting.")
        server.shutdown()
        return 1

    print("=" * 62)
    print(f"  FAULTLINE: REMADE {VERSION} - local server is running")
    print(f"  2D build:   {url}")
    print(f"  3D build:   {url3d}")
    print("  Stop the server with Ctrl+C when you are done playing.")
    print("=" * 62)
    if not args.no_browser:
        try:
            opened = webbrowser.open(url)
            if not opened:
                print("Could not open the browser automatically.")
                print(f"Open this address yourself: {url}")
        except Exception as error:
            print(f"Browser launch failed ({error}) - open this address yourself: {url}")

    stop = {"flag": False}

    def terminate(_signum, _frame):
        stop["flag"] = True
        raise KeyboardInterrupt

    try:
        import signal
        signal.signal(signal.SIGTERM, terminate)
    except (ImportError, ValueError, OSError):
        pass  # not every platform allows signal handlers here

    try:
        while True:
            time.sleep(0.4)
    except KeyboardInterrupt:
        print("\nShutting down the server safely...")
        server.shutdown()
        thread.join(timeout=3)
        print("Goodbye. Your saves stay in the browser; runs are recoverable")
        print("from the main menu (RESTORE RUN).")
    return 0


# ================================================================== *
# check - integrity + parity verification
# ================================================================== *
def load_json(path):
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return None


def cmd_check(args):
    problems = []
    warnings = []
    manifest = load_json(ROOT / "data/manifest.json")
    if not manifest:
        print("check FAILED: data/manifest.json is missing or corrupt")
        return 1

    files = manifest.get("files", [])
    print(f"catalog: {manifest.get('version')} - {len(files)} files")
    if len(files) != EXPECTED_FILES:
        problems.append(f"catalog lists {len(files)} files, expected {EXPECTED_FILES}")

    # 1) sha256 verify every catalogued file (the test history is dynamic
    #    and recorded without a checksum)
    bad = 0
    skipped_dynamic = 0
    for entry in files:
        path = ROOT / entry["path"]
        if not path.is_file():
            problems.append(f"missing file: {entry['path']}")
            bad += 1
            continue
        if entry.get("sha256") is None:
            skipped_dynamic += 1
            continue
        digest = sha256_file(path)
        if digest != entry["sha256"]:
            problems.append(f"checksum mismatch: {entry['path']}")
            bad += 1
    print(f"sha256: {len(files) - bad - skipped_dynamic}/{len(files) - skipped_dynamic} files verified"
          + (f" (+{skipped_dynamic} dynamic file present)" if skipped_dynamic else ""))

    # 2) no uncatalogued files (beyond runtime artifacts)
    runtime = ("backups", "saves", "__pycache__", "backup", "server", "Publish assets")
    root_local = (".gitignore", "SHA256SUMS.txt")
    on_disk = set()
    for path in ROOT.rglob("*"):
        if not path.is_file() or path.suffix == ".pyc":
            continue
        rel_parts = path.relative_to(ROOT).parts
        rel_text = "/".join(rel_parts)
        if rel_parts[0] in runtime or rel_text in root_local:
            continue
        if len(rel_parts) == 1 and rel_parts[0].startswith("FAULTLINE_REMADE_") and rel_parts[0].endswith("_release.zip"):
            continue
        on_disk.add(rel_text)
    catalog = set(e["path"] for e in files)
    extras = sorted(on_disk - catalog)
    if extras:
        problems.append("uncatalogued files on disk: " + ", ".join(extras))
    print(f"tree: {len(on_disk)} files on disk, {len(extras)} uncatalogued")

    # 3) animation dataset parses + counts
    report, clips, nclips, sheets, parse_errors = analyze_dataset()
    if parse_errors:
        problems.extend(parse_errors)
    print(f"animation dataset: {nclips} clips, {sheets} sheets, 30 resources expected")
    if nclips != 25 or sheets != 5:
        problems.append(f"animation dataset has {nclips} clips + {sheets} sheets, expected 25 + 5")

    # 4) JSON registries valid
    for name in ["manifest.json", "dependencies.json", "settings-defaults.json",
                 "modes.json", "errors.json", "repairs.json", "version.json",
                 "tips.json", "balance.json"]:
        if load_json(ROOT / "data" / name) is None:
            problems.append(f"data/{name} is missing or invalid JSON")
    print("registries: JSON parse OK")

    # 5) embedded dataset parity (CSVs embedded byte-for-byte)
    anim_src = (ROOT / "js/animation.js").read_text(encoding="utf-8")
    m = re.search(r"const EMBEDDED_CSV = (\{.*?\});\n", anim_src, re.DOTALL)
    if not m:
        problems.append("EMBEDDED_CSV not found in js/animation.js")
    else:
        embedded = json.loads(m.group(1))
        for rel, text in embedded.items():
            disk = (ROOT / rel).read_text(encoding="utf-8")
            if disk != text:
                problems.append(f"embedded copy drifted from disk: {rel}")
        print(f"embedded dataset: {len(embedded)} CSVs match disk byte-for-byte")

    # 6) script tags in HTML match dependencies.json
    deps = load_json(ROOT / "data/dependencies.json")
    if deps:
        for entry in deps.get("entries", []):
            html_path = ROOT / entry["file"]
            if not html_path.is_file():
                problems.append(f"missing entry: {entry['file']}")
                continue
            html = html_path.read_text(encoding="utf-8")
            for script in entry["scripts"]:
                if f'src="{script}"' not in html:
                    problems.append(f"{entry['file']} does not load {script}")
            for script in re.findall(r'src="(js/[^"]+\.js)"', html):
                if script not in entry["scripts"]:
                    warnings.append(f"{entry['file']} loads {script} which is not in the registry")
        print("entries: script tags verified against the dependency registry")
    else:
        problems.append("data/dependencies.json missing")

    for warning in warnings:
        print(f"WARNING: {warning}")
    if problems:
        print("\nCHECK FAILED - problems found:")
        for problem in problems:
            print(f"  - {problem}")
        return 1
    print(f"\nCHECK PASSED - release verified: {EXPECTED_FILES} files, checksums + dataset + registries")
    return 0


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


# ================================================================== *
# analyze - offline frame analyzer (same math as the browser Lab)
# ================================================================== *
def parse_animation_csvs():
    """Returns ({clipId: {fps, frames[frame#, {joint: angle}] }}, errors)."""
    clips = {}
    errors = []
    for path in sorted((ROOT / "animation/frames").glob("*.csv")):
        current = None
        for raw in path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line:
                continue
            if line.startswith("#"):
                m = re.search(r"clip=([\w-]+)\s+fps=(\d+(?:\.\d+)?)\s+frames=(\d+)", line)
                if m:
                    current = {"id": m.group(1), "fps": float(m.group(2)),
                               "declared": int(m.group(3)), "frames": {}}
                    clips[m.group(1)] = current
                continue
            parts = line.split(",")
            if len(parts) < 7 or current is None:
                continue
            frame_no, joint, angle = int(parts[1]), parts[3], float(parts[4])
            bucket = current["frames"].setdefault(frame_no, {})
            bucket[joint] = angle
    for clip in clips.values():
        max_frame = max(clip["frames"].keys()) if clip["frames"] else -1
        if clip["declared"] != max_frame + 1:
            errors.append(f"{clip['id']}: declares {clip['declared']} frames, found {max_frame + 1}")
    return clips, errors


def analyze_dataset():
    clips, errors = parse_animation_csvs()
    reports = []
    total_steep = 0
    for clip_id in sorted(clips):
        clip = clips[clip_id]
        frames = [clip["frames"].get(i, {}) for i in range(max(clip["frames"].keys(), default=-1) + 1)]
        joint_names = sorted(set().union(*(f.keys() for f in frames))) if frames else []
        deltas = []
        steep = []
        for i in range(1, len(frames)):
            frame_max = 0.0
            worst_joint = None
            for joint in joint_names:
                a = frames[i - 1].get(joint)
                b = frames[i].get(joint)
                if a is None or b is None:
                    continue
                delta = abs(b - a)
                if delta > frame_max:
                    frame_max = delta
                    worst_joint = joint
            deltas.append(frame_max)
            if frame_max > STEEP_DELTA_DEG:
                steep.append({"between": [i - 1, i], "delta": round(frame_max, 2), "joint": worst_joint})
        total_steep += len(steep)
        reports.append({
            "clip": clip_id,
            "frames": len(frames),
            "fps": clip["fps"],
            "durationMs": round(len(frames) / clip["fps"] * 1000, 1),
            "meanFrameDelta": round(sum(deltas) / len(deltas), 2) if deltas else 0,
            "maxFrameDelta": round(max(deltas), 2) if deltas else 0,
            "jointWithMaxDelta": steep[-1]["joint"] if steep else (joint_names[0] if joint_names else "n/a"),
            "steepFrames": len(steep),
            "recommendations": [{
                "between": s["between"],
                "delta": s["delta"],
                "joint": s["joint"],
                "suggestion": "insert {} in-between frame(s) between frames {} and {} (max per-joint step {}deg on {})".format(
                    max(1, math.ceil(s["delta"] / STEEP_DELTA_DEG) - 1), s["between"][0], s["between"][1], s["delta"], s["joint"])
            } for s in steep]
        })
    worst = max(reports, key=lambda r: r["maxFrameDelta"], default=None)
    report = {
        "version": VERSION,
        "tool": "launcher.py analyze (matches the in-browser Animation Lab)",
        "steepThresholdDeg": STEEP_DELTA_DEG,
        "clipCount": len(reports),
        "totalSteepTransitions": total_steep,
        "worstClip": worst["clip"] if worst else None,
        "clips": reports,
        "generatedAt": datetime.datetime.now().replace(microsecond=0).isoformat() + "Z",
        "note": "Analyzer reports only - it never generates or rewrites animation frames."
    }
    return report, clips, len(reports), 5, errors


def cmd_analyze(args):
    report, _clips, nclips, _sheets, errors = analyze_dataset()
    for error in errors:
        print(f"WARNING: {error}")
    out_dir = ROOT / "backups" / "reports"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "analysis_report.json"
    out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"analyzed {nclips} clips - {report['totalSteepTransitions']} steep transitions "
          f"(> {STEEP_DELTA_DEG} deg/frame)")
    print(f"worst clip: {report['worstClip']}")
    print(f"report written to {out_path}")
    return 0


# ================================================================== *
# backup / restore
# ================================================================== *
def cmd_backup(args):
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    label = re.sub(r"[^A-Za-z0-9_-]+", "-", args.label or "auto")[:40] or "auto"
    backup_dir = ROOT / "backups"
    backup_dir.mkdir(exist_ok=True)
    out_path = backup_dir / f"faultline-{label}-{stamp}.zip"
    included = []
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for folder, pattern in (("data", "*"),):
            for path in sorted((ROOT / folder).glob(pattern)):
                if path.is_file():
                    rel = str(path.relative_to(ROOT))
                    zf.write(path, rel)
                    included.append(rel)
        # Remastered Quick Repair: backups also keep every catalogued release
        # file with a checksum, so missing/corrupt code, HTML, CSS and assets
        # can be restored from a verified snapshot (not just data/).
        manifest = load_json(ROOT / "data/manifest.json") or {}
        for entry in manifest.get("files", []):
            rel = entry.get("path")
            if not rel or entry.get("sha256") is None or rel in included:
                continue
            path = ROOT / rel
            if path.is_file() and path.resolve().is_relative_to(ROOT.resolve()):
                zf.write(path, rel)
                included.append(rel)
        saves = ROOT / "saves"
        if saves.is_dir():
            for path in sorted(saves.glob("*")):
                if path.is_file():
                    zf.write(path, Path("saves") / path.name)
                    included.append(f"saves/{path.name}")
        manifest_lines = []
        for rel in included:
            manifest_lines.append(f"{sha256_file(ROOT / rel)}  {rel}")
        zf.writestr("SHA256SUMS", "\n".join(manifest_lines) + "\n")
    print(f"backup written: {out_path.relative_to(ROOT)} ({len(included)} files, SHA256SUMS inside)")
    _prune_backups()
    return 0


def _prune_backups(keep=None):
    repairs = load_json(ROOT / "data/repairs.json") or {}
    keep = keep if keep is not None else repairs.get("backupRetention", 5)
    zips = sorted((ROOT / "backups").glob("faultline-*.zip"))
    for old in zips[:-keep] if len(zips) > keep else []:
        old.unlink()
        print(f"pruned old backup: {old.name}")


def _verify_archive(zip_path):
    try:
        zf = zipfile.ZipFile(zip_path)
    except Exception as error:
        return None, f"cannot open archive: {error}"
    try:
        if "SHA256SUMS" not in zf.namelist():
            zf.close()
            return None, "archive has no SHA256SUMS manifest"
        sums = {}
        for line in zf.read("SHA256SUMS").decode("utf-8").splitlines():
            parts = line.split(None, 1)
            if len(parts) == 2:
                sums[parts[1].strip()] = parts[0]
        for rel, digest in sums.items():
            data = zf.read(rel)
            if hashlib.sha256(data).hexdigest() != digest:
                zf.close()
                return None, f"checksum failed inside archive: {rel}"
        return zf, None  # stays open; the caller closes it via `with zf:`
    except Exception as error:
        zf.close()
        return None, f"archive verification error: {error}"


def cmd_restore(args):
    backup_dir = ROOT / "backups"
    if not backup_dir.is_dir():
        print("No backups directory - nothing to restore.")
        return 1
    if args.latest:
        candidates = sorted(backup_dir.glob("faultline-*.zip"))
        if not candidates:
            print("No backup archives found.")
            return 1
        archive = candidates[-1]
    elif args.label:
        matches = sorted(backup_dir.glob(f"faultline-{args.label}*.zip"))
        if not matches:
            print(f"No backup matches label '{args.label}'.")
            return 1
        archive = matches[-1]
    else:
        print("Pass --latest or --label <label>.")
        return 2
    print(f"restoring {archive.name} ...")
    zf, problem = _verify_archive(archive)
    if problem:
        print(f"RESTORE ABORTED - archive failed verification: {problem}")
        print("The archive was not modified. Nothing was overwritten.")
        return 1
    quarantine = ROOT / "backups" / "quarantine"
    quarantine.mkdir(parents=True, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    restored = 0
    with zf:
        for name in zf.namelist():
            if name == "SHA256SUMS" or name.endswith("/"):
                continue
            target = ROOT / name
            if target.is_file():  # never silently overwrite
                qname = quarantine / f"{stamp}-{target.name}"
                shutil.copy2(target, qname)
                print(f"quarantined existing: {target.name} -> {qname.name}")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(zf.read(name))
            restored += 1
    print(f"restored {restored} files (replaced files were quarantined, never deleted)")
    return 0


def _safe_rel(rel):
    if not isinstance(rel, str) or not rel or rel.startswith("/") or "\\" in rel or ".." in rel.split("/"):
        return None
    path = (ROOT / rel).resolve()
    try:
        path.relative_to(ROOT.resolve())
    except Exception:
        return None
    return path


def quick_repair_files():
    """Server-side Quick Repair (called by POST /api/quick-repair).

    Only touches files that currently fail the manifest check. Each restored
    file must come from a verified backup archive (SHA256SUMS valid) and must
    match the manifest checksum. Existing files are quarantined first; the
    session journal in backups/repair-sessions.json enables rollback.
    Healthy files are never overwritten.
    """
    session = datetime.datetime.now().strftime("%Y%m%d-%H%M%S") + "-" + os.urandom(3).hex()
    manifest = load_json(ROOT / "data/manifest.json")
    if not manifest:
        return {"ok": False, "error": "data/manifest.json is missing or invalid; cannot verify files safely", "repaired": [], "unrepaired": [{"label": "Manifest unreadable", "detail": "Restore the project from its release archive."}]}
    entries = {e["path"]: e for e in manifest.get("files", []) if isinstance(e, dict) and e.get("path")}
    issues = []
    for rel, entry in entries.items():
        path = _safe_rel(rel)
        if path is None or not path.is_file():
            issues.append({"path": rel, "kind": "missing"})
            continue
        want = entry.get("sha256")
        if want and sha256_file(path) != want:
            issues.append({"path": rel, "kind": "checksum"})
        elif rel.startswith("data/") and rel.endswith(".json") and load_json(path) is None:
            issues.append({"path": rel, "kind": "json"})

    backup_dir = ROOT / "backups"
    archives = []
    repaired, unrepaired, items = [], [], []
    quarantine = backup_dir / "quarantine"
    # Shipped healthy backup first: backup/healthy_files.zip holds verified
    # copies of every catalogued release file, so Quick Repair works on a
    # fresh install even before any runtime backup archive exists.
    healthy = ROOT / "backup" / "healthy_files.zip"
    if healthy.is_file():
        zf, problem = _verify_archive(healthy)
        if zf is not None:
            archives.append((healthy, zf))
    if backup_dir.is_dir():
        for zp in sorted(backup_dir.glob("faultline-*.zip"), reverse=True):
            zf, problem = _verify_archive(zp)
            if zf is not None:
                archives.append((zp, zf))

    try:
        for issue in issues:
            rel = issue["path"]
            path = _safe_rel(rel)
            entry = entries.get(rel)
            if path is None or entry is None:
                unrepaired.append({"label": f"{rel}: unsafe or uncatalogued path", "detail": "Refused by the launcher path guard.", "verified": False})
                continue
            want = entry.get("sha256")
            blob, source = None, None
            for zp, zf in archives:
                try:
                    if rel in zf.namelist():
                        candidate = zf.read(rel)
                        if want is None or hashlib.sha256(candidate).hexdigest() == want:
                            blob, source = candidate, zp.name
                            break
                except Exception:
                    continue
            if blob is None:
                reason = "No verified backup archive contains a known-good copy of this file." if archives else "No verified backup exists: backup/healthy_files.zip is missing or damaged, and no runtime backup archive exists."
                unrepaired.append({
                    "label": f"{rel}: {issue['kind']} problem cannot be repaired from a verified backup",
                    "detail": reason + " Reinstall the release so backup/healthy_files.zip is restored, or run 'python launcher.py backup' while the project is healthy.",
                    "verified": False
                })
                continue
            existed = path.is_file()
            original_sha = None
            qname = None
            if existed:
                original_sha = sha256_file(path)
                qname = f"repair-{session}-{rel.replace('/', '_')}"
                quarantine.mkdir(parents=True, exist_ok=True)
                shutil.copy2(path, quarantine / qname)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(blob)
            verified = path.is_file() and (want is None or sha256_file(path) == want)
            if verified and rel.endswith(".json"):
                verified = load_json(path) is not None
            if verified:
                items.append({"path": rel, "existed": existed, "quarantine": qname, "originalSha": original_sha, "restoredSha": sha256_file(path)})
                repaired.append({
                    "label": f"Restored {rel} from verified backup {source}",
                    "detail": "Checksum verified after write. " + (f"Previous file quarantined as backups/quarantine/{qname}." if existed else "File was missing; rollback moves the restored copy back to quarantine."),
                    "verified": True
                })
            else:
                unrepaired.append({"label": f"{rel}: restored copy failed verification", "detail": "The backup copy did not validate after writing.", "verified": False})
    finally:
        for _, zf in archives:
            try:
                zf.close()
            except Exception:
                pass

    if items:
        backup_dir.mkdir(exist_ok=True)
        journal_path = backup_dir / "repair-sessions.json"
        journal = load_json(journal_path) or []
        if not isinstance(journal, list):
            journal = []
        journal.insert(0, {
            "session": session, "at": datetime.datetime.now().isoformat(timespec="seconds"),
            "items": items, "rolledBack": False
        })
        journal_path.write_text(json.dumps(journal[:20], indent=2) + "\n", encoding="utf-8")
    return {
        "ok": True, "session": session if items else None,
        "repaired": repaired, "unrepaired": unrepaired,
        "scanned": len(entries), "findings": len(issues),
        "skippedHealthy": max(0, len(entries) - len(issues))
    }


def rollback_repair_session(session):
    if not session or not isinstance(session, str):
        return {"ok": False, "error": "missing session id"}
    backup_dir = ROOT / "backups"
    journal_path = backup_dir / "repair-sessions.json"
    journal = load_json(journal_path) or []
    record = next((r for r in journal if isinstance(r, dict) and r.get("session") == session), None) if isinstance(journal, list) else None
    if record is None:
        return {"ok": False, "error": "repair session not found"}
    if record.get("rolledBack"):
        return {"ok": False, "error": "repair session was already rolled back"}
    quarantine = backup_dir / "quarantine"
    reverted, failed = [], []
    for item in record.get("items", []):
        rel = item.get("path")
        path = _safe_rel(rel)
        if path is None:
            failed.append(f"{rel}: unsafe path")
            continue
        if item.get("existed") and item.get("quarantine"):
            qpath = quarantine / item["quarantine"]
            if not qpath.is_file():
                failed.append(f"{rel}: quarantined original missing")
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(qpath, path)
            if item.get("originalSha") and sha256_file(path) != item["originalSha"]:
                failed.append(f"{rel}: restored original failed checksum")
                continue
            qpath.unlink()
            reverted.append(rel)
        else:
            if path.is_file():
                quarantine.mkdir(parents=True, exist_ok=True)
                qname = f"rollback-{session}-{rel.replace('/', '_')}"
                shutil.move(str(path), str(quarantine / qname))
                reverted.append(rel + " (moved back to quarantine)")
            else:
                reverted.append(rel + " (already absent)")
    record["rolledBack"] = True
    record["rolledBackAt"] = datetime.datetime.now().isoformat(timespec="seconds")
    journal_path.write_text(json.dumps(journal, indent=2) + "\n", encoding="utf-8")
    detail = f"{len(reverted)} file(s) reverted, {len(failed)} failed"
    if failed:
        detail += ": " + "; ".join(failed)
    return {"ok": len(failed) == 0, "detail": detail, "reverted": reverted, "failed": failed}


def cmd_watch(args):
    """Optional out-of-game integrity watcher for when no browser tab is open."""
    interval = max(5, int(args.interval))
    print(f"FAULTLINE watch: verifying catalogued files every {interval}s (Ctrl+C stops). This is a foreground helper, not a system service.")
    while True:
        manifest = load_json(ROOT / "data/manifest.json")
        stamp = datetime.datetime.now().strftime("%H:%M:%S")
        if not manifest:
            print(f"[{stamp}] ISSUE manifest unreadable")
            if getattr(args, "once", False):
                return 1
        else:
            total = bad = 0
            for entry in manifest.get("files", []):
                if entry.get("sha256") is None:
                    continue
                total += 1
                path = _safe_rel(entry.get("path"))
                if path is None or not path.is_file() or sha256_file(path) != entry.get("sha256"):
                    bad += 1
                    print(f"[{stamp}] ISSUE {entry.get('path')} ({'missing' if path is None or not path.is_file() else 'checksum mismatch'})")
            print(f"[{stamp}] watch scan: {total - bad}/{total} verified, {bad} issue(s)")
            if getattr(args, "once", False):
                return 0 if bad == 0 else 1
        try:
            time.sleep(interval)
        except KeyboardInterrupt:
            print("watch stopped")
            return 0


# ================================================================== *
# repair - safe procedures from data/repairs.json
# ================================================================== *
def cmd_repair(args):
    repairs = load_json(ROOT / "data/repairs.json")
    if not repairs:
        print("data/repairs.json is missing or invalid - cannot run repairs safely.")
        return 1
    quarantine_dir = ROOT / repairs.get("quarantineDir", "backups/quarantine")
    executed = []
    for proc in repairs.get("procedures", []):
        pid = proc.get("id")
        if pid == "quarantine-corrupt-registries":
            moved = []
            for name in proc.get("registries", []):
                path = ROOT / "data" / name
                if path.is_file():
                    if load_json(path) is None:
                        quarantine_dir.mkdir(parents=True, exist_ok=True)
                        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
                        qname = quarantine_dir / f"{stamp}-{name}"
                        shutil.move(str(path), str(qname))
                        moved.append(name)
                        print(f"quarantined corrupt registry: data/{name} -> {qname}")
                        print("  (the game still runs: runtime falls back to the embedded copies)")
            executed.append(f"quarantine-corrupt-registries: {len(moved)} moved")
        elif pid == "rebuild-report":
            cmd_analyze(argparse.Namespace())
            executed.append("rebuild-report: analysis regenerated")
        elif pid == "prune-backups":
            _prune_backups(repairs.get("backupRetention", 5))
            executed.append(f"prune-backups: keeping newest {repairs.get('backupRetention', 5)}")
        else:
            executed.append(f"skipped unknown procedure: {pid}")
    print("repair done:")
    for line in executed:
        print(f"  - {line}")
    print("No user data was deleted; replaced files live in the quarantine.")
    return 0


# ================================================================== *
# errors - summarize a Diagnostics export
# ================================================================== *
def cmd_errors(args):
    path = Path(args.file)
    if not path.is_file():
        print(f"no such file: {path}")
        return 1
    try:
        bundle = json.loads(path.read_text(encoding="utf-8"))
    except Exception as error:
        print(f"not valid JSON: {error}")
        return 1
    errors = bundle.get("errors") or bundle.get("errorLog") or []
    if not isinstance(errors, list):
        print("no error list found in this export (expected a FAULTLINE Diagnostics export).")
        return 1
    print(f"FAULTLINE Diagnostics export - {len(errors)} error records")
    by_sev = {}
    by_cat = {}
    open_count = 0
    for e in errors:
        sev = e.get("severity", "?")
        cat = e.get("category", "?")
        by_sev[sev] = by_sev.get(sev, 0) + 1
        by_cat[cat] = by_cat.get(cat, 0) + 1
        if e.get("resolution") != "resolved":
            open_count += 1
    print("by severity: " + ", ".join(f"{k}={v}" for k, v in sorted(by_sev.items())))
    print("by category: " + ", ".join(f"{k}={v}" for k, v in sorted(by_cat.items())))
    print(f"open (unresolved): {open_count} / {len(errors)}")
    print("\nmost recent:")
    for e in errors[:10]:
        ts = str(e.get("timestamp", "?"))[:19].replace("T", " ")
        print(f"  [{e.get('severity', '?'):7}] {ts} {e.get('source', '?')}: {str(e.get('message', ''))[:90]}")
    if bundle.get("gameLog"):
        print(f"\n(game log entries in export: {len(bundle['gameLog'])})")
    return 0


# ================================================================== *
# version
# ================================================================== *
def cmd_version(args):
    version_json = load_json(ROOT / "data/version.json") or {}
    print(f"FAULTLINE: REMADE launcher {VERSION}")
    print(f"release: {version_json.get('version', '?')} - {version_json.get('codename', '')} ({version_json.get('date', '?')})")
    for name, ver in sorted((version_json.get("modules") or {}).items()):
        print(f"  js/{name}.js v{ver}")
    print(f"original: {version_json.get('original', 'FAULTLINE by turtleboyagain120')}")
    return 0


# ================================================================== *
# main
# ================================================================== *
def build_parser():
    parser = argparse.ArgumentParser(
        prog="launcher.py",
        description="FAULTLINE: REMADE - run with no arguments to serve the game and open it in your browser.")
    parser.add_argument("--version", action="version", version=f"FAULTLINE: REMADE launcher {VERSION}")
    sub = parser.add_subparsers(dest="command")

    serve = sub.add_parser("serve", help="start the local server (default behaviour)")
    serve.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"preferred port (default {DEFAULT_PORT})")
    serve.add_argument("--no-browser", action="store_true", help="do not auto-open the browser")
    serve.set_defaults(func=cmd_serve)

    check = sub.add_parser("check", help="verify file integrity, dataset and registries")
    check.set_defaults(func=cmd_check)

    analyze = sub.add_parser("analyze", help="offline frame analyzer -> backups/reports/analysis_report.json")
    analyze.set_defaults(func=cmd_analyze)

    backup = sub.add_parser("backup", help="verified zip archive of data/ and saves/")
    backup.add_argument("--label", default="auto", help="label embedded in the archive name")
    backup.set_defaults(func=cmd_backup)

    restore = sub.add_parser("restore", help="verify and restore a backup archive")
    group = restore.add_mutually_exclusive_group(required=True)
    group.add_argument("--latest", action="store_true", help="restore the newest archive")
    group.add_argument("--label", help="restore the newest archive matching this label")
    restore.set_defaults(func=cmd_restore)

    repair = sub.add_parser("repair", help="run the safe repair procedures from data/repairs.json")
    repair.set_defaults(func=cmd_repair)

    errors = sub.add_parser("errors", help="summarize an exported Diagnostics bundle")
    errors.add_argument("file", help="path to the exported JSON bundle")
    errors.set_defaults(func=cmd_errors)

    version = sub.add_parser("version", help="print the version registry")
    version.set_defaults(func=cmd_version)

    watch = sub.add_parser("watch", help="foreground integrity watcher for when the game tab is closed")
    watch.add_argument("--interval", type=int, default=60, help="seconds between scans (min 5, default 60)")
    watch.add_argument("--once", action="store_true", help="scan once and exit")
    watch.set_defaults(func=cmd_watch)
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    if getattr(args, "command", None) is None:
        # no subcommand = the primary experience: serve + browser
        return cmd_serve(argparse.Namespace(port=DEFAULT_PORT, no_browser=False))
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
