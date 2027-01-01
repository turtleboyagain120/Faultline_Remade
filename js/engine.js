/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - engine.js
   Boot shell foundation: module registry verification, loading screen,
   settings store (schema-validated, persisted, live-applied), input
   (keyboard + mouse + touch + gamepad, rebindable keymap), performance
   governor (frame limiter, clamped timestep, FPS meter) and storage
   helpers (settings / records / recovery checkpoints).
   Exposed as window.FAULTLINE.engine. Modules register on window.FAULTLINE.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const VERSION = "1.0.0";
  const STORAGE_PREFIX = "fl3:";

  /* ================================================================== *
   * Small utilities
   * ================================================================== */
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function storageGet(key, fallback) {
    try {
      const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    } catch (error) {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
      return true;
    } catch (error) {
      if (NS.diagnostics) {
        NS.diagnostics.recordError({
          severity: "warning",
          category: "storage",
          source: "engine.js",
          message: "localStorage write failed",
          detail: String(error)
        });
      }
      return false;
    }
  }

  function storageRemove(key) {
    try {
      window.localStorage.removeItem(STORAGE_PREFIX + key);
    } catch (error) { /* sandboxed or full storage - ignore */ }
  }

  /* ================================================================== *
   * Settings schema (mirrors data/settings-defaults.json)
   * scope: "2d"  - only in the 2D build's settings UI
   *        "3d"  - only in the 3D build's settings UI
   *        "both"- everywhere
   * ================================================================== */
  const SETTINGS_SCHEMA = [
    { tab: "GAMEPLAY", key: "movementAssist", type: "bool", def: false, label: "MOVEMENT ASSIST",
      desc: "Forgiving ledge grabs, coyote time and gentler landings. Recommended for controllers." },
    { tab: "GAMEPLAY", key: "checkpointSaves", type: "bool", def: true, label: "CHECKPOINT SAVES",
      desc: "Autosave each run at checkpoints so RESTORE RUN can resume a seeded run later." },
    { tab: "GAMEPLAY", key: "stickResponse", type: "enum", def: "linear", options: ["soft", "linear", "sharp"], scope: "both",
      label: "STICK RESPONSE", desc: "Analog response curve for the gamepad left stick." },
    { tab: "GAMEPLAY", key: "tacticAi", type: "bool", def: true, scope: "2d",
      label: "TACTIC AI (LEAD + DODGE)", desc: "Enemies lead their shots toward your momentum and sidestep incoming fire. Turn off for slower, straight-shooting enemies." },
    { tab: "GAMEPLAY", key: "aiControl", type: "bool", def: false, scope: "2d",
      label: "AI MODE (THIS SESSION ONLY)", desc: "An autopilot reads the live game state and plays the run: navigation, combat, pickups, dodging and recovery. Session only - it never saves and resets to human play on reload. Toggle with the AI MODE button, F4, or the pause menu." },
    { tab: "GAMEPLAY", key: "aiDifficulty", type: "enum", def: "normal", options: ["easy", "normal", "hard"], scope: "2d",
      label: "AI SKILL", desc: "Reaction time and aggressiveness of the autopilot. Does not change enemy difficulty." },
    { tab: "GAMEPLAY", key: "dynamicEvents", type: "bool", def: true, scope: "2d",
      label: "DYNAMIC ENVIRONMENT EVENTS", desc: "Weather and city events change during a run: clear skies, acid rain, fog banks and ion storms with wind and lightning." },
    { tab: "GAMEPLAY", key: "adaptiveAI", type: "bool", def: true, scope: "2d",
      label: "ADAPTIVE ENEMY INTELLIGENCE", desc: "Enemies gradually counter your repeated tactics (camping, spraying, sliding, staying airborne) within fair limits." },
    { tab: "GAMEPLAY", key: "touchControls", type: "enum", def: "auto", options: ["auto", "on", "off"], scope: "2d",
      label: "TOUCH CONTROLS", desc: "AUTO shows the on-screen pad on phones and tablets. ON forces the pad on (also with a mouse or keyboard). OFF hides it." },

    { tab: "GRAPHICS", key: "quality", type: "enum", def: "high", options: ["low", "medium", "high", "ultra", "brokepc"], scope: "both",
      label: "QUALITY PRESET", desc: "LOW, MEDIUM, HIGH, ULTRA or BROKE PC MODE. Each really changes resolution, particles, glow, color grading, dynamic lights, film grain, weather detail, draw distance and 3D geometry detail." },
    { tab: "GRAPHICS", key: "resolutionScale", type: "range", def: 1.0, min: 0.5, max: 1.25, step: 0.05, scope: "both",
      label: "RESOLUTION SCALE", desc: "Internal render scale. Lower it if frame time climbs." },
    { tab: "GRAPHICS", key: "dynamicLights", type: "bool", def: true, scope: "2d",
      label: "DYNAMIC LIGHTING", desc: "Muzzle flashes, explosions, pickups, lightning and the hero core light the scene on an additive light pass." },
    { tab: "GRAPHICS", key: "colorGrading", type: "bool", def: true, scope: "2d",
      label: "COLOR GRADING + BLOOM", desc: "Filmic contrast grade, vignette and soft neon bloom overlay." },
    { tab: "GRAPHICS", key: "filmGrain", type: "bool", def: true, scope: "2d",
      label: "ATMOSPHERIC GRAIN", desc: "Subtle animated film grain and drifting atmospheric dust." },
    { tab: "GRAPHICS", key: "frameLimit", type: "enum", def: 0, options: [0, 30, 60, 80, 120, 144], scope: "both",
      label: "FRAME LIMIT (30-144)", desc: "Smooth adjustable cap from 30 to 144 FPS. 0 = uncapped; pick the rate your display holds steadily." },
    { tab: "GRAPHICS", key: "adaptiveEffects", type: "bool", def: true, scope: "both",
      label: "AUTOMATIC PERFORMANCE ASSISTANCE", desc: "Monitors frame rate and lowers effects, then dynamic resolution, then the quality preset (down to BROKE PC MODE) when frames stay slow. Turn off to lock your chosen preset and resolution." },
    { tab: "GRAPHICS", key: "particleDensity", type: "range", def: 1.0, min: 0.3, max: 1.5, step: 0.1, scope: "both",
      label: "PARTICLE DENSITY", desc: "Multiplier on sparks, blood droplets and debris counts." },
    { tab: "GRAPHICS", key: "bloodPersistence", type: "enum", def: "standard", options: ["brief", "standard", "extended"], scope: "2d",
      label: "BLOOD PERSISTENCE", desc: "How long crimson splats stay on the rooftops." },
    { tab: "GRAPHICS", key: "bloodMode", type: "enum", def: "16+", options: ["13+", "16+", "18+"], scope: "both",
      label: "BLOOD REALISM (13+ / 16+ / 18+)", desc: "13+ uses small stylized arc splats, 16+ uses medium realistic splatters, 18+ uses large heavy splatter textures. 18+ is the last option, for adults only, and needs three YES clicks. New splat textures render in 2D." },
    { tab: "ACCESSIBILITY", key: "reduceMotion", type: "bool", def: false, scope: "both",
      label: "REDUCE MOTION", desc: "Disables screen shake, parallax drift and UI transitions." },
    { tab: "ACCESSIBILITY", key: "comfortFx", type: "bool", def: false, scope: "2d",
      label: "COMFORT FX", desc: "Softens flashes, hit-stop and camera punch." },
    { tab: "ACCESSIBILITY", key: "reticleSize", type: "enum", def: "medium", options: ["small", "medium", "large"], scope: "2d",
      label: "RETICLE SIZE", desc: "Aim reticle scale." },
    { tab: "ACCESSIBILITY", key: "uiScale", type: "range", def: 1.0, min: 0.75, max: 1.5, step: 0.05, scope: "both",
      label: "UI SCALE", desc: "Interface text and control scale. Applies live to menus and HUD." },
    { tab: "ACCESSIBILITY", key: "readableText", type: "bool", def: false, scope: "both",
      label: "READABLE TEXT", desc: "Larger, higher-contrast interface text with more line spacing." },
    { tab: "ACCESSIBILITY", key: "highContrast", type: "bool", def: false, scope: "both",
      label: "HIGH CONTRAST UI", desc: "Stronger borders and brighter labels on menus and HUD." },
    { tab: "ACCESSIBILITY", key: "colorblindMode", type: "enum", def: "off", options: ["off", "deuteranopia", "protanopia", "tritanopia"], scope: "both",
      label: "COLOR FILTER", desc: "Applies a color-vision correction filter to the whole game view." },
    { tab: "ACCESSIBILITY", key: "shakeScale", type: "range", def: 1.0, min: 0, max: 1.5, step: 0.1, scope: "2d",
      label: "CAMERA SHAKE", desc: "Multiplier for screen shake from firing, hits and explosions. 0 disables it." },

    { tab: "AUDIO", key: "masterVolume", type: "range", def: 0.8, min: 0, max: 1, step: 0.05, scope: "both",
      label: "MASTER VOLUME", desc: "Music and effects level. The real CC0 theme plays alongside live synthesized sound." },
    { tab: "AUDIO", key: "musicVolume", type: "range", def: 0.7, min: 0, max: 1, step: 0.05, scope: "both",
      label: "MUSIC VOLUME", desc: "Level of the background music: the real CC0 theme with a synthesized fallback if it cannot load." },
    { tab: "AUDIO", key: "sfxVolume", type: "range", def: 0.85, min: 0, max: 1, step: 0.05, scope: "both",
      label: "SFX VOLUME", desc: "Level of weapons, impacts and interface sounds." },
    { tab: "AUDIO", key: "ambienceVolume", type: "range", def: 0.5, min: 0, max: 1, step: 0.05, scope: "both",
      label: "AMBIENCE VOLUME", desc: "Level of the weather and city ambience bed (rain, wind, storm drone)." },
    { tab: "AUDIO", key: "muted", type: "bool", def: false, scope: "both",
      label: "MUTE", desc: "Silence all output. M toggles it anywhere." },

    { tab: "CONTROLS", key: "mouseSensitivity", type: "range", def: 1.0, min: 0.4, max: 2.0, step: 0.1, scope: "both",
      label: "MOUSE SENSITIVITY", desc: "Aim smoothing scale for mouse play (and camera look speed in 3D parkour)." },
    { tab: "CONTROLS", key: "invertLookY", type: "bool", def: false, scope: "3d",
      label: "INVERT LOOK Y", desc: "Flip vertical look in the 3D build." },
    { tab: "CONTROLS", key: "fov", type: "range", def: 78, min: 50, max: 110, step: 1, scope: "3d",
      label: "FIELD OF VIEW", desc: "3D camera field of view in degrees." },
    { tab: "CONTROLS", key: "cameraMode", type: "enum", def: "side", options: ["side", "chase"], scope: "3d",
      label: "RUNNER CAMERA", desc: "Side view or behind-the-shoulder chase cam in the 3D runner." },

    { tab: "DEBUG", key: "perfOverlay", type: "bool", def: false, scope: "both",
      label: "PERFORMANCE MONITOR", desc: "Optional live overlay with FPS, frame time, memory, entity counts and scan cost. F3 toggles it." },
    { tab: "DEBUG", key: "devOverlay", type: "bool", def: false, scope: "both",
      label: "DEVELOPER DIAGNOSTICS OVERLAY", desc: "Advanced technical overlay: game state, entities, loaded modules/assets, collision data and runtime errors. F5 toggles it." },
    { tab: "DEBUG", key: "collisionDebug", type: "bool", def: false, scope: "2d",
      label: "COLLISION DIAGNOSTICS", desc: "Draws collision boxes for platforms, props, the player, enemies and bullets, and flags collision anomalies." },
    { tab: "DEBUG", key: "diagInterval", type: "enum", def: 30, options: [0, 15, 30, 60, 300], scope: "both",
      label: "AUTO FILE SCAN INTERVAL", desc: "Seconds between automatic integrity scans while the game runs (0 = manual scan only). The scan skips hidden tabs and never overlaps itself." },

    { tab: "DATA", key: "_exportSave", type: "action", scope: "both",
      label: "EXPORT SAVE DATA", desc: "Download settings, records and the run checkpoint as one JSON bundle." },
    { tab: "DATA", key: "_importSave", type: "action", scope: "both",
      label: "IMPORT SAVE DATA", desc: "Restore a previously exported bundle. Current data is validated first." },
    { tab: "DATA", key: "_clearRecords", type: "action", scope: "both",
      label: "CLEAR RECORDS", desc: "Erase best scores (campaign + all lab modes). Settings stay untouched." },
    { tab: "DATA", key: "shareData", type: "bool", def: true, scope: "both",
      label: "SHARE PERFORMANCE DATA", desc: "Send anonymous frame timing, errors and gameplay events to Glitchless. Off stops all collection at once." }
  ];

  const QUALITY_ORDER = ["brokepc", "low", "medium", "high", "ultra"];
  const QUALITY_PRESETS = {
    brokepc:  { resolutionScale: 0.5,  particleDensity: 0.25, adaptiveEffects: true,  lights: 0, grain: false, bloom: false },
    low:      { resolutionScale: 0.75, particleDensity: 0.5,  adaptiveEffects: true,  lights: 0, grain: false, bloom: false },
    medium:   { resolutionScale: 0.9,  particleDensity: 0.8,  adaptiveEffects: true,  lights: 1, grain: false, bloom: true },
    high:     { resolutionScale: 1.0,  particleDensity: 1.0,  adaptiveEffects: true,  lights: 2, grain: true,  bloom: true },
    ultra:    { resolutionScale: 1.15, particleDensity: 1.3,  adaptiveEffects: true,  lights: 3, grain: true,  bloom: true }
  };
  /* Draw distance, LOD and weather factors used by the 2D and 3D renderers. */
  const QUALITY_FLAGS = {
    brokepc:  { view: 1250, lod: 0.45, weather: 0.2,  skyline: 1, stars: 0.3,  rain: 0.35 },
    low:      { view: 1750, lod: 0.7,  weather: 0.65, skyline: 2, stars: 0.65, rain: 0.7 },
    medium:   { view: 2050, lod: 0.85, weather: 0.85, skyline: 3, stars: 0.85, rain: 0.85 },
    high:     { view: 2380, lod: 1.0,  weather: 1.0,  skyline: 4, stars: 1.0,  rain: 1.0 },
    ultra:    { view: 2650, lod: 1.15, weather: 1.1,  skyline: 4, stars: 1.0,  rain: 1.15 }
  };
  const QUALITY_LABELS = { brokepc: "BROKE PC MODE", low: "LOW", medium: "MEDIUM", high: "HIGH", ultra: "ULTRA" };
  function qualityDisplay(name) { return QUALITY_LABELS[name] || String(name || "high").toUpperCase(); }
  function qualityFlags() { return QUALITY_FLAGS[settings.quality] || QUALITY_FLAGS.high; }

  /* Default key bindings: action -> default key code.
     Weapon switching in 2D is on the mouse wheel (up = next gun, down = the
     gun before it), so there is no key binding for it. The AI autopilot
     still drives the virtual "cycle" action (see AI_ACTIONS). */
  const DEFAULT_KEYMAP = {
    left: "KeyA", right: "KeyD", up: "KeyW", down: "KeyS",
    jump: "Space", slide: "KeyS", dash: "ShiftLeft",
    fire: "Mouse0", shotgun: "Mouse2", reload: "KeyR",
    /* power-up belt: 1 / 2 select a held power-up, HOLD V drops the selected one */
    power1: "Digit1", power2: "Digit2", dropPower: "KeyV",
    assist: "KeyE", push: "KeyC", grab: "KeyG",
    /* parity with the 3D build: F = punch, Ctrl/X = crouch, T = flashlight */
    punch: "KeyF", crouch: "ControlLeft", flashlight: "KeyT",
    pause: "Escape", mute: "KeyM", debug: "F3", aiToggle: "F4", devToggle: "F5"
  };
  const KEYMAP_LABELS = {
    left: "RUN LEFT", right: "RUN RIGHT", jump: "JUMP / DOUBLE JUMP", slide: "SLIDE",
    dash: "DASH", fire: "FIRE", shotgun: "SHOTGUN QUICK-SWITCH (RIGHT-CLICK)", reload: "RELOAD",
    power1: "POWER-UP SLOT 1 (KEY 1)", power2: "POWER-UP SLOT 2 (KEY 2)", dropPower: "DROP SELECTED POWER-UP (HOLD V)",
    assist: "TAKEDOWN / GRAB DROP / ASSISTED BURST", push: "PUSH ATTACK", grab: "GRAB RAGDOLL SHIELD",
    punch: "PUNCH (F)", crouch: "CROUCH (CTRL OR X)", flashlight: "FLASHLIGHT (T)",
    pause: "PAUSE", mute: "MUTE", debug: "PERFORMANCE MONITOR", aiToggle: "AI CONTROL ON/OFF", devToggle: "DEVELOPER OVERLAY"
  };

  const DEFAULT_SETTINGS = {};
  for (const row of SETTINGS_SCHEMA) {
    if (row.type !== "action") DEFAULT_SETTINGS[row.key] = row.def;
  }

  /* ================================================================== *
   * Settings state
   * ================================================================== */
  const settings = Object.assign({}, DEFAULT_SETTINGS);
  settings.keymap = Object.assign({}, DEFAULT_KEYMAP);

  /* 18+ blood is session-only until the player confirms three times in the
     adult gate. It is never loaded as 18+ from storage without that gate. */
  let adultBloodAccepted = false;
  let adultGateEl = null;
  let adultGateStep = 0;
  let adultGateOnConfirm = null;
  let adultGateOnCancel = null;
  let adultGateKeyHandler = null;

  function validateSettingValue(row, value) {
    if (row.type === "bool") return typeof value === "boolean" ? value : row.def;
    if (row.type === "enum") return row.options.indexOf(value) >= 0 ? value : row.def;
    if (row.type === "range") {
      const num = Number(value);
      if (!Number.isFinite(num)) return row.def;
      const min = row.min === undefined ? 0 : row.min;
      const max = row.max === undefined ? 1 : row.max;
      return clamp(num, min, max);
    }
    return row.def;
  }

  function loadSettings() {
    const stored = storageGet("settings", null);
    const merged = Object.assign({}, DEFAULT_SETTINGS);
    if (stored && typeof stored === "object") {
      if (stored.quality === "balanced") stored.quality = "medium"; /* old preset name */
      for (const row of SETTINGS_SCHEMA) {
        if (row.type === "action") continue;
        if (Object.prototype.hasOwnProperty.call(stored, row.key)) {
          merged[row.key] = validateSettingValue(row, stored[row.key]);
        }
      }
      if (stored.keymap && typeof stored.keymap === "object") {
        const km = Object.assign({}, DEFAULT_KEYMAP);
        for (const action of Object.keys(DEFAULT_KEYMAP)) {
          const code = stored.keymap[action];
          if (typeof code === "string" && /^[A-Za-z0-9]+$/.test(code) && code.length <= 12) {
            km[action] = code;
          }
        }
        /* old bindings put SHOTGUN on F. F is PUNCH now (as in 3D), so move
           an unmigrated SHOTGUN binding to right-click and free F for the punch. */
        if (!stored.keymap.punch && stored.keymap.shotgun === "KeyF") {
          km.shotgun = "Mouse2";
          km.punch = "KeyF";
        }
        /* V is now HOLD TO DROP the selected power-up. An old SHOTGUN-on-V
           binding moves to right-click (the 2D quick-shotgun key). */
        if (stored.keymap.shotgun === "KeyV") {
          km.shotgun = "Mouse2";
          if (!stored.keymap.dropPower) km.dropPower = "KeyV";
        }
        merged.keymap = km;
      }
    }
    /* 18+ blood needs the adult gate again on every page load. */
    let adultStored = false;
    if (merged.bloodMode === "18+" && !adultBloodAccepted) { merged.bloodMode = "16+"; adultStored = true; }
    Object.assign(settings, merged);
    settings.keymap = merged.keymap || Object.assign({}, DEFAULT_KEYMAP);
    /* AI mode is session-only by design: a reload always returns to human play. */
    settings.aiControl = false;
    if (adultStored) persistSettings();
    return settings;
  }

  function persistSettings() {
    /* aiControl is never written to storage so a restart always resets to human play. */
    const saved = Object.assign({}, settings, { aiControl: false });
    storageSet("settings", saved);
    /* last-known-good snapshot used by the save validator and Quick Repair */
    storageSet("settingsBackup", saved);
  }

  function setSetting(key, value, options) {
    const row = SETTINGS_SCHEMA.find((r) => r.key === key);
    if (!row || row.type === "action") return false;
    const validated = validateSettingValue(row, value);
    if (key === "bloodMode" && validated === "18+" && !adultBloodAccepted) return false;
    if (key === "quality") {
      const changed = settings.quality !== validated;
      applyQualityPreset(validated, { quiet: true });
      if (changed && !(options && options.silent)) announceSetting(row, validated);
      return true;
    }
    const changed = settings[key] !== validated;
    if (key === "resolutionScale") {
      /* A manual resolution choice becomes the new base: drop automatic scaling. */
      perf.dynamicRes = 1;
      perf.lowChecks = 0;
      perf.highChecks = 0;
    }
    if (key === "adaptiveEffects") {
      perf.dynamicRes = 1;
      perf.adaptiveScale = 1;
      perf.lowChecks = 0;
      perf.highChecks = 0;
      if (validated) perf.autoPreset = null;
    }
    settings[key] = validated;
    persistSettings();
    applySettings({ key, value: validated });
    if (changed && !(options && options.silent)) {
      announceSetting(row, validated);
    }
    return true;
  }

  /* Shared adult gate modal: ARE YOU 18? IT IS EXTREME. IT IS FOR ADULTS ONLY.
     The player must click YES three times. NO or ESC cancels. */
  function ensureAdultGate() {
    if (adultGateEl && document.body && document.body.contains(adultGateEl)) return adultGateEl;
    if (!document.body || !document.createElement) return null;
    const wrap = document.createElement("div");
    wrap.id = "adultBloodModal";
    wrap.className = "modal hidden";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", "adultBloodTitle");
    wrap.innerHTML = `<div class="modal-box adult-blood-box">
      <h3 class="modal-title" id="adultBloodTitle">ARE YOU 18?</h3>
      <p class="modal-text warn">IT IS EXTREME. IT IS FOR ADULTS ONLY.</p>
      <p class="modal-text dim" id="adultBloodStatus">CONFIRMATION 1 OF 3 - CLICK YES THREE TIMES TO TURN ON 18+ BLOOD.</p>
      <div class="modal-actions">
        <button type="button" class="menu-btn" id="adultBloodNo">NO</button>
        <button type="button" class="menu-btn primary" id="adultBloodYes">YES</button>
      </div>
    </div>`;
    document.body.appendChild(wrap);
    wrap.querySelector("#adultBloodNo").addEventListener("click", () => finishAdultGate(false));
    wrap.querySelector("#adultBloodYes").addEventListener("click", () => {
      adultGateStep += 1;
      const status = wrap.querySelector("#adultBloodStatus");
      const yes = wrap.querySelector("#adultBloodYes");
      if (adultGateStep >= 3) {
        adultBloodAccepted = true;
        const cb = adultGateOnConfirm;
        finishAdultGate(true, false);
        if (cb) cb();
        return;
      }
      if (status) status.textContent = `CONFIRMATION ${adultGateStep + 1} OF 3 - CLICK YES THREE TIMES TO TURN ON 18+ BLOOD.`;
      if (yes) yes.textContent = `YES (${adultGateStep + 1}/3)`;
    });
    adultGateKeyHandler = (ev) => {
      if (ev.key === "Escape" && adultGateEl && !adultGateEl.classList.contains("hidden")) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        finishAdultGate(false);
      }
    };
    document.addEventListener("keydown", adultGateKeyHandler, true);
    adultGateEl = wrap;
    return wrap;
  }

  function finishAdultGate(accepted, invokeCancel) {
    if (adultGateEl) adultGateEl.classList.add("hidden");
    adultGateOnConfirm = null;
    const cancel = adultGateOnCancel;
    adultGateOnCancel = null;
    if (!accepted && invokeCancel !== false && cancel) cancel();
  }

  function openAdultBloodGate(onConfirm, onCancel) {
    const wrap = ensureAdultGate();
    if (!wrap) return false;
    adultGateStep = 0;
    adultGateOnConfirm = onConfirm || null;
    adultGateOnCancel = onCancel || null;
    const status = wrap.querySelector("#adultBloodStatus");
    const yes = wrap.querySelector("#adultBloodYes");
    if (status) status.textContent = "CONFIRMATION 1 OF 3 - CLICK YES THREE TIMES TO TURN ON 18+ BLOOD.";
    if (yes) yes.textContent = "YES (1/3)";
    wrap.classList.remove("hidden");
    const no = wrap.querySelector("#adultBloodNo");
    if (no && no.focus) no.focus();
    return true;
  }

  function applyQualityPreset(name, opts) {
    const options = opts || {};
    const preset = QUALITY_PRESETS[name];
    if (!preset) return false;
    if (!options.auto) {
      perf.dynamicRes = 1;
      perf.adaptiveScale = 1;
      perf.adaptiveLevel = 0;
      perf.autoPreset = null;
      perf.lowChecks = 0;
      perf.highChecks = 0;
      perf.autoApplied = [];
      perf.emergencyFallback = null;
    }
    settings.quality = name;
    settings.resolutionScale = preset.resolutionScale;
    settings.particleDensity = preset.particleDensity;
    settings.adaptiveEffects = preset.adaptiveEffects;
    settings.dynamicLights = preset.lights > 0;
    settings.colorGrading = preset.bloom;
    settings.filmGrain = preset.grain;
    persistSettings();
    applySettings({ key: "quality", value: name, auto: !!options.auto });
    if (!options.quiet) {
      if (options.auto) {
        if (NS.diagnostics) NS.diagnostics.announce(`AUTO PERFORMANCE: quality lowered to ${qualityDisplay(name)}`);
      } else {
        const row = SETTINGS_SCHEMA.find((r) => r.key === "quality");
        if (row) announceSetting(row, name);
      }
    }
    return true;
  }

  function announceSetting(row, value) {
    let text = `${row.label}: ${formatSettingValue(row, value)}`;
    if (row.key === "quality") {
      const q = QUALITY_PRESETS[value] || {};
      text = `QUALITY PRESET: ${qualityDisplay(value)} (resolution ${q.resolutionScale || 1}x, particles ${q.particleDensity || 1}x, lights ${q.lights > 0 ? "on" : "off"}, glow ${q.bloom ? "on" : "off"}, grain ${q.grain ? "on" : "off"})`;
    }
    if (row.key === "aiControl") text = value ? "AI CONTROLS THE GAME: ON - press F4 for manual control" : "AI CONTROL OFF - MANUAL CONTROL";
    if (NS.diagnostics) NS.diagnostics.announce(text);
  }

  function formatSettingValue(row, value) {
    if (row.type === "bool") return value ? "ON" : "OFF";
    if (row.type === "range") {
      if (row.key === "masterVolume" || row.key === "musicVolume" || row.key === "sfxVolume" || row.key === "ambienceVolume" || row.key === "mouseSensitivity") return `${Math.round(value * 100)}%`;
      if (row.key === "uiScale" || row.key === "resolutionScale" || row.key === "particleDensity") return `${value.toFixed(2)}x`;
      if (row.key === "shakeScale") return `${Math.round(value * 100)}%`;
      return String(value);
    }
    if (row.key === "frameLimit") return value === 0 ? "OFF" : `${value} FPS`;
    if (row.key === "diagInterval") return value === 0 ? "MANUAL ONLY" : `EVERY ${value}s`;
    if (row.key === "quality") return qualityDisplay(value);
    return String(value).toUpperCase();
  }

  /* Apply live side effects of settings changes. */
  function applySettings(change) {
    if (window.__glitchless) {
      window.__glitchless.setEnabled(!!settings.shareData);
      window.__glitchless.setProperties({ build: NS.build === "3d" ? "3d" : "2d", quality: settings.quality });
    }
    const root = document.documentElement;
    root.style.setProperty("--ui-scale", String(settings.uiScale || 1));
    const body = document.body;
    if (body) {
      body.classList.toggle("reduce-motion", !!settings.reduceMotion);
      body.classList.toggle("readable-text", !!settings.readableText);
      body.classList.toggle("high-contrast", !!settings.highContrast);
      body.classList.toggle("quality-low", settings.quality === "low");
      body.classList.toggle("quality-medium", settings.quality === "medium");
      body.classList.toggle("quality-high", settings.quality === "high");
      body.classList.toggle("quality-ultra", settings.quality === "ultra");
      body.classList.toggle("quality-brokepc", settings.quality === "brokepc");
      root.dataset.quality = settings.quality;
      for (const mode of ["deuteranopia", "protanopia", "tritanopia"]) {
        body.classList.toggle(`cb-${mode}`, settings.colorblindMode === mode);
      }
      body.classList.toggle("cb-active", !!settings.colorblindMode && settings.colorblindMode !== "off");
      syncTouchMode();
    }
    if (NS.audio) {
      NS.audio.setVolume(settings.masterVolume);
      NS.audio.setMuted(settings.muted);
      if (NS.audio.setMix) NS.audio.setMix({ music: settings.musicVolume, sfx: settings.sfxVolume, ambience: settings.ambienceVolume });
    }
    if (NS.diagnostics) NS.diagnostics.onSettingsApplied && NS.diagnostics.onSettingsApplied(change);
    if (NS.ops && NS.ops.onSettingsApplied) NS.ops.onSettingsApplied(change);
  }

  /* ================================================================== *
   * Input
   * ================================================================== */
  const input = {
    keys: Object.create(null),        // KeyboardEvent.code -> bool
    justPressed: Object.create(null), // code -> true for one frame
    mouse: { x: 0, y: 0, dx: 0, dy: 0, down: false, rightDown: false, justDown: false, justRightDown: false, wheel: 0 },
    touch: { active: false, fire: false, tapFire: false },
    gamepad: { connected: false, axes: [0, 0, 0, 0], buttons: [], prevButtons: [] },
    /* virtual input layer used only by the AI autopilot while it is active */
    ai: { active: false, axis: 0, down: {}, just: {}, aimX: 0, aimY: 0 },
    keymap: settings.keymap,
    _captureFn: null
  };

  function codeToLabel(code) {
    if (!code) return "-";
    if (code.startsWith("Key")) return code.slice(3);
    if (code.startsWith("Digit")) return code.slice(5);
    if (code === "Space") return "SPACE";
    if (code === "ShiftLeft") return "L-SHIFT";
    if (code === "ShiftRight") return "R-SHIFT";
    if (code === "ControlLeft") return "L-CTRL";
    if (code === "Mouse0") return "L-CLICK";
    if (code === "Mouse2") return "R-CLICK";
    return code.toUpperCase();
  }

  /* The AI overlay only drives gameplay actions; system/global keys
     (pause, mute, overlay toggles, AI switch) always read real input. */
  const AI_ACTIONS = new Set(["left", "right", "jump", "slide", "dash", "fire", "reload", "cycle", "shotgun", "assist", "push", "grab"]);
  function aiDrives(action) {
    return !!(input.ai && input.ai.active && AI_ACTIONS.has(action));
  }

  function isDown(action) {
    if (aiDrives(action)) return !!(input.ai.down && input.ai.down[action]);
    if (input.touch.active && touchButtons[action]) return true;
    const code = settings.keymap[action];
    if (code && input.keys[code]) return true;
    if (code === "Mouse0" && input.mouse.down) return true;
    if (code === "Mouse2" && input.mouse.rightDown) return true;
    return false;
  }

  function wasJustPressed(action) {
    if (aiDrives(action)) return !!(input.ai.just && input.ai.just[action]);
    if (input.touch.active && touchJustButtons[action]) return true;
    const code = settings.keymap[action];
    if (code && input.justPressed[code]) return true;
    if (code === "Mouse0" && input.mouse.justDown) return true;
    if (code === "Mouse2" && input.mouse.justRightDown) return true;
    return false;
  }

  function consumeJustPressed(action) {
    if (aiDrives(action)) {
      if (input.ai.just && input.ai.just[action]) { input.ai.just[action] = false; return true; }
      return false;
    }
    if (input.touch.active && touchJustButtons[action]) { touchJustButtons[action] = false; return true; }
    const code = settings.keymap[action];
    if (code && input.justPressed[code]) { input.justPressed[code] = false; return true; }
    if (code === "Mouse0" && input.mouse.justDown) { input.mouse.justDown = false; return true; }
    if (code === "Mouse2" && input.mouse.justRightDown) { input.mouse.justRightDown = false; return true; }
    return false;
  }

  /* Analog horizontal axis from keys + stick (or the AI autopilot). */
  function axisX() {
    if (input.ai && input.ai.active && input.ai.axis !== 0) return clamp(Number(input.ai.axis) || 0, -1, 1);
    if (input.ai && input.ai.active && input.ai.takesAxis) return 0;
    let v = 0;
    if (isDown("left")) v -= 1;
    if (isDown("right")) v += 1;
    if (input.touch.active) {
      if (touchButtons.left) v -= 1;
      if (touchButtons.right) v += 1;
    }
    if (input.gamepad.connected) {
      const raw = input.gamepad.axes[0] || 0;
      v += stickCurve(raw);
    }
    return clamp(v, -1, 1);
  }

  function stickCurve(raw) {
    const dead = 0.22;
    const mag = Math.abs(raw);
    if (mag < dead) return 0;
    const norm = (mag - dead) / (1 - dead);
    if (settings.stickResponse === "soft") return Math.sign(raw) * norm * norm;
    if (settings.stickResponse === "sharp") return Math.sign(raw) * Math.min(1, Math.pow(norm, 0.6));
    return Math.sign(raw) * norm;
  }

  /* On-screen buttons: every action below feeds the same input layer as the
     keyboard, so game code does not need a separate touch path. */
  const touchButtons = {
    left: false, right: false, jump: false, slide: false, dash: false,
    fire: false, reload: false, cycle: false, punch: false, assist: false,
    push: false, grab: false, crouch: false, pause: false
  };
  const touchJustButtons = Object.create(null);

  /* Touch mode: coarse-pointer devices (phones, tablets) at boot, or any
     on-screen button press. CSS shows the pad only while touch mode is on.
     input.touch.active is the AIM source: a real mouse move or click takes
     it back on hybrid laptops, and a pad press turns it on again. */
  const nowMs = () => (window.performance && performance.now ? performance.now() : Date.now());
  let lastTouchAt = -1e9;
  const noteTouch = () => { lastTouchAt = nowMs(); };
  /* Synthetic mouse events that browsers fire after a tap must never aim,
     switch the aim source or fire a gun. */
  function isSyntheticMouse(event) {
    return !!((event.sourceCapabilities && event.sourceCapabilities.firesTouchEvents) || (nowMs() - lastTouchAt < 800));
  }
  function markTouchMode() {
    input.touch.active = true;
    if (document.body && !document.body.classList.contains("touch-mode")) {
      document.body.classList.add("touch-mode");
    }
  }
  const isTouchMode = () => !!(document.body && document.body.classList.contains("touch-mode"));
  function coarsePointer() {
    const mq = window.matchMedia;
    return !!(mq && (mq("(pointer: coarse)").matches || (navigator.maxTouchPoints > 0 && mq("(any-pointer: coarse)").matches)));
  }
  function touchControlsPref() {
    const v = settings.touchControls;
    return v === "on" || v === "off" ? v : "auto";
  }
  /* TOUCH CONTROLS setting: auto = touch devices only, on = always, off = never. */
  function syncTouchMode() {
    if (typeof document === "undefined" || !document.body) return;
    const pref = touchControlsPref();
    if (pref === "off") {
      document.body.classList.remove("touch-mode");
      input.touch.active = false;
    } else if (pref === "on" || coarsePointer()) {
      markTouchMode();
    } else {
      document.body.classList.remove("touch-mode");
      input.touch.active = false;
    }
  }

  function bindTouchButton(el) {
    const name = el.getAttribute("data-touch");
    if (!name || !Object.prototype.hasOwnProperty.call(touchButtons, name)) return;
    let down = false;
    const set = (on) => {
      if (on === down) return;
      down = on;
      touchButtons[name] = on;
      if (on) {
        touchJustButtons[name] = true;
        markTouchMode();
        if (NS.audio && NS.audio.unlock) NS.audio.unlock();
      }
      el.classList.toggle("pressed", on);
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (e.pointerType === "touch" || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents)) noteTouch();
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
      set(true);
    });
    el.addEventListener("pointerup", (e) => { e.preventDefault(); set(false); });
    el.addEventListener("pointercancel", () => set(false));
    el.addEventListener("lostpointercapture", () => set(false));
    el.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  function bindInput(root) {
    root.addEventListener("keydown", (event) => {
      if (input._captureFn) {
        event.preventDefault();
        input._captureFn(event.code);
        return;
      }
      if (event.code === "F3") event.preventDefault();
      if (event.code === "Space" || event.code.startsWith("Arrow")) event.preventDefault();
      if (!input.keys[event.code]) input.justPressed[event.code] = true;
      input.keys[event.code] = true;
    });
    root.addEventListener("keyup", (event) => {
      input.keys[event.code] = false;
    });
    root.addEventListener("blur", () => {
      for (const code of Object.keys(input.keys)) input.keys[code] = false;
      input.mouse.down = false;
      input.mouse.rightDown = false;
    });

    root.addEventListener("mousemove", (event) => {
      /* Pointer lock freezes clientX/clientY and reports relative motion in
         movementX/movementY. Sum those per frame for FPS mouse-look. */
      if (document.pointerLockElement) {
        input.mouse.dx += Number(event.movementX) || 0;
        input.mouse.dy += Number(event.movementY) || 0;
        return;
      }
      if (isSyntheticMouse(event)) return;
      if (input.touch.active) input.touch.active = false; /* real mouse takes over the aim */
      input.mouse.x = event.clientX;
      input.mouse.y = event.clientY;
    });
    root.addEventListener("mousedown", (event) => {
      if (isSyntheticMouse(event)) return;
      if (event.target && event.target.closest && event.target.closest("#touchPad")) return;
      if (input.touch.active) input.touch.active = false; /* real mouse takes over the aim */
      if (event.button === 0) { input.mouse.down = true; input.mouse.justDown = true; }
      if (event.button === 2) { input.mouse.rightDown = true; input.mouse.justRightDown = true; }
      NS.audio && NS.audio.unlock && NS.audio.unlock();
    });
    root.addEventListener("mouseup", (event) => {
      if (isSyntheticMouse(event)) return;
      if (event.button === 0) input.mouse.down = false;
      if (event.button === 2) input.mouse.rightDown = false;
    });
    root.addEventListener("contextmenu", (event) => event.preventDefault());
    root.addEventListener("wheel", (event) => {
      input.mouse.wheel += Math.sign(event.deltaY);
      event.preventDefault();
    }, { passive: false });

    /* Touch devices get the on-screen pad at boot (TOUCH CONTROLS = AUTO):
       a coarse primary pointer, or any coarse pointer on a device that
       reports touch points (tablets with a keyboard cover, touchscreen
       laptops). The pad itself never fires: a tap on the field must not
       shoot or block HUD buttons. */
    if (touchControlsPref() === "on" || (touchControlsPref() !== "off" && coarsePointer())) markTouchMode();
    /* Remember real touches so the synthetic mouse events that follow a tap
       are ignored by the mouse handlers above. */
    window.addEventListener("touchstart", noteTouch, { passive: true, capture: true });
    document.querySelectorAll("#touchPad .touch-btn").forEach(bindTouchButton);

    window.addEventListener("gamepadconnected", () => { input.gamepad.connected = true; });
    window.addEventListener("gamepaddisconnected", () => { input.gamepad.connected = false; });
  }

  function pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const candidate of pads) { if (candidate && candidate.connected) { pad = candidate; break; } }
    input.gamepad.connected = !!pad;
    if (!pad) return;
    input.gamepad.axes = pad.axes || [];
    const buttons = pad.buttons || [];
    input.gamepad.prevButtons = input.gamepad.buttons;
    input.gamepad.buttons = buttons.map((b) => b && b.pressed);
  }

  /* Standard mapping: A(0) jump, LB(4) dash, RT(7) fire, RB(5) shotgun,
     X(2) assist, Y(3) reload, B(1) cycle, Start(9) pause, LT(6) slide tap,
     DpadRight(15) grab. */
  function gamepadDown(index) {
    const b = input.gamepad.buttons;
    return !!(b && b[index]);
  }

  function gamepadJustDown(index) {
    const b = input.gamepad.buttons;
    const p = input.gamepad.prevButtons;
    return !!(b && b[index] && p && !p[index]);
  }

  /* ================================================================== *
   * Performance governor + main loop
   * ================================================================== */
  const perf = {
    fps: 0,
    frameTimeMs: 0,
    frames: 0,
    fpsWindowStart: 0,
    history: [],           // rolling frame-time samples (ms)
    worstFrameMs: 0,
    cpuMs: 0,              // smoothed update+render CPU cost (ms)
    adaptiveScale: 1,      // live effect scale driven by adaptiveEffects
    dynamicRes: 1,         // automatic internal-resolution multiplier (0.55..1)
    adaptiveLevel: 0,      // 0 normal, 1 effects lowered, 2 resolution lowered, 3 preset lowered
    autoPreset: null,      // preset the user chose before automatic degradation
    autoApplied: [],       // log of automatic preset steps (newest last)
    lowChecks: 0,
    highChecks: 0,
    lastAdjustAt: 0,
    lastPresetStepAt: 0,
    lastAdjust: "",
    avgFrameMs: 0,
    p95FrameMs: 0,
    renderScale: 1,
    memoryMB: null,
    lastStallMs: 0,
    emergencyFallback: null,
    showFps: false,
    _lastFrameAt: 0,
    _accumulator: 0
  };

  function effectiveResolutionScale() {
    const base = clamp(Number(settings.resolutionScale) || 1, 0.5, 1.25);
    if (!settings.adaptiveEffects || settings.quality === "brokepc") return base;
    return clamp(base * clamp(Number(perf.dynamicRes) || 1, 0.55, 1), 0.35, 1.25);
  }

  function perfReport() {
    const sorted = perf.history.slice(-240).sort((a, b) => a - b);
    const avg = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 0;
    let heap = perf.memoryMB;
    if (typeof performance !== "undefined" && performance.memory) {
      try { heap = +(performance.memory.usedJSHeapSize / 1048576).toFixed(1); } catch (e) { /* unavailable */ }
    }
    return {
      fps: perf.fps,
      frameMs: +(perf.frameTimeMs || 0).toFixed(2),
      avgFrameMs: +avg.toFixed(2),
      p95FrameMs: +p95.toFixed(2),
      worstFrameMs: +(perf.worstFrameMs || 0).toFixed(2),
      cpuMs: +(perf.cpuMs || 0).toFixed(2),
      lastStallMs: Math.round(perf.lastStallMs || 0),
      quality: settings.quality,
      presetLabel: qualityDisplay(settings.quality),
      resolutionScale: settings.resolutionScale,
      dynamicRes: perf.dynamicRes,
      renderScale: +effectiveResolutionScale().toFixed(3),
      adaptiveScale: perf.adaptiveScale,
      adaptiveEffects: !!settings.adaptiveEffects,
      adaptiveLevel: perf.adaptiveLevel,
      autoPreset: perf.autoPreset,
      autoApplied: perf.autoApplied.slice(-10),
      emergencyFallback: perf.emergencyFallback,
      memoryMB: heap,
      frameLimit: settings.frameLimit,
      targetFps: settings.frameLimit > 0 ? settings.frameLimit : 60
    };
  }

  function makeLoop(update, render) {
    let running = false;
    let limitInterval = 0;
    let limitNext = 0;
    let lastTs = 0;
    let stopped = false;

    function frame(ts) {
      if (stopped) return;
      const limit = settings.frameLimit;
      limitInterval = limit > 0 ? 1000 / limit : 0;

      /* Fixed-slot frame limiter: runs on a stable schedule independent of
         the display refresh (30 / 60 / 80 / 120 / 144 all hold smooth rates
         on 60Hz, 120Hz and 144Hz panels instead of aliasing to half speed). */
      if (limitInterval > 0) {
        if (!limitNext) limitNext = ts;
        if (ts < limitNext - 0.25) {
          window.requestAnimationFrame(frame);
          return;
        }
        limitNext += limitInterval;
        if (limitNext < ts - limitInterval * 0.5) limitNext = ts + limitInterval; /* resync after a stall */
      } else {
        limitNext = 0;
      }
      const deltaRaw = lastTs ? (ts - lastTs) : 16.7;
      lastTs = ts;
      const dt = clamp(deltaRaw / 1000, 0, 1 / 30);

      const t0 = performance.now();
      pollGamepad();
      let updateFailed = false;
      try {
        update(dt);
      } catch (error) {
        updateFailed = true;
        crashHandler(error, "engine loop");
      }
      if (!updateFailed && render) {
        try {
          render(dt);
        } catch (error) {
          handleRenderError(error);
        }
      }
      clearFrameEdges();
      const cost = performance.now() - t0;
      perf.cpuMs = perf.cpuMs ? perf.cpuMs * 0.9 + cost * 0.1 : cost;
      perf.frameTimeMs = deltaRaw;
      perf.history.push(deltaRaw);
      if (perf.history.length > 240) perf.history.shift();
      perf.worstFrameMs = Math.max(perf.worstFrameMs, deltaRaw);
      if (deltaRaw > 120 && typeof document !== "undefined" && !document.hidden) perf.lastStallMs = deltaRaw;

      perf.frames += 1;
      if (ts - perf.fpsWindowStart >= 500) {
        perf.fps = Math.round((perf.frames * 1000) / (ts - perf.fpsWindowStart));
        perf.frames = 0;
        perf.fpsWindowStart = ts;
        updateAdaptive();
      }
      perf._lastFrameAt = ts;
      window.requestAnimationFrame(frame);
    }

    function clearFrameEdges() {
      for (const code of Object.keys(input.justPressed)) input.justPressed[code] = false;
      input.mouse.justDown = false;
      input.mouse.justRightDown = false;
      input.mouse.wheel = 0;
      input.mouse.dx = 0;
      input.mouse.dy = 0;
    }

    function updateAdaptive() {
      const now = performance.now();
      if (typeof performance !== "undefined" && performance.memory) {
        try { perf.memoryMB = +(performance.memory.usedJSHeapSize / 1048576).toFixed(1); } catch (e) { /* unavailable */ }
      }
      perf.renderScale = effectiveResolutionScale();
      if (!settings.adaptiveEffects || settings.quality === "brokepc") {
        if (!settings.adaptiveEffects) { perf.adaptiveScale = 1; perf.dynamicRes = 1; perf.adaptiveLevel = 0; }
        perf.lowChecks = 0;
        perf.highChecks = 0;
        return;
      }
      const recent = perf.history.slice(-90);
      if (recent.length < 40) return;
      /* Trimmed average ignores one-off GC/driver stalls; p95 stays recorded. */
      const sorted = recent.slice().sort((a, b) => a - b);
      const trim = sorted.slice(0, Math.max(1, Math.floor(sorted.length * 0.9)));
      const avg = trim.reduce((a, b) => a + b, 0) / trim.length;
      perf.avgFrameMs = +avg.toFixed(1);
      perf.p95FrameMs = +sorted[Math.floor(sorted.length * 0.95)].toFixed(1);
      const target = settings.frameLimit > 0 ? 1000 / settings.frameLimit : 1000 / 60;
      const downAt = target * 1.28;
      const severeAt = target * 1.65;
      const goodAt = target * 1.05;
      if (avg > downAt) { perf.lowChecks += 1; perf.highChecks = 0; }
      else if (avg < goodAt) { perf.highChecks += 1; perf.lowChecks = 0; }
      else { perf.lowChecks = 0; perf.highChecks = 0; }
      const needed = avg > severeAt ? 1 : 2;
      const cooldownOk = now - perf.lastAdjustAt > 1100;
      if (perf.lowChecks >= needed && cooldownOk) {
        perf.lowChecks = 0;
        let changed = "";
        /* Degradation order: effects -> dynamic resolution -> quality preset. */
        if (perf.adaptiveScale > 0.51) {
          perf.adaptiveScale = Math.max(0.5, +(perf.adaptiveScale - 0.12).toFixed(2));
          perf.adaptiveLevel = Math.max(perf.adaptiveLevel, 1);
          changed = "effects";
        } else if (perf.dynamicRes > 0.551) {
          perf.dynamicRes = Math.max(0.55, +(perf.dynamicRes - 0.1).toFixed(2));
          perf.adaptiveLevel = Math.max(perf.adaptiveLevel, 2);
          changed = "resolution";
        } else {
          const idx = QUALITY_ORDER.indexOf(settings.quality);
          if (idx > 0) {
            const from = settings.quality;
            const to = QUALITY_ORDER[idx - 1];
            if (!perf.autoPreset) perf.autoPreset = from;
            perf.lastPresetStepAt = now;
            applyQualityPreset(to, { auto: true, quiet: true });
            perf.autoApplied.push({
              at: new Date().toISOString(), from, to,
              avgMs: +avg.toFixed(1), p95Ms: perf.p95FrameMs, targetMs: +target.toFixed(1)
            });
            if (perf.autoApplied.length > 20) perf.autoApplied.shift();
            perf.adaptiveLevel = 3;
            if (NS.diagnostics) {
              NS.diagnostics.log(`Auto performance: ${from} -> ${to} (avg ${avg.toFixed(1)} ms, target ${target.toFixed(1)} ms)`, "warn");
              NS.diagnostics.announce(`AUTO PERFORMANCE: quality lowered to ${qualityDisplay(to)}`);
            }
            changed = "preset";
          }
        }
        if (changed) {
          perf.lastAdjustAt = now;
          perf.lastAdjust = changed;
          perf.renderScale = effectiveResolutionScale();
        }
      } else if (perf.highChecks >= 10 && now - perf.lastAdjustAt > 1600 && perf.adaptiveScale < 1) {
        perf.adaptiveScale = Math.min(1, +(perf.adaptiveScale + 0.08).toFixed(2));
        perf.lastAdjustAt = now;
        perf.lastAdjust = "effects-up";
        perf.highChecks = 6;
      } else if (perf.highChecks >= 14 && now - perf.lastAdjustAt > 2000 && perf.adaptiveScale >= 1 && perf.dynamicRes < 1) {
        perf.dynamicRes = Math.min(1, +(perf.dynamicRes + 0.1).toFixed(2));
        perf.lastAdjustAt = now;
        perf.lastAdjust = "resolution-up";
        perf.highChecks = 6;
      } else if (perf.highChecks >= 20 && now > perf.lastPresetStepAt + 15000 && perf.adaptiveLevel < 3) {
        /* Fully recovered after a brief slowdown: back to normal monitoring. */
        perf.adaptiveLevel = 0;
        perf.highChecks = 0;
      }
      perf.renderScale = effectiveResolutionScale();
    }

    return {
      start() {
        if (running) return;
        running = true;
        stopped = false;
        perf.fpsWindowStart = performance.now();
        window.requestAnimationFrame(frame);
      },
      stop() { stopped = true; running = false; }
    };
  }

  /* A render failure gets one safe retry at BROKE PC MODE before the ordinary
     crash overlay. A failure at BROKE PC MODE is reported as a real crash. */
  function handleRenderError(error) {
    if (settings.quality !== "brokepc" && !perf.emergencyFallback) {
      const from = settings.quality;
      perf.emergencyFallback = {
        at: new Date().toISOString(),
        from,
        message: String(error && error.message ? error.message : error)
      };
      applyQualityPreset("brokepc", { auto: true, quiet: true });
      if (NS.diagnostics) {
        NS.diagnostics.recordError({
          severity: "error", category: "graphics", source: "engine.js",
          message: `Render failed at ${from} - switched to BROKE PC MODE: ${error && error.message}`,
          detail: (error && error.stack) || String(error), resolution: "mitigated"
        });
        NS.diagnostics.log("Emergency graphics fallback: BROKE PC MODE", "warn");
        NS.diagnostics.announce("GRAPHICS ERROR - switched to BROKE PC MODE to keep the session");
      }
      if (NS.shell && NS.shell.onGraphicsFallback) NS.shell.onGraphicsFallback(error, from);
      return;
    }
    crashHandler(error, "render");
  }

  function crashHandler(error, where) {
    if (window.__glitchless) window.__glitchless.error(error, { where: `engine:${where}` });
    if (NS.diagnostics) {
      NS.diagnostics.recordError({
        severity: "error",
        category: "runtime",
        source: "engine.js",
        message: `Unhandled error in ${where}: ${error && error.message}`,
        detail: (error && error.stack) || String(error),
        resolution: "open"
      });
    }
    if (NS.shell && NS.shell.onCrash) NS.shell.onCrash(error);
  }

  /* ================================================================== *
   * Boot / loading screen
   * ================================================================== */
  const EMBEDDED_TIPS = [
    "Every level starts with 3 random guns at random ammo: you can get a strong gun with low ammo or a weak gun with plenty. Roll the mouse wheel up for the next gun, down for the gun before it.",
    "In the air, push against your momentum to AIR TURN - it flips your arc and refills the style meter.",
    "Clip a rooftop edge while falling and the runner mantles up automatically. Keep pushing toward the roof.",
    "Enemies lead their shots and sidestep incoming fire. Turn TACTIC AI off in Settings for straight shooters.",
    "Armor shards block one full hit each - kill enemies and watch for cyan shards, up to three.",
    "Out of ammo for the equipped gun? Firing empty throws an emergency melee that staggers and finishes.",
    "Headshots pay two rounds back into the magazine; cores and heads stagger and add score.",
    "G grabs a ragdoll as a shield - it eats seven shots. C is the push finisher at low HP.",
    "The Evil Twin copies whichever tactic you used most. Vary your play to confuse it.",
    "Frame limit runs from 30 to 144 FPS in Settings, and checkpoints autosave the run for RESTORE RUN."
  ];

  const MODULE_REGISTRY = (window.FAULTLINE && window.FAULTLINE.build === "3d") ? [
    { id: "engine", global: "engine", file: "js/engine.js", required: true },
    { id: "diagnostics", global: "diagnostics", file: "js/diagnostics.js", required: true },
    { id: "audio", global: "audio", file: "js/audio.js", required: true },
    { id: "glmath", global: "glmath", file: "js/glmath.js", required: true },
    { id: "game3d", global: "game3d", file: "js/game3d.js", required: true },
    { id: "fps3d", global: "fps3d", file: "js/fps3d.js", required: true }
  ] : [
    { id: "engine", global: "engine", file: "js/engine.js", required: true },
    { id: "diagnostics", global: "diagnostics", file: "js/diagnostics.js", required: true },
    { id: "audio", global: "audio", file: "js/audio.js", required: true },
    { id: "animation", global: "animation", file: "js/animation.js", required: true },
    { id: "world", global: "world", file: "js/world.js", required: true },
    { id: "combat", global: "combat", file: "js/combat.js", required: true },
    { id: "game", global: "game", file: "js/game.js", required: true },
    { id: "ai", global: "ai", file: "js/ai.js", required: true },
    { id: "modes", global: "modes", file: "js/modes.js", required: true },
    { id: "ops", global: "ops", file: "js/ops.js", required: true },
    { id: "speedrun", global: "speedrun", file: "js/speedrun.js", required: true },
    { id: "shell", global: "shell", file: "js/shell.js", required: true }
  ];

  function setBootProgress(fraction, text) {
    const bar = document.getElementById("bootProgressBar");
    const label = document.getElementById("bootProgressText");
    if (bar) bar.style.width = `${Math.round(clamp(fraction, 0, 1) * 100)}%`;
    if (label && text) label.textContent = text;
  }

  /* ================================================================== *
   * Session state: one per page load. Each refresh = new session, new
   * seed and one step of difficulty. Sessions stack across visits.
   * ================================================================== */
  const session = { number: 1, seed: (Date.now() ^ 0x5f3759df) >>> 0, tier: 1, difficulty: 1, startedAt: 0 };

  function beginSession() {
    let prev = 0;
    try { prev = Number(storageGet("sessionCount", 0)) || 0; } catch (error) { prev = 0; }
    if (!Number.isFinite(prev) || prev < 0) prev = 0;
    const number = Math.min(9999, Math.floor(prev) + 1);
    try { storageSet("sessionCount", number); } catch (error) { /* storage full - session still runs */ }
    let seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    try {
      if (window.crypto && window.crypto.getRandomValues) {
        const buf = new Uint32Array(2);
        window.crypto.getRandomValues(buf);
        seed = (buf[0] ^ buf[1] ^ Date.now()) >>> 0;
      }
    } catch (error) { /* Math.random seed is enough */ }
    session.number = number;
    session.seed = seed || 1;
    session.tier = number;
    /* Each session adds 6% enemy pressure, capped at +180% so late sessions stay fair. */
    session.difficulty = 1 + Math.min(1.8, (number - 1) * 0.06);
    session.startedAt = Date.now();
    return session;
  }

  /* ================================================================== *
   * Confirmation gate: silent animated warning shown before anything
   * boots. No AudioContext is created before the button is pressed.
   * ================================================================== */
  function drawGateArt(ctx, t, W, H) {
    if (!ctx) return;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    /* slow drifting grids and distant stars: calm motion, no flashes */
    const horizon = H * 0.74;
    ctx.save();
    const g = ctx.createLinearGradient(0, horizon - 120, 0, H);
    g.addColorStop(0, "rgba(8, 22, 34, 0)");
    g.addColorStop(1, "rgba(8, 30, 46, 0.55)");
    ctx.fillStyle = g;
    ctx.fillRect(0, horizon - 120, W, H - horizon + 120);
    ctx.strokeStyle = "rgba(77, 247, 255, 0.10)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 10; i += 1) {
      const y = horizon + ((i * i * 5 + t * 9) % 130);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    for (let i = -6; i < 12; i += 1) {
      const x = W / 2 + (i * 90 + ((t * 14) % 90)) - 120;
      ctx.beginPath(); ctx.moveTo(W / 2 + (x - W / 2) * 0.18, horizon); ctx.lineTo(x * 1.35 - W * 0.18, H); ctx.stroke();
    }
    ctx.restore();
    /* a slow fault line breathing across the screen */
    ctx.save();
    ctx.strokeStyle = "rgba(255, 45, 85, 0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 40; i += 1) {
      const x = (i / 40) * W;
      const y = horizon - 34 + Math.sin(i * 0.9 + t * 0.6) * 10 + Math.sin(i * 0.37 + t * 0.25) * 18;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    /* quiet pulsing core on the horizon */
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.3);
    const rg = ctx.createRadialGradient(W / 2, horizon, 0, W / 2, horizon, 190 + pulse * 30);
    rg.addColorStop(0, `rgba(77, 247, 255, ${0.10 + pulse * 0.06})`);
    rg.addColorStop(1, "rgba(77, 247, 255, 0)");
    ctx.fillStyle = rg;
    ctx.fillRect(W / 2 - 240, horizon - 240, 480, 480);
    /* scan line */
    const sy = ((t * 46) % (H + 120)) - 60;
    const sg = ctx.createLinearGradient(0, sy - 40, 0, sy + 40);
    sg.addColorStop(0, "rgba(77, 247, 255, 0)");
    sg.addColorStop(0.5, "rgba(77, 247, 255, 0.06)");
    sg.addColorStop(1, "rgba(77, 247, 255, 0)");
    ctx.fillStyle = sg;
    ctx.fillRect(0, sy - 40, W, 80);
  }

  function confirmGate() {
    return new Promise((resolve) => {
      const gate = document.getElementById("confirmGate");
      const btn = document.getElementById("confirmBtn");
      const canvas = document.getElementById("gateCanvas");
      if (!gate || !btn) { if (gate) gate.classList.add("hidden"); resolve(); return; }
      gate.classList.remove("hidden");
      let done = false;
      let raf = 0;
      const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const t0 = performance.now();
      const paint = () => {
        if (done) return;
        if (canvas) {
          const ctx = canvas.getContext("2d");
          drawGateArt(ctx, (performance.now() - t0) / 1000, canvas.width, canvas.height);
        }
        if (!reduce) raf = window.requestAnimationFrame(paint);
      };
      paint();
      const finish = (ev) => {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (done) return;
        done = true;
        window.cancelAnimationFrame(raf);
        gate.classList.add("leaving");
        /* unlock audio inside the real click gesture, then let the gate fade */
        if (NS.audio && NS.audio.unlock) NS.audio.unlock();
        window.setTimeout(() => gate.classList.add("hidden"), 560);
        resolve();
      };
      btn.addEventListener("click", finish);
    });
  }

  async function boot() {
    /* Nothing boots and no audio context exists until the visitor confirms. */
    await confirmGate();
    beginSession();
    loadSettings();
    applySettings(null);
    bindInput(window);

    setBootProgress(0.08, "checking modules…");
    await waitFrame();

    const missing = MODULE_REGISTRY.filter((m) => !NS[m.global]);
    if (missing.length) {
      setBootProgress(1, "module check FAILED");
      const names = missing.map((m) => `${m.file} (window.FAULTLINE.${m.global})`).join(", ");
      if (NS.diagnostics) {
        NS.diagnostics.recordError({
          severity: "error", category: "boot", source: "engine.js",
          message: `Missing modules: ${names}`, resolution: "open"
        });
      }
      throw new Error(`FAULTLINE boot failed - missing modules: ${names}`);
    }
    setBootProgress(0.35, "modules verified");

    if (location.protocol === "file:") {
      const notice = document.getElementById("bootFileNotice");
      if (notice) {
        notice.classList.remove("hidden");
        notice.innerHTML = "Local file mode: the browser blocks fetch() here, so registries use their embedded offline copies. Run <code>python launcher.py</code> for the hosted experience with full integrity checks.";
      }
    }

    setBootProgress(0.55, "loading tips…");
    let tips = EMBEDDED_TIPS;
    if (location.protocol !== "file:" && window.fetch) {
      try {
        const response = await window.fetch("data/tips.json", { cache: "no-store" });
        if (response.ok) {
          const data = await response.json();
          if (Array.isArray(data.tips) && data.tips.length) tips = data.tips;
        }
      } catch (error) { /* embedded tips already cover this */ }
    }
    const tipEl = document.getElementById("bootTip");
    if (tipEl) tipEl.textContent = tips[Math.floor(Math.random() * tips.length)];

    setBootProgress(0.75, "warming audio…");
    if (NS.audio && NS.audio.preload) NS.audio.preload();

    setBootProgress(0.9, "handing off to shell…");
    await waitFrame();

    if (window.FAULTLINE.build === "3d") {
      if (NS.game3d && NS.game3d.boot) {
        await NS.game3d.boot({ tips, version: VERSION });
      }
    } else if (NS.shell && NS.shell.boot) {
      await NS.shell.boot({ tips, version: VERSION });
    }
    setBootProgress(1, "ready");
    return true;
  }

  function waitFrame() {
    return new Promise((resolve) => window.requestAnimationFrame(() => window.setTimeout(resolve, 0)));
  }

  document.addEventListener("DOMContentLoaded", () => {
    boot().catch((error) => {
      const label = document.getElementById("bootProgressText");
      if (label) label.textContent = `boot error: ${error && error.message}`;
      if (NS.diagnostics) {
        NS.diagnostics.recordError({
          severity: "error", category: "boot", source: "engine.js",
          message: String(error && error.message), detail: String(error && error.stack), resolution: "open"
        });
      }
    });
  });

  /* ================================================================== *
   * Public API
   * ================================================================== */
  NS.engine = {
    version: VERSION,
    storagePrefix: STORAGE_PREFIX,

    /* utilities */
    clamp, lerp, mulberry32,
    storageGet, storageSet, storageRemove,

    /* session (one per page load) */
    session,
    sessionInfo: () => Object.assign({}, session),

    /* settings */
    settings,
    settingsSchema: SETTINGS_SCHEMA,
    qualityPresets: QUALITY_PRESETS,
    qualityFlags,
    qualityDisplay,
    qualityOrder: QUALITY_ORDER,
    defaultKeymap: DEFAULT_KEYMAP,
    keymapLabels: KEYMAP_LABELS,
    loadSettings, setSetting, applyQualityPreset, applySettings,
    formatSettingValue,
    openAdultBloodGate,
    adultBloodAccepted: () => adultBloodAccepted,
    effectiveResolutionScale,

    /* input */
    input,
    isDown, wasJustPressed, consumeJustPressed, axisX, stickCurve,
    gamepadDown, gamepadJustDown,
    touchButtons,
    markTouchMode, isTouchMode,
    codeToLabel,
    setKeyBinding(action, code) {
      if (!Object.hasOwnProperty.call(DEFAULT_KEYMAP, action)) return false;
      settings.keymap[action] = code;
      persistSettings();
      return true;
    },
    resetKeymap() {
      settings.keymap = Object.assign({}, DEFAULT_KEYMAP);
      input.keymap = settings.keymap;
      persistSettings();
      return settings.keymap;
    },
    resetSettings() {
      adultBloodAccepted = false;
      if (adultGateEl) adultGateEl.classList.add("hidden");
      Object.assign(settings, DEFAULT_SETTINGS);
      settings.keymap = Object.assign({}, DEFAULT_KEYMAP);
      input.keymap = settings.keymap;
      persistSettings();
      applySettings({ key: "*", value: "reset" });
      return settings;
    },

    /* perf + loop */
    perf, makeLoop, perfReport,
    setBootProgress,

    /* boot metadata */
    moduleRegistry: MODULE_REGISTRY,
    embeddedTips: EMBEDDED_TIPS,

    /* settings helpers used by 3D build too */
    onSettingChanged: setSetting
  };
})();
