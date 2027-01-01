#!/usr/bin/env python3
"""Headless-browser verification of the shipped pages: loads index.html
and index3d.html through the launcher's own HTTP handler in real
Chromium, drives the menu -> run -> fire -> pause -> death -> retry ->
lab -> experiments flow, verifies the 3D build (WebGL init, runner,
arena, hitscan kills, records), and cross-checks the in-browser frame
analyzer against launcher.py's offline implementation.

Requires playwright + its chromium (dev/CI machines). Skips with a clear
message when unavailable - the rest of the suite still runs."""
import json
import socket
import sys
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import launcher  # noqa: E402

SHOTS = Path("/tmp/render")
SHOTS.mkdir(parents=True, exist_ok=True)


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def start_server():
    port = free_port()
    server = ThreadingHTTPServer(("127.0.0.1", port), launcher.GameHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def test_2d(page, offline_report):
    errors = []
    page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" and "404" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    page.goto("http://127.0.0.1:%d/index.html" % page._port, wait_until="domcontentloaded")
    page.evaluate("localStorage.setItem('fl3:sawIntro', 'true')")
    page.reload(wait_until="domcontentloaded")
    # every boot starts behind the audio-unlock gate
    page.wait_for_selector("#confirmBtn", state="visible", timeout=15000)
    page.click("#confirmBtn")
    page.wait_for_function("!document.getElementById('menuScreen').classList.contains('hidden')", timeout=20000)

    mods = page.evaluate("Object.keys(window.FAULTLINE)")
    for m in ["engine", "diagnostics", "audio", "animation", "world", "combat", "game", "ai", "modes", "ops",
              "speedrun", "profile", "shop", "story", "guide", "custom", "hud", "shell"]:
        assert m in mods, f"missing module {m}"
    assert page.evaluate("!document.getElementById('menuScreen').classList.contains('hidden')")
    lock = page.evaluate("({extras: FAULTLINE.profile.isUnlocked('extras'), custom: FAULTLINE.profile.isUnlocked('customRoof'), btnCustom: document.getElementById('btnCustom').classList.contains('locked'), btnExtras: document.getElementById('btnExtras').classList.contains('locked')})")
    assert lock["btnCustom"] == (not lock["custom"]) and lock["btnExtras"] == (not lock["extras"]), f"menu lock state mismatch: {lock}"
    page.screenshot(path=str(SHOTS / "browser_menu.png"))

    # run + aimed fire -> kill + score. Assisted combat keeps the aim
    # locked on the nearest enemy so the check is deterministic even when
    # strafing enemies dodge a static crosshair.
    page.click("#btnPlay")
    page.wait_for_timeout(400)
    assert page.evaluate("FAULTLINE.game.state.running")
    # mouse wheel cycles the 3 carried guns and wraps back
    wheel = page.evaluate("""(async () => {
      const p = FAULTLINE.game.player(); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const first = p.weapon;
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
      await sleep(160);
      const second = p.weapon;
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
      await sleep(160);
      return { first, second, back: p.weapon, owned: p.owned.length };
    })()""")
    assert wheel["owned"] >= 2 and wheel["second"] != wheel["first"] and wheel["back"] == wheel["first"], f"wheel switch failed: {wheel}"

    # HUD v2 (js/hud.js): visible, values match live state, no duplicate ids,
    # no overlap between the HUD blocks, contextual pieces hidden when absent
    hud = page.evaluate("""(() => {
      const $ = (id) => document.getElementById(id);
      const vis = (el) => !!el && !el.classList.contains('hidden') && el.getClientRects().length > 0;
      const box = (sel) => { const el = document.querySelector(sel); if (!vis(el)) return null; const r = el.getBoundingClientRect(); return { sel, l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      const blocks = ['.hud-tl', '.hud-tc', '.hud-tr', '.hud-bc', '#fpsReadout', '#speedRunHud'].map(box).filter(Boolean);
      const overlaps = [];
      for (let i = 0; i < blocks.length; i += 1) for (let j = i + 1; j < blocks.length; j += 1) {
        const a = blocks[i], b = blocks[j];
        if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) overlaps.push(a.sel + ' x ' + b.sel);
      }
      const g = FAULTLINE.game.state, p = FAULTLINE.game.player();
      const a = p.ammo[p.weapon] || {};
      const ids = ['hud','hpBar','hpValue','defenseRow','armorLabel','shieldBar','shieldValue','statusRow','loopText','modeLine','worldEventLine','bossHud','bossName','bossPct','bossBar','scoreText','comboText','weaponText','ammoText','reloadRow','reloadBar','powerBelt','meterHud','meterLabel','meterBar','meterText','styleBar','styleRank','fpsReadout','speedRunHud'];
      return {
        visible: vis($('hud')), hudClass: $('hud').className,
        missing: ids.filter((id) => document.querySelectorAll('#' + id).length !== 1),
        hpText: $('hpValue').textContent, hp: Math.round(p.hp), maxHp: Math.round(p.maxHp),
        hpWidth: $('hpBar').style.width, setWidth: $('hpBar').style.width,
        title: $('loopText').textContent, subHidden: $('modeLine').classList.contains('hidden'),
        score: $('scoreText').textContent, realScore: g.score,
        weapon: $('weaponText').textContent, ammo: $('ammoText').textContent,
        mag: a.mag, reserve: a.reserve, reloading: p.reloading > 0,
        defenseHidden: $('defenseRow').classList.contains('hidden'), armor: p.armor || 0, shieldHits: p.shieldHits || 0,
        beltHidden: $('powerBelt').classList.contains('hidden'), beltSlots: document.querySelectorAll('#powerBelt .pb-slot').length,
        meterHidden: $('meterHud').classList.contains('hidden'), bossHidden: $('bossHud').classList.contains('hidden'),
        alertHidden: $('worldEventLine').classList.contains('hidden'), fpsHidden: $('fpsReadout').classList.contains('hidden'),
        overlaps
      };
    })()""")
    assert hud["visible"] and "hud2d" in hud["hudClass"] and not hud["missing"], f"HUD v2 not mounted cleanly: {hud}"
    assert not hud["overlaps"], f"HUD blocks overlap: {hud['overlaps']}"
    assert hud["title"] == "LOOP 1" and hud["subHidden"], f"HUD campaign title wrong: {hud}"
    hp_now, hp_max = [int(x) for x in hud["hpText"].split("/")]
    assert hp_max == hud["maxHp"] and abs(hp_now - hud["hp"]) <= 1, f"HUD HP text does not match player: {hud}"
    assert hud["hpWidth"].endswith("%") and 0 <= float(hud["hpWidth"][:-1]) <= 100, f"HUD HP bar width invalid: {hud}"
    assert hud["score"].isdigit() and abs(int(hud["score"]) - hud["realScore"]) <= max(25, hud["realScore"] * 0.25), f"HUD score does not track state: {hud}"
    assert hud["weapon"] and hud["ammo"] == ("RLD" if hud["reloading"] else f"{hud['mag']}/{hud['reserve']}"), f"HUD weapon/ammo wrong: {hud}"
    assert hud["defenseHidden"] == (hud["armor"] == 0 and hud["shieldHits"] == 0), f"HUD defense row visibility wrong: {hud}"
    assert hud["beltHidden"] and hud["beltSlots"] == 0, f"HUD power belt should hide when empty: {hud}"
    assert hud["meterHidden"] and hud["bossHidden"] and hud["alertHidden"] and hud["fpsHidden"], f"HUD contextual pieces should start hidden: {hud}"
    page.keyboard.down("KeyD")
    page.wait_for_timeout(1400)
    page.keyboard.up("KeyD")
    page.wait_for_timeout(200)
    enemies = page.evaluate("FAULTLINE.combat.enemies().length")
    assert enemies > 0, "no enemies spawned to fight"
    page.mouse.move(640, 300)
    page.evaluate("FAULTLINE.game.state.assist = 3")
    page.mouse.down()
    page.wait_for_timeout(1100)
    page.mouse.up()
    stats = page.evaluate("({kills: FAULTLINE.game.state.kills, score: FAULTLINE.game.state.score})")
    assert stats["kills"] > 0 or stats["score"] > 0, "firing produced no kills/score"
    page.screenshot(path=str(SHOTS / "browser_gameplay.png"))

    # pause keeps session
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)
    assert page.evaluate("FAULTLINE.game.isPaused()")
    page.click("#btnResume")
    page.wait_for_timeout(250)
    assert not page.evaluate("FAULTLINE.game.isPaused()")

    # death -> records -> retry
    page.evaluate("FAULTLINE.game.player().invuln = 0; FAULTLINE.game.damagePlayer(999, 1)")
    page.wait_for_timeout(2200)
    assert page.evaluate("!document.getElementById('deathScreen').classList.contains('hidden')")
    rec = page.evaluate("FAULTLINE.engine.storageGet('records', null)")
    assert rec and rec["best"] > 0
    page.click("#btnRetry")
    page.wait_for_timeout(400)
    assert page.evaluate("FAULTLINE.game.state.running")
    page.keyboard.press("Escape")
    page.click("#btnQuitToMenu")
    page.wait_for_timeout(300)
    assert page.evaluate("document.getElementById('hud').classList.contains('hidden') && !FAULTLINE.hud.isVisible()"), "HUD stayed visible in the menu"

    # lab + analyzer parity vs the offline implementation
    page.click("#btnAnimLab")
    page.wait_for_timeout(1400)
    browser_report = page.evaluate("FAULTLINE.animation.report()")
    assert browser_report["clipCount"] == 25
    assert browser_report["totalSteepTransitions"] == offline_report["totalSteepTransitions"], \
        f"steep totals disagree: browser {browser_report['totalSteepTransitions']} vs offline {offline_report['totalSteepTransitions']}"
    offline_clips = {c["clip"]: c for c in offline_report["clips"]}
    for clip in browser_report["clips"]:
        other = offline_clips[clip["clip"]]
        assert clip["frames"] == other["frames"], f"{clip['clip']} frames disagree"
        assert clip["meanFrameDelta"] == other["meanFrameDelta"], f"{clip['clip']} mean disagrees"
        assert clip["maxFrameDelta"] == other["maxFrameDelta"], f"{clip['clip']} max disagrees"
        assert clip["steepFrames"] == other["steepFrames"], f"{clip['clip']} steep disagrees"
    page.click("#btnAnimLabClose")
    page.wait_for_timeout(300)

    # experiments: the lab needs the story; with the story complete it shows
    # 4 open experiments + 7 hidden extras (tiered clearance in profile.js)
    page.evaluate("""(() => {
      const P = FAULTLINE.profile;
      P._adopt({ xp: 3000, earnedXp: 3000, story: { done: 10, complete: true },
        runs: { regularBestLoop: 6, hardcoreSessions: 0, hardcoreComplete: false, storyCleared: 10, speedrunClears: 0 },
        shop: { owned: [], equipped: [] }, stats: {}, createdAt: Date.now() - 5000, updatedAt: Date.now() + 6000000 });
      P.refreshMenu();
    })()""")
    page.click("#btnExperiments")
    page.wait_for_timeout(250)
    assert page.evaluate("!document.getElementById('expDisclaimer').classList.contains('hidden')")
    page.click("#expAckButton")
    page.wait_for_timeout(250)
    cards = page.evaluate("document.querySelectorAll('.experiment-card').length")
    assert cards == page.evaluate("FAULTLINE.modes.list().length") and cards >= 11, f"experiment grid is stale: {cards} cards"
    hidden = page.evaluate("document.querySelectorAll('.experiment-card.locked').length")
    opened = page.evaluate("document.querySelectorAll('.experiment-card:not(.locked)').length")
    assert hidden == 7 and opened == 4, f"lab clearance mismatch: {opened} open, {hidden} hidden"
    assert page.evaluate("document.querySelector('.experiment-card.locked h4').textContent === 'HIDDEN EXPERIMENT' && !document.querySelector('.experiment-card.locked').textContent.includes('MIRROR MATCH')"), "a hidden experiment leaked its name"
    page.click(".experiment-card.locked")
    page.wait_for_timeout(200)
    assert page.evaluate("document.getElementById('expLaunchPanel').classList.contains('hidden')"), "a hidden experiment opened its launch panel"
    page.screenshot(path=str(SHOTS / "browser_experiments.png"))
    page.click(".experiment-card:nth-child(6)")
    page.click("#expLaunchStart")
    page.wait_for_timeout(1800)
    assert page.evaluate("FAULTLINE.game.state.modeId") == "glassSky"
    assert page.evaluate("FAULTLINE.game.storedCheckpoint()") is None, "lab run wrote a campaign checkpoint"
    labhud = page.evaluate("({hidden: document.getElementById('meterHud').classList.contains('hidden'), label: document.getElementById('meterLabel').textContent, title: document.getElementById('loopText').textContent, subHidden: document.getElementById('modeLine').classList.contains('hidden')})")
    assert not labhud["hidden"] and labhud["label"] == "GLASS" and labhud["title"] == "GLASS SKY" and labhud["subHidden"], f"lab HUD context wrong: {labhud}"

    assert not errors, "console errors: " + "; ".join(errors[:10])
    return ("2D flow verified: run/kills/score, pause+resume session, death+record+retry, "
            f"lab 25 clips, browser analyzer == offline analyzer on every clip ({browser_report['totalSteepTransitions']} steep), "
            f"{cards} experiment cards ({opened} open + {hidden} hidden), disclaimer flow, glassSky runs, "
            "lab isolation holds, wheel switch + lock states, HUD v2 values/no-overlap/context checks")


def test_3d(page):
    errors = []
    page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" and "404" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    page.goto("http://127.0.0.1:%d/index3d.html" % page._port, wait_until="domcontentloaded")
    page.wait_for_selector("#confirmBtn", state="visible", timeout=15000)
    page.click("#confirmBtn")
    page.wait_for_function("!document.getElementById('menuScreen').classList.contains('hidden') && document.getElementById('bootLoading').classList.contains('hidden') && document.getElementById('bootProgressText').textContent === 'ready'", timeout=20000)
    mods = page.evaluate("Object.keys(window.FAULTLINE)")
    for m in ["engine", "diagnostics", "audio", "glmath", "hero3d", "profile", "shop", "game3d", "fps3d", "ops"]:
        assert m in mods, f"missing 3D module {m}"
    assert page.evaluate("!!FAULTLINE.game3d.renderer && !FAULTLINE.game3d.renderer.lost"), "WebGL renderer failed"
    page.screenshot(path=str(SHOTS / "browser_3d_menu.png"))

    # runner at low res for software GL stability
    page.evaluate("FAULTLINE.engine.setSetting('resolutionScale', 0.5); FAULTLINE.game3d.resizeGL()")
    page.click("#btnRunner")
    page.wait_for_timeout(500)
    assert page.evaluate("FAULTLINE.game3d.state.running")
    page.keyboard.down("KeyD")
    page.wait_for_timeout(2200)
    page.keyboard.up("KeyD")
    runner = page.evaluate("({time: +FAULTLINE.game3d.state.time.toFixed(1), fps: FAULTLINE.engine.perf.fps})")
    assert runner["time"] > 0.5, "runner sim did not advance"
    page.screenshot(path=str(SHOTS / "browser_3d_runner.png"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)
    assert page.evaluate("FAULTLINE.game3d.state.paused")
    page.click("#btnPauseSettings")
    page.wait_for_timeout(300)
    rows = page.evaluate("document.getElementById('settingsBody3d').children.length")
    assert rows >= 10
    page.click("#btnSettingsClose3d")
    page.click("#btnQuitToMenu")
    page.wait_for_timeout(300)

    # skyway parkour: stage 1 run, finish gate -> clear overlay + records,
    # story-locked bonus stages, pause menu -> main menu
    page.click("#btnFps")
    page.wait_for_timeout(500)
    assert page.evaluate("FAULTLINE.fps3d.running")
    pk = page.evaluate("""({
      cards: document.querySelectorAll('#pkStages [data-pk-stage]').length,
      story: FAULTLINE.profile.state().story.complete,
      s0: FAULTLINE.fps3d.parkour.stageUnlocked(0),
      s4: FAULTLINE.fps3d.parkour.stageUnlocked(4),
      last: FAULTLINE.fps3d.parkour.lastUnlockedIndex()
    })""")
    assert pk["cards"] == 5 and pk["s0"], "parkour stage picker is broken"
    assert pk["s4"] == pk["story"] and pk["last"] == (4 if pk["story"] else 2), f"bonus stage lock mismatch: {pk}"
    page.keyboard.down("KeyW")
    page.wait_for_timeout(600)
    page.keyboard.up("KeyW")
    page.wait_for_timeout(200)
    moved = page.evaluate("({t: +FAULTLINE.fps3d.state.stageTime.toFixed(2), z: +FAULTLINE.fps3d.state.pos[2].toFixed(1)})")
    assert moved["t"] > 0.2 and moved["z"] < -5, f"parkour sim did not advance: {moved}"
    page.screenshot(path=str(SHOTS / "browser_3d_parkour.png"))
    page.evaluate("FAULTLINE.fps3d.parkour.teleport(0, 116, -1350)")  # ROOFTOP RUN finish gate
    page.wait_for_timeout(500)
    clear = page.evaluate("({cleared: !!FAULTLINE.fps3d.state.cleared, phase: FAULTLINE.fps3d.state.phase, overlay: !document.getElementById('parkourClear').classList.contains('hidden'), title: document.getElementById('parkourClearTitle').textContent})")
    assert clear["cleared"] and clear["phase"] == "clear" and clear["overlay"], f"stage clear failed: {clear}"
    rec = page.evaluate("FAULTLINE.engine.storageGet('records3d', null)")
    assert rec and "parkour" in rec and "rooftop" in rec["parkour"]["times"], "parkour records were not written"
    page.click("#btnParkourMenu")
    page.wait_for_timeout(300)
    assert page.evaluate("FAULTLINE.game3d.state.mode === 'menu' && !FAULTLINE.fps3d.running && !document.getElementById('menuScreen').classList.contains('hidden')")
    assert not errors, "3D console errors: " + "; ".join(errors[:10])
    return (f"3D build verified: WebGL renderer, runner advanced {runner['time']}s at {runner['fps']}fps (software GL), "
            f"settings panel ({rows} rows), parkour stage 1 ran + cleared ({clear['title']}) with records + "
            f"story-locked bonus stages ({pk['last'] + 1}/5 open), menu return")


def run():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return [("browser", "SKIPPED (playwright not installed on this machine)")]
    offline_report, _c, _n, _s, _e = launcher.analyze_dataset()
    server, port = start_server()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--enable-unsafe-swiftshader"])
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page._port = port
            results = [
                ("browser 2D", test_2d(page, offline_report)),
                ("browser 3D", test_3d(page)),
            ]
            browser.close()
        return results
    finally:
        server.shutdown()


if __name__ == "__main__":
    for name, detail in run():
        print(f"[{'SKIP' if detail.startswith('SKIPPED') else 'OK'}] {name}: {detail}")
    print("test_browser: done")
