/* FAULTLINE: REMADE 1.0.0 - custom.js
   ULTIMATE CUSTOM ROOF (2D build only).
   Unlocks when STORY MODE is complete (all 10 sessions) AND at least 5
   SPEEDRUN sessions are cleared. Works like a "custom night": every one of
   the 17 enemy roles gets its own level from 1 to 99, with common presets.
   A higher level makes that enemy faster, stronger, quicker to react, and
   makes it aim better, dodge more and show up more often. Level 1 makes it
   slow, weak and slow to react. A higher AVERAGE level also raises the
   NIGHT PRESSURE: more live enemies, faster spawns, extra spawn hints,
   smaller hearts and EVIL TWIN reinforcements at 75% / 50% / 25% HP. The
   numbers live in js/combat.js (customScale, customNight, customEscorts
   and the customLevels block in beginRun/makeEnemy).
   The mode runs as modeId "customRoof": js/modes.js supplies the rules and
   HUD meta, js/game.js re-rolls spawns by level and scales the EVIL TWIN,
   js/shell.js routes the menu button, the run clear and the Esc chain. */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const VERSION = "1.0.0";
  const $ = (id) => (typeof document !== "undefined" ? document.getElementById(id) : null);
  const MODE_ID = "customRoof";
  const MIN = 1;
  const MAX = 99;
  const DEFAULT_LEVEL = 20;
  const SPEEDRUN_GOAL = 5;
  const STORE_KEY = "customRoofLevels";

  const ROLE_ORDER = [
    "rusher", "suppressor", "guard", "sniper", "drone", "elite", "twin",
    "pyro", "cryo", "toxin", "arc", "bulwark", "medic", "jet", "bomber",
    "marksman", "juggernaut"
  ];
  const ROLE_TAG = {
    rusher: "FAST · MELEE", suppressor: "RIFLE BURST", guard: "SMG BURST", sniper: "LONG RANGE · 14 DMG",
    drone: "DIVES · EXPLODES", elite: "SHIELD 2 · 5-ROUND BURST", twin: "BOSS · FASTEST", pyro: "SHORT-RANGE FLAME",
    cryo: "CHILL · SLOW", toxin: "POISON", arc: "HEAVY BOLT", bulwark: "SHIELD 3", medic: "HEALS ALLIES",
    jet: "JET HOPS", bomber: "BOMBS", marksman: "CHARGED SHOT", juggernaut: "130 HP · SPIN-UP"
  };

  function presetLevels(base, over) {
    const out = {};
    for (const role of ROLE_ORDER) out[role] = over && over[role] !== undefined ? over[role] : base;
    return out;
  }

  /* Common presets, like the custom-night presets of a horror survival game. */
  const PRESETS = [
    { id: "calm", name: "CALM NIGHT", desc: "All 17 at level 1: slow, weak and slow to react.", levels: presetLevels(1) },
    { id: "warmup", name: "WARM-UP", desc: "All 17 at level 10: a light night.", levels: presetLevels(10) },
    { id: "troopers", name: "TROOPER TRIAL", desc: "Troopers and the EVIL TWIN at 40-60; the specials stay at 5.", levels: presetLevels(5, { rusher: 60, suppressor: 55, guard: 55, elite: 50, sniper: 45, twin: 40 }) },
    { id: "specials", name: "SPECIAL OPS", desc: "The ten special enemy types at 45 and the EVIL TWIN at 25; the troopers stay at 5.", levels: presetLevels(5, { pyro: 45, cryo: 45, toxin: 45, arc: 45, bulwark: 45, medic: 45, jet: 45, bomber: 45, marksman: 45, juggernaut: 45, twin: 25 }) },
    { id: "heavy", name: "HEAVY METAL", desc: "Shields, armor and bombs: BULWARK 65, JUGGERNAUT 60, ELITE 55, JET 45, BOMBER 45, ARC 40, EVIL TWIN 50; the rest stay at 5.", levels: presetLevels(5, { bulwark: 65, juggernaut: 60, elite: 55, twin: 50, jet: 45, bomber: 45, arc: 40 }) },
    { id: "nightmare", name: "NIGHTMARE", desc: "All 17 at level 70.", levels: presetLevels(70) },
    { id: "max", name: "MAX CHAOS · 99", desc: "All 17 at level 99: maximum night pressure and the hardest night in the game.", levels: presetLevels(99) }
  ];

  const ui = { open: false, bound: false, built: false, result: false, roles: [] };
  let levels = loadLevels();

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function f2(v) { return (Math.round(Number(v) * 100) / 100).toFixed(2); }

  function lv(value, fallback) {
    const n = Math.round(Number(value));
    if (!isFinite(n)) return fallback === undefined ? MIN : Math.max(MIN, Math.min(MAX, fallback));
    return Math.max(MIN, Math.min(MAX, n));
  }

  function defaultLevels() { return presetLevels(DEFAULT_LEVEL); }

  /* Missing roles fall back to `fallback` (1 for run rules, 20 for the editor). */
  function sanitizeLevels(src, fallback) {
    const base = fallback === undefined ? MIN : lv(fallback);
    const s = src && typeof src === "object" ? src : {};
    const out = {};
    for (const role of ROLE_ORDER) out[role] = lv(s[role] === undefined ? base : s[role], base);
    return out;
  }

  function loadLevels() {
    try {
      const raw = NS.engine && NS.engine.storageGet ? NS.engine.storageGet(STORE_KEY, null) : null;
      if (raw && typeof raw === "object") return sanitizeLevels(raw, DEFAULT_LEVEL);
    } catch (error) { /* storage off: use the default night */ }
    return defaultLevels();
  }

  function saveLevels() {
    try {
      if (NS.engine && NS.engine.storageSet) NS.engine.storageSet(STORE_KEY, sanitizeLevels(levels, DEFAULT_LEVEL));
    } catch (error) { /* private mode: the edit still lives in memory */ }
  }

  function unlocked() {
    if (!NS.profile || typeof NS.profile.isUnlocked !== "function") return true;
    return !!NS.profile.isUnlocked(MODE_ID);
  }

  /* Level -> play factors. One source of truth: NS.combat.customScale. */
  function scaleFor(level) {
    if (NS.combat && typeof NS.combat.customScale === "function") return NS.combat.customScale(level);
    return { level: lv(level), speed: 1, hp: 1, dmg: 1, fire: 1, burst: 1, charge: 1, react: 1, lead: 1, spread: 1, dodge: 1, shot: 1, heal: 1 };
  }

  function fxText(level) {
    const s = scaleFor(level);
    return `SPEED ×${f2(s.speed)} · HP ×${f2(s.hp)} · DMG ×${f2(s.dmg)} · FIRE ×${f2(s.fire)} · AIM ×${f2(s.lead)} · REACT ×${f2(s.react)} · DODGE ${Math.round(s.dodge * 100)}%`;
  }

  function summary() {
    let sum = 0, min = MAX, max = MIN, count = 0;
    for (const role of ROLE_ORDER) {
      if (levels[role] === undefined) continue;
      const v = levels[role];
      sum += v; count += 1;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (!count) return { count: 0, avg: MIN, min: MIN, max: MIN };
    return { count, avg: Math.round(sum / count), min, max };
  }
  function summaryText() {
    const s = summary();
    return `${s.count} ENEMIES · AVERAGE LEVEL ${s.avg} · LOWEST ${s.min} · HIGHEST ${s.max}`;
  }

  /* NIGHT PRESSURE plan for the current levels (single source: combat.js). */
  function nightPlan() {
    const p = NS.combat && NS.combat.customPressure ? NS.combat.customPressure(levels) : 0;
    const plan = NS.combat && NS.combat.customNight
      ? NS.combat.customNight(p)
      : { pressure: p, cap: 6, gap: 1.15, roleMax: 2, heavyMax: 1, heartHeal: 34 };
    plan.escorts = NS.combat && NS.combat.customEscorts ? NS.combat.customEscorts(levels.twin) : 0;
    return plan;
  }

  function nightPlanText(plan) {
    const pl = plan || nightPlan();
    const crowd = pl.roleMax > 2 ? ` · UP TO ${pl.roleMax} OF ONE ROLE / ${pl.heavyMax} HEAVY` : "";
    const escorts = pl.escorts ? `TWIN ESCORTS ${pl.escorts} x 3 WAVES` : "NO TWIN ESCORTS";
    return `NIGHT PRESSURE ${Math.round(pl.pressure * 100)}% · MAX ${pl.cap} ENEMIES ON SCREEN · SPAWN EVERY ${pl.gap.toFixed(2)}s${crowd} · HEART +${pl.heartHeal} HP · ${escorts}`;
  }

  /* Weighted spawn pick: every role except the boss has a weight equal to its
     level, so a level 99 enemy shows up about 99 times as often as a level 1
     enemy, and every enemy still has a chance to appear. */
  function rollHint(map) {
    const src = map && typeof map === "object" ? map : levels;
    const roles = [];
    let total = 0;
    for (const role of ROLE_ORDER) {
      if (role === "twin") continue;
      if (NS.combat && NS.combat.ROLES && !NS.combat.ROLES[role]) continue;
      const w = lv(src[role] === undefined ? MIN : src[role], MIN);
      roles.push(role);
      total += w;
    }
    if (!roles.length || total <= 0) return null;
    let pick = Math.random() * total;
    for (const role of roles) {
      pick -= lv(src[role] === undefined ? MIN : src[role], MIN);
      if (pick <= 0) return role;
    }
    return roles[roles.length - 1];
  }

  /* ---------------------------------------------------------------- *
   * Screen
   * ---------------------------------------------------------------- */
  function syncRow(role) {
    const v = levels[role];
    const row = typeof document !== "undefined" ? document.querySelector(`.custom-row[data-row="${role}"]`) : null;
    if (!row || v === undefined) return;
    const slider = row.querySelector(".custom-slider");
    if (slider && Number(slider.value) !== v) slider.value = String(v);
    const num = row.querySelector(".custom-num");
    if (num) {
      num.textContent = String(v);
      num.classList.toggle("hot", v >= 70);
      num.classList.toggle("low", v <= 5);
    }
    const fx = row.querySelector(".custom-fx");
    if (fx) fx.textContent = fxText(v);
  }

  function presetActive(id) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return false;
    for (const role of ROLE_ORDER) if (lv(p.levels[role], MIN) !== levels[role]) return false;
    return true;
  }

  function syncSummary() {
    const total = $("customTotal");
    if (total) total.textContent = summaryText();
    const presetsEl = $("customPresets");
    if (presetsEl) {
      presetsEl.querySelectorAll("[data-preset]").forEach((btn) => {
        btn.classList.toggle("active", presetActive(btn.getAttribute("data-preset")));
      });
    }
    const pressureEl = $("customPressure");
    if (pressureEl) pressureEl.textContent = nightPlanText();
    const best = $("customBest");
    if (best) {
      let rec = null;
      try { rec = NS.modes && NS.modes.records ? NS.modes.records(MODE_ID) : null; } catch (error) { rec = null; }
      if (rec && rec.plays > 0) best.textContent = `BEST SCORE ${Number(rec.best || 0).toLocaleString()} · NIGHTS PLAYED ${rec.plays} · BEAT THE EVIL TWIN TO CLEAR A NIGHT`;
      else best.textContent = "NO NIGHT PLAYED YET · BEAT THE EVIL TWIN TO CLEAR A NIGHT";
    }
  }

  function syncControls() {
    if (!ui.built) return;
    for (const role of ROLE_ORDER) syncRow(role);
    syncSummary();
  }

  function render() {
    const grid = $("customLevels");
    const presetsEl = $("customPresets");
    const tables = NS.combat && NS.combat.ROLES ? NS.combat.ROLES : null;
    if (!grid || !presetsEl || !tables) return;
    const roles = ROLE_ORDER.filter((r) => tables[r]);
    if (!ui.built) {
      presetsEl.innerHTML = PRESETS.map((p) => `<button type="button" class="custom-preset" data-preset="${esc(p.id)}" title="${esc(p.desc)}">${esc(p.name)}</button>`).join("");
      grid.innerHTML = roles.map((role) => {
        const r = tables[role];
        return `
        <div class="custom-row${r.boss ? " boss" : ""}" data-row="${esc(role)}" style="--gc:${esc(r.color || "#ffb347")}">
          <div class="custom-row-top">
            <span class="custom-name">${esc(role.toUpperCase())}</span>
            <span class="custom-tag">${esc(ROLE_TAG[role] || "ENEMY")}</span>
          </div>
          <div class="custom-row-ctl">
            <button type="button" class="custom-step" data-step="-1" data-role="${esc(role)}" aria-label="${esc(role)} level down">−</button>
            <input class="custom-slider" type="range" min="${MIN}" max="${MAX}" step="1" value="${levels[role]}" data-role="${esc(role)}" aria-label="${esc(role)} level">
            <button type="button" class="custom-step" data-step="1" data-role="${esc(role)}" aria-label="${esc(role)} level up">+</button>
            <span class="custom-num" data-num="${esc(role)}">${levels[role]}</span>
          </div>
          <div class="custom-fx" data-fx="${esc(role)}">${esc(fxText(levels[role]))}</div>
        </div>`;
      }).join("");
      ui.built = true;
      ui.roles = roles;
    }
    syncControls();
    ui.open = true;
  }

  function bindUi() {
    if (ui.bound) return;
    ui.bound = true;
    const grid = $("customLevels");
    if (grid) {
      grid.addEventListener("input", (ev) => {
        const t = ev.target;
        if (!t || !t.classList || !t.classList.contains("custom-slider")) return;
        setLevel(t.getAttribute("data-role"), t.value, true);
      });
      grid.addEventListener("click", (ev) => {
        const btn = ev.target && ev.target.closest ? ev.target.closest(".custom-step") : null;
        if (!btn) return;
        const role = btn.getAttribute("data-role");
        const step = Number(btn.getAttribute("data-step")) || 0;
        setLevel(role, (levels[role] === undefined ? MIN : levels[role]) + step, true);
      });
    }
    const presetsEl = $("customPresets");
    if (presetsEl) {
      presetsEl.addEventListener("click", (ev) => {
        const btn = ev.target && ev.target.closest ? ev.target.closest("[data-preset]") : null;
        if (btn) applyPreset(btn.getAttribute("data-preset"));
      });
    }
    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
    on("btnCustomMin", () => resetAll(MIN));
    on("btnCustomMax", () => resetAll(MAX));
    on("btnCustomClose", () => {
      close();
      if (NS.shell && NS.shell.enterMenu) NS.shell.enterMenu();
    });
    on("btnCustomStart", () => startNight());
    on("btnCustomAgain", () => { close(); startNight(); });
    on("btnCustomEdit", () => { close(); open(); });
    on("btnCustomMenu", () => {
      close();
      if (NS.shell && NS.shell.enterMenu) NS.shell.enterMenu();
    });
    /* the header of a result screen has no close button */
  }

  function setLevel(role, value, fromUi) {
    if (!(role in levels)) return;
    const v = lv(value, levels[role]);
    if (levels[role] === v) { if (fromUi) syncRow(role); return; }
    levels[role] = v;
    saveLevels();
    if (fromUi) { syncRow(role); syncSummary(); } else syncControls();
    return v;
  }

  function applyPreset(id) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return false;
    levels = sanitizeLevels(p.levels, MIN);
    saveLevels();
    syncControls();
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiClick");
    if (NS.diagnostics) NS.diagnostics.announce(`CUSTOM ROOF PRESET: ${p.name}`);
    return true;
  }

  function resetAll(value) {
    const v = lv(value, MIN);
    for (const role of ROLE_ORDER) levels[role] = v;
    saveLevels();
    syncControls();
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiClick");
    return v;
  }

  function open() {
    if (!unlocked()) {
      if (NS.audio && NS.audio.sfx) NS.audio.sfx("deny");
      return false;
    }
    bindUi();
    const scr = $("customRoofScreen");
    if (!scr) return false;
    if (NS.shell && typeof NS.shell.showScreen === "function") NS.shell.showScreen("customRoofScreen");
    else scr.classList.remove("hidden");
    render();
    if (NS.audio) {
      if (NS.audio.music) NS.audio.music("custom");
      if (NS.audio.sfx) NS.audio.sfx("uiClick");
    }
    return true;
  }

  function close() {
    for (const id of ["customRoofScreen", "customClearScreen"]) {
      const node = $(id);
      if (node) node.classList.add("hidden");
    }
    ui.open = false;
    ui.result = false;
  }

  function isOpen() {
    const scr = $("customRoofScreen");
    return !!(scr && !scr.classList.contains("hidden"));
  }

  function startNight() {
    if (!unlocked()) {
      if (NS.audio && NS.audio.sfx) NS.audio.sfx("deny");
      return false;
    }
    if (!NS.shell || typeof NS.shell.launchGame !== "function") return false;
    saveLevels();
    const sent = sanitizeLevels(levels, MIN);
    const line = summaryText();
    close();
    if (NS.diagnostics) NS.diagnostics.announce(`CUSTOM ROOF NIGHT START - ${line}`);
    NS.shell.launchGame({ modeId: MODE_ID, modeSettings: { levels: sent }, seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0 });
    return true;
  }

  /* Called by shell.onLoopClear when the EVIL TWIN falls in a custom night. */
  function onNightClear(stats) {
    const s = stats || {};
    /* the levels used by THIS run (not the editor state, which the player may
       have changed in another tab): rules.customLevels comes from the launch */
    const gs = NS.game && NS.game.state;
    const usedLevels = (gs && gs.rules && gs.rules.customLevels) || levels;
    if (NS.game && NS.game.stopRun) NS.game.stopRun();
    let res = null;
    if (NS.modes && NS.modes.reportResult) res = NS.modes.reportResult(MODE_ID, s);
    /* SECRET: every one of the 17 roles at level 99 -> open THE VAULT once */
    let secret = false;
    if (NS.vault && NS.vault.unlockFromNight) {
      try { secret = !!NS.vault.unlockFromNight(usedLevels); } catch (error) { secret = false; }
    }
    if (secret && NS.vault && NS.vault.showUnlock) {
      NS.vault.showUnlock(res, s);
    } else if (NS.shell && typeof NS.shell.showScreen === "function") {
      NS.shell.showScreen("customClearScreen");
    } else {
      const scr = $("customClearScreen");
      if (scr) scr.classList.remove("hidden");
    }
    const body = $("customClearStats");
    if (body) {
      const time = s.time || 0;
      const mins = Math.floor(time / 60), secs = Math.floor(time % 60);
      const sum = summary();
      const pressurePct = Math.round(nightPlan().pressure * 100);
      body.innerHTML = `
        <div>SCORE <span>${Math.round(s.score || 0).toLocaleString()}</span>${res && res.isNewBest ? ' <span class="newbest">NEW BEST</span>' : ""}</div>
        <div>KILLS <span>${s.kills || 0}</span> · WEAK SPOTS <span>${s.weakspots || 0}</span></div>
        <div>TIME <span>${mins}:${String(secs).padStart(2, "0")}</span> · AVERAGE LEVEL <span>${sum.avg}</span> · HIGHEST <span>${sum.max}</span> · PRESSURE <span>${pressurePct}%</span></div>`;
    }
    const note = $("customClearNote");
    if (note) note.textContent = "You beat the EVIL TWIN on your custom roof. Play the same night again or change the levels.";
    ui.result = true;
    ui.open = false;
    if (NS.audio) {
      /* secret unlock hands the reveal screen to the vault theme */
      if (NS.audio.music) NS.audio.music(secret ? "vault" : "custom");
      if (NS.audio.sfx) NS.audio.sfx("uiAccept");
    }
    if (NS.diagnostics) NS.diagnostics.announce(secret ? "CUSTOM NIGHT CLEARED - SECRET DLC UNLOCKED: THE VAULT" : "CUSTOM NIGHT CLEARED - EVIL TWIN DOWN");
    return res;
  }

  NS.custom = {
    version: VERSION,
    MODE_ID, MIN, MAX, DEFAULT_LEVEL, SPEEDRUN_GOAL, STORE_KEY, PRESETS, ROLE_ORDER,
    open, close, isOpen, render, start: startNight, onNightClear,
    levels: () => sanitizeLevels(levels, DEFAULT_LEVEL),
    setLevel, applyPreset, resetAll, presetActive, summary, summaryText, rollHint,
    nightPlan, nightPlanText, pressure: () => nightPlan().pressure,
    scaleFor, fxText, sanitizeLevels, unlocked,
    state: () => ui
  };
})();
