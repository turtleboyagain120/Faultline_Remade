#!/usr/bin/env python3
"""FAULTLINE: REMADE - test orchestrator.

Runs every test module in this folder and appends the outcome to
tests/history.json (the persistent test history TEST_REPORT.md is written
from). Exit code: 0 when everything passed, 1 when anything failed, 2
when a module could not run at all.

Usage: python3 tests/run_tests.py [--no-browser] [--only <module>]
"""
import argparse
import datetime
import importlib
import json
import platform
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = Path(__file__).resolve().parent
HISTORY = TESTS / "history.json"
MODULES = ["test_manifest", "test_animator", "test_launcher", "test_browser"]


def load_history():
    if HISTORY.is_file():
        try:
            return json.loads(HISTORY.read_text())
        except Exception:
            return []
    return []


def write_history(entry):
    history = load_history()
    history.append(entry)
    while len(history) > 40:
        history.pop(0)
    HISTORY.write_text(json.dumps(history, indent=2) + "\n")


def run_module(name, skip_browser):
    if skip_browser and name == "test_browser":
        return "skipped", ["browser tests skipped by --no-browser flag"], 0.0
    path = TESTS / (name + ".py")
    if not path.is_file():
        return "error", [f"module file missing: {path}"], 0.0
    started = time.time()
    proc = subprocess.run(
        [sys.executable, "-I", str(path)],
        cwd=str(ROOT), capture_output=True, text=True, timeout=900)
    took = time.time() - started
    output = (proc.stdout or "").strip()
    errors = (proc.stderr or "").strip()
    if proc.returncode != 0:
        return "failed", [line for line in (output + "\n" + errors).splitlines() if line][:40], took
    lines = [line for line in output.splitlines() if line]
    return "passed", lines, took


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-browser", action="store_true",
                        help="skip headless-browser verification (needs playwright)")
    parser.add_argument("--only", help="run a single module (e.g. test_launcher)")
    args = parser.parse_args()

    stamp = datetime.datetime.now().replace(microsecond=0).isoformat()
    entry = {
        "run": stamp,
        "python": sys.version.split()[0],
        "platform": platform.platform(),
        "modules": {},
        "summary": {}
    }

    modules = [args.only] if args.only else MODULES
    failed = 0
    for name in modules:
        status, lines, took = run_module(name, args.no_browser)
        entry["modules"][name] = {"status": status, "seconds": round(took, 1), "output": lines}
        icon = {"passed": "OK", "skipped": "SKIP", "failed": "FAIL", "error": "ERR"}[status]
        print(f"[{icon}] {name} ({took:.1f}s)")
        for line in lines:
            print(f"     {line}")
        if status in ("passed", "skipped"):
            entry["summary"][name] = status
        else:
            entry["summary"][name] = status
            failed += 1

    passed = sum(1 for s in entry["summary"].values() if s == "passed")
    skipped = sum(1 for s in entry["summary"].values() if s == "skipped")
    entry["result"] = "failed" if failed else ("partial" if skipped else "passed")
    entry["counts"] = {"passed": passed, "skipped": skipped, "failed": failed}

    write_history(entry)
    print("\nSUMMARY: {} passed, {} skipped, {} failed -> {}".format(
        passed, skipped, failed, entry["result"].upper()))
    print("history appended to tests/history.json")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
