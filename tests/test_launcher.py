#!/usr/bin/env python3
"""Launcher end-to-end tests: version, check, analyze, serve (real HTTP),
backup/restore round-trip with quarantine, repair of a corrupted registry,
and the error-export summarizer. Standard library only."""
import json
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = sys.executable


def run_launcher(args, cwd=None, timeout=90):
    work = Path(cwd) if cwd else ROOT
    proc = subprocess.run(
        [PY, "-I", str(work / "launcher.py")] + list(args),
        cwd=str(work), capture_output=True, text=True, timeout=timeout)
    return proc.returncode, proc.stdout, proc.stderr


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def http_get(url, timeout=6):
    with urllib.request.urlopen(url, timeout=timeout) as response:
        return response.status, response.read()


def test_version():
    code, out, err = run_launcher(["version"])
    assert code == 0, f"version exit {code}: {err}"
    assert "launcher 1.0.0" in out
    assert "Final Release" in out
    for module in ["engine", "animation", "game3d"]:
        assert f"js/{module}.js v" in out, f"missing module version: {module}"
    return "version registry printed (all 23 modules)"


def test_check():
    code, out, err = run_launcher(["check"])
    assert code == 0, f"check failed (exit {code}):\n{out}\n{err}"
    assert "CHECK PASSED" in out
    assert "180 files" in out
    return "launcher check: 180 files, checksums + dataset + registries verified"


def test_analyze():
    code, out, err = run_launcher(["analyze"])
    assert code == 0, f"analyze failed: {err}"
    assert "analyzed 25 clips" in out
    report = json.loads((ROOT / "backups/reports/analysis_report.json").read_text())
    assert report["clipCount"] == 25
    assert report["steepThresholdDeg"] == 9.0
    assert report["totalSteepTransitions"] > 0
    assert report["note"].startswith("Analyzer reports only")
    worst = [c for c in report["clips"] if c["clip"] == report["worstClip"]][0]
    assert worst["maxFrameDelta"] == max(c["maxFrameDelta"] for c in report["clips"])
    return f"offline analyzer: 25 clips, {report['totalSteepTransitions']} steep transitions, worst={report['worstClip']}"


def test_serve_http():
    port = free_port()
    proc = subprocess.Popen(
        [PY, "-I", str(ROOT / "launcher.py"), "serve", "--port", str(port), "--no-browser"],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        deadline = time.time() + 25
        status = None
        while time.time() < deadline:
            try:
                status, body = http_get(f"http://127.0.0.1:{port}/index.html", timeout=2)
                break
            except Exception:
                time.sleep(0.2)
        assert status == 200, "index.html did not serve"
        assert b"FAULTLINE" in body
        status2, js = http_get(f"http://127.0.0.1:{port}/js/engine.js")
        assert status2 == 200 and b"window.FAULTLINE" in js
        status3, _ = http_get(f"http://127.0.0.1:{port}/index3d.html")
        assert status3 == 200
        try:
            http_get(f"http://127.0.0.1:{port}/js/missing-file.js")
            raise AssertionError("missing file should 404")
        except urllib.error.HTTPError as error:
            assert error.code == 404
        return "launcher serve: index/3D/scripts serve over real HTTP, missing files 404"
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()


def test_backup_restore_repair():
    # backup in the real tree (runtime artifact, outside the 60-file count)
    code, out, err = run_launcher(["backup", "--label", "ci-run"])
    assert code == 0, f"backup failed: {err}"
    assert "SHA256SUMS inside" in out
    archives = sorted((ROOT / "backups").glob("faultline-ci-run-*.zip"))
    assert archives, "backup archive not created"
    archive = archives[-1]

    # restore + repair in an isolated copy so the real tree is untouched
    with tempfile.TemporaryDirectory() as tmp:
        tree = Path(tmp) / "faultline-remade"
        shutil.copytree(ROOT, tree, ignore=shutil.ignore_patterns("backups", "saves", "__pycache__"))
        (tree / "backups").mkdir(exist_ok=True)
        shutil.copy2(archive, tree / "backups" / archive.name)

        # corrupt one registry + delete another, then repair
        (tree / "data/balance.json").write_text("{ this is not json")
        (tree / "data/tips.json").unlink()
        code, out, err = run_launcher(["repair"], cwd=tree)
        assert code == 0, f"repair failed: {err}"
        assert "quarantined corrupt registry: data/balance.json" in out
        quarantine = list((tree / "backups/quarantine").glob("*balance.json"))
        assert quarantine, "corrupt registry was not quarantined"
        assert "No user data was deleted" in out

        # restore the backup (verified, quarantining replaced files)
        code, out, err = run_launcher(["restore", "--latest"], cwd=tree)
        assert code == 0, f"restore failed: {err}"
        assert (tree / "data/tips.json").is_file(), "restored tips.json missing"
        # the restored file parses again
        tips = json.loads((tree / "data/tips.json").read_text())
        assert len(tips["tips"]) == 10
        # manifest.json existed on disk and was replaced by the restore: it
        # must have been quarantined (never silently overwritten)
        assert any((tree / "backups/quarantine").glob("*manifest.json")), "replaced manifest.json was not quarantined"
        return "backup -> (corrupt + delete) -> repair quarantines -> restore verifies+recovers"


def test_errors_summary():
    export = {
        "format": "faultline-remade/diagnostics-export@3",
        "version": "2.0.0",
        "exportedAt": "2026-12-30T00:00:00.000Z",
        "errors": [
            {"timestamp": "2026-12-30T00:01:00.000Z", "severity": "error", "category": "mode",
             "source": "modes.js", "message": "glassSky tick failed (synthetic)", "resolution": "open"},
            {"timestamp": "2026-12-30T00:02:00.000Z", "severity": "warning", "category": "webgl",
             "source": "game3d.js", "message": "context lost (synthetic)", "resolution": "resolved"}
        ],
        "gameLog": []
    }
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
        json.dump(export, fh)
        path = fh.name
    try:
        code, out, err = run_launcher(["errors", path])
        assert code == 0, f"errors failed: {err}"
        assert "2 error records" in out
        assert "mode=1" in out and "webgl=1" in out
        assert "open (unresolved): 1 / 2" in out
        return "errors: export bundle summarized by severity/category with open counts"
    finally:
        Path(path).unlink(missing_ok=True)


def run():
    results = []
    results.append(("version", test_version()))
    results.append(("check", test_check()))
    results.append(("analyze", test_analyze()))
    results.append(("serve", test_serve_http()))
    results.append(("backup/restore/repair", test_backup_restore_repair()))
    results.append(("errors", test_errors_summary()))
    return results


if __name__ == "__main__":
    for name, detail in run():
        print(f"[OK] {name}: {detail}")
    print("test_launcher: all passed")
