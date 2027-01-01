#!/usr/bin/env python3
"""Manifest / release-integrity tests: exactly 180 files, checksums, no
uncatalogued files, registry JSON validity, parity of code-dumped
registries vs data/*.json (when node is available), script-tag registry
verification, and embedded-CSV parity. Standard library only."""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import launcher  # noqa: E402

RUNTIME = ("backups", "saves", "__pycache__", "backup", "server", "Publish assets")
ROOT_LOCAL = (".gitignore", "SHA256SUMS.txt")
DATA_FILES = ["manifest.json", "dependencies.json", "settings-defaults.json", "modes.json",
              "errors.json", "repairs.json", "version.json", "tips.json", "balance.json"]


def on_disk_files():
    files = set()
    for path in ROOT.rglob("*"):
        if not path.is_file() or path.suffix == ".pyc":
            continue
        parts = path.relative_to(ROOT).parts
        rel_path = "/".join(parts)
        if parts[0] in RUNTIME or rel_path in ROOT_LOCAL:
            continue
        if len(parts) == 1 and parts[0].startswith("FAULTLINE_REMADE_") and parts[0].endswith("_release.zip"):
            continue
        files.add(rel_path)
    return files


def test_file_budget():
    disk = on_disk_files()
    assert len(disk) == 180, f"release must be exactly 180 files, found {len(disk)}:\n" + "\n".join(sorted(disk))
    manifest = json.loads((ROOT / "data/manifest.json").read_text())
    catalog = {e["path"] for e in manifest["files"]}
    assert catalog == disk, "catalog and disk disagree: " + str(catalog ^ disk)
    expected_groups = {
        "js": 25, "animation/frames": 15, "data": 9, "assets/textures": 9,
        "assets/audio": 2, "assets/audio/music": 22, "assets/audio/sfx": 17,
        "assets/models": 1, "assets/original-bundle": 46,
        "docs": 5, "tools": 8, "tests": 6, "vendor": 4,
    }
    counts = {}
    for rel in disk:
        counts[str(Path(rel).parent)] = counts.get(str(Path(rel).parent), 0) + 1
    for group, expected in expected_groups.items():
        assert counts.get(group, 0) == expected, f"{group}: {counts.get(group, 0)} files, expected {expected}"
    return "exactly 180 files on disk == catalog (25 js, 15 anim, 9 data, 9 tex, 41 audio = 2 root + 22 music + 17 sfx, 1 model, 46 original bundle, 5 docs, 8 tools, 6 tests, 4 vendor incl. playcanvas.min.js, 11 root incl. online.html + pc-requirements.html)"


def test_checksums():
    manifest = json.loads((ROOT / "data/manifest.json").read_text())
    bad = []
    dynamic = 0
    for entry in manifest["files"]:
        path = ROOT / entry["path"]
        if not path.is_file():
            bad.append(f"missing {entry['path']}")
        elif entry.get("sha256") is None:
            dynamic += 1  # the living test history is catalogued, not frozen
        elif launcher.sha256_file(path) != entry["sha256"]:
            bad.append(f"mismatch {entry['path']}")
    assert not bad, "checksum problems: " + ", ".join(bad)
    return f"sha256 verified for {len(manifest['files']) - dynamic}/{len(manifest['files'])} files (+{dynamic} dynamic)"


def test_registries():
    for name in DATA_FILES:
        data = json.loads((ROOT / "data" / name).read_text())
        assert isinstance(data, dict), f"data/{name} should be an object"
    errors = json.loads((ROOT / "data/errors.json").read_text())
    assert len(errors["fixed"]) >= 12, "historical error registry should carry the real defects"
    repairs = json.loads((ROOT / "data/repairs.json").read_text())
    assert {p["id"] for p in repairs["procedures"]} == {"quarantine-corrupt-registries", "rebuild-report", "prune-backups"}
    return "all 9 data registries are valid JSON with expected structure"


def test_registry_parity():
    """data/*.json must match what the running code dumps (node required)."""
    node = shutil.which("node")
    if not node:
        return "SKIPPED (node unavailable on this machine - registry parity is re-verified via launcher check paths)"
    # use the same dump as tools/build_manifest.py
    dump_script = (ROOT / "tools/build_manifest.py").read_text()
    m = re.search(r'NODE_DUMP = r"""(.*?)"""', dump_script, re.DOTALL)
    assert m, "NODE_DUMP not found in build_manifest.py"
    result = subprocess.run([node, "-e", m.group(1)], cwd=str(ROOT), capture_output=True, text=True, check=True)
    dumps = json.loads(result.stdout)

    def parity(name, key):
        disk = json.loads((ROOT / "data" / name).read_text())
        assert disk[key] == dumps[key], f"data/{name} drifted from the code dump"

    parity("settings-defaults.json", "settings")
    parity("modes.json", "modes")
    parity("tips.json", "tips")
    parity("balance.json", "balance")
    version = json.loads((ROOT / "data/version.json").read_text())
    assert version["modules"] == dumps["modules"], "version.json module list drifted"
    return "registries match the code dumps exactly (settings/modes/tips/balance/version)"


def test_dependencies():
    deps = json.loads((ROOT / "data/dependencies.json").read_text())
    entries = deps["entries"]
    assert {e["file"] for e in entries} == {"index.html", "index3d.html", "online.html"}
    for entry in entries:
        html = (ROOT / entry["file"]).read_text()
        for script in entry["scripts"]:
            assert f'src="{script}"' in html, f"{entry['file']} missing script {script}"
        in_html_js = set(re.findall(r'src="(js/[^"]+\.js)"', html))
        assert in_html_js == {s for s in entry["scripts"] if s.startswith("js/")}, f"{entry['file']} script set mismatch"
        in_html_vendor = set(re.findall(r'src="(vendor/[^"]+\.js)"', html))
        assert in_html_vendor == {s for s in entry["scripts"] if s.startswith("vendor/")}, f"{entry['file']} vendor script set mismatch"
    modules = [m["file"] for m in deps["modules"]]
    assert len(modules) == 25
    for module_file in modules:
        assert (ROOT / module_file).is_file()
    return "entry script tags verified against dependencies.json for both builds"


def test_embedded_parity():
    anim = (ROOT / "js/animation.js").read_text()
    embedded = json.loads(re.search(r"const EMBEDDED_CSV = (\{.*?\});\n", anim, re.DOTALL).group(1))
    assert len(embedded) == 10, "10 CSV files should be embedded"
    for rel, text in embedded.items():
        assert (ROOT / rel).read_text() == text, f"embedded copy drifted: {rel}"
    manifest = json.loads((ROOT / "data/manifest.json").read_text())
    resources = manifest["animation"]["resources"]
    assert len(resources) == 30
    assert sum(1 for r in resources if r["kind"] == "clip") == 25
    assert sum(1 for r in resources if r["kind"] == "sheet") == 5
    return "10 embedded CSVs byte-identical to disk; 30 animation resources registered (25 clips + 5 sheets)"


def run():
    results = [
        ("file budget", test_file_budget()),
        ("checksums", test_checksums()),
        ("registries", test_registries()),
        ("registry parity", test_registry_parity()),
        ("dependencies", test_dependencies()),
        ("embedded parity", test_embedded_parity()),
    ]
    return results


if __name__ == "__main__":
    for name, detail in run():
        print(f"[OK] {name}: {detail}")
    print("test_manifest: all passed")
