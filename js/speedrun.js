/* FAULTLINE: REMADE - js/speedrun.js
   Speedrun mode: categories, millisecond timer, split tracking, personal
   bests per category + difficulty, run history, practice sections,
   configurable timer placement and Speedrun Diagnostics.

   Consistency rules for every speedrun run:
   - one fixed seed (SPEED_SEED) per build, world pre-generated to the boss
     arena so layout, checkpoints, pickups and objective coordinates are fixed
   - environmental weather events are pinned to CLEAR (no random storm/fog)
   - the autopilot is switched off; practice never writes a PB
   - the timer uses performance.now() while active and pauses with the game
   - the same timer, collision and physics code as the normal campaign runs;
     this module only observes game state and never changes the player's inputs
*/
(function () {
  "use strict";
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  if (NS.speedrun) return;

  const E = () => NS.engine;
  const G = () => NS.game;
  const W = () => NS.world;
  const C = () => NS.combat;

  const VERSION = "1.0.0";
  const SPEED_SEED = 0x5fa17e; /* 6271358: fixed layout for every speedrun run */
  const BOSS_AT = 3400;
  const BOSS_TRIGGER = 3900; /* BOSS_AT + 500 */
  const READY_MS = 2400;
  const PRACTICE_READY_MS = 1400;
  const MAX_HISTORY = 50;

  const CATEGORIES = [
    { id: "any", name: "Any%", tag: "RECOMMENDED", accent: "#4df7ff",
      desc: "Finish Loop 1 as fast as possible. Use any route, gun or movement trick the game allows.",
      rules: "Beat the Evil Twin. Any permitted strategy.", collectibles: false, checkpoints: false, glitchless: false, hardcore: false },
    { id: "hundred", name: "100%", tag: "COLLECT EVERYTHING", accent: "#ffd166",
      desc: "Collect every pickup on the fixed route before the boss trigger (coins, power cubes, secret caches, hearts, ammo, armor shards and weapon caches), then defeat the Evil Twin.",
      rules: "All pickups before the boss trigger + beat the Evil Twin. A boss kill with missing pickups fails the run.", collectibles: true, checkpoints: false, glitchless: false, hardcore: false },
    { id: "glitchless", name: "Glitchless", tag: "CLEAN PLAY", accent: "#7dffa8",
      desc: "Any% rules, but the run is invalidated if the tracker sees out-of-bounds positions or impossible movement values.",
      rules: "No out-of-bounds or impossible-speed states. Undetected glitches cannot be proven absent by an automated tracker.", collectibles: false, checkpoints: false, glitchless: true, hardcore: false },
    { id: "noskips", name: "No Major Skips", tag: "FULL ROUTE", accent: "#ffa45c",
      desc: "Complete the major progression sections. Every checkpoint before the gate must be reached before the Evil Twin falls.",
      rules: "Reach every checkpoint before the boss trigger and defeat the Evil Twin.", collectibles: false, checkpoints: true, glitchless: false, hardcore: false },
    { id: "hardcore", name: "Hardcore", tag: "STRICT", accent: "#ff5a5a",
      desc: "Hardcore difficulty is locked on: stronger enemies, a tougher Evil Twin, 70 max HP and no armor shards.",
      rules: "Hardcore tuning (enemy difficulty 1.6, boss x1.6, 70 HP, armor disabled) + beat the Evil Twin.", collectibles: false, checkpoints: false, glitchless: false, hardcore: true }
  ];
  const DIFFICULTIES = [
    { id: "normal", name: "NORMAL", world: 0, bossMult: 1.0, maxHp: 100, descend: "Standard campaign tuning." },
    { id: "hard", name: "HARD", world: 0.8, bossMult: 1.2, maxHp: 85, descend: "Harder enemies and boss, 85 max HP." },
    { id: "hardcore", name: "HARDCORE", world: 1.6, bossMult: 1.6, maxHp: 70, descend: "Hardcore category only." }
  ];
  const COLLECT_KINDS = ["coin", "powerCube", "secret", "shield", "weapon", "heart", "ammo"];
  const PLACEMENTS = [
    { id: "top-left", name: "TOP LEFT" }, { id: "top-right", name: "TOP RIGHT" },
    { id: "bottom-left", name: "BOTTOM LEFT" }, { id: "bottom-right", name: "BOTTOM RIGHT" }
  ];

  function storageGet(key, fallback) {
    try { return E().storageGet(key, fallback); } catch (e) { return fallback; }
  }
  function storageSet(key, value) {
    try { E().storageSet(key, value); } catch (e) { /* private mode: run still works */ }
  }
  function loadPrefs() {
    const p = storageGet("speedrunPrefs", {}) || {};
    return {
      category: CATEGORIES.some((c) => c.id === p.category) ? p.category : "any",
      difficulty: p.difficulty === "hard" ? "hard" : "normal",
      placement: PLACEMENTS.some((x) => x.id === p.placement) ? p.placement : "top-right"
    };
  }
  let prefs = loadPrefs();
  function savePrefs() { storageSet("speedrunPrefs", prefs); }

  function loadPBs() { return storageGet("speedrunPBs", {}) || {}; }
  function loadHistory() {
    const h = storageGet("speedrunHistory", []);
    return Array.isArray(h) ? h : [];
  }
  function catById(id) { return CATEGORIES.find((c) => c.id === id) || CATEGORIES[0]; }
  function diffById(id) { return DIFFICULTIES.find((d) => d.id === id) || DIFFICULTIES[0]; }
  function pbKey(category, difficulty) { return `${category}|${difficulty}`; }
  function escapeHtml(s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmt(ms) {
    if (ms === null || ms === undefined || !isFinite(ms)) return "--:--.---";
    const neg = ms < 0;
    let n = Math.abs(Math.round(ms));
    const h = Math.floor(n / 3600000); n -= h * 3600000;
    const m = Math.floor(n / 60000); n -= m * 60000;
    const s = Math.floor(n / 1000); const milli = n - s * 1000;
    const core = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(milli).padStart(3, "0")}`;
    return (neg ? "-" : "") + (h > 0 ? `${h}:` : "") + core;
  }
  function fmtDelta(ms) {
    if (ms === null || ms === undefined || !isFinite(ms)) return "--";
    return (ms >= 0 ? "+" : "-") + fmt(Math.abs(ms));
  }

  /* ================================================================== *\
   * Runtime state
   * ================================================================== */
  const S = {
    phase: "idle",            /* idle | ready | running | done */
    run: null,                /* { category, difficulty, practiceId, seed } */
    pb: null,
    pbKey: "",
    readyMs: 0,
    readyTotal: READY_MS,
    startPerf: 0,
    elapsedBase: 0,
    lastTick: 0,
    paused: false,
    splits: [],
    nextSplitIndex: 0,
    collected: [],
    required: {},
    requiredTotal: 0,
    requiredPickups: [],
    checkpoints: [],
    loadedAt: 0,
    loadingMs: 0,
    diag: { stationaryMs: 0, navigatingMs: 0, fightingMs: 0, waitingMs: 0, loadingMs: 0, failedMs: 0, failedCount: 0 },
    failedAt: 0,
    lastKills: 0,
    lastCheckpointHits: 0,
    restoredAi: false,
    invalidReason: null,
    lastResult: null,
    tickAt: 0,
    view: "speedrun"
  };

  function nowMs() { return (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now(); }
  function elapsedNow(now) {
    if (S.phase === "running") {
      if (S.paused) return S.elapsedBase;
      return S.elapsedBase + Math.max(0, (now === undefined ? nowMs() : now) - S.startPerf);
    }
    if (S.phase === "done") return S.elapsedBase;
    return 0;
  }

  function buildSplits(category, difficulty, practiceId) {
    const cat = catById(category);
    const list = [{ id: "area2", name: "Area 2", km: true, x: 1200 }];
    const cp = S.checkpoints[0];
    list.push({ id: "checkpoint", name: cp ? `Checkpoint ${cp.index}` : "Checkpoint", cpIndex: cp ? cp.index : 1 });
    if (cat.collectibles && !practiceId) list.push({ id: "collect", name: "All Collectibles", collect: true });
    list.push({ id: "gate", name: "The Gate", phase: "gate" });
    list.push({ id: "twin", name: "Evil Twin", phase: "boss" });
    list.push({ id: "clear", name: "Boss Down", phase: "clear", final: true });
    return list;
  }
  function splitList() {
    const run = S.run;
    if (!run) return [];
    const cat = catById(run.category);
    const out = [];
    out.push({ id: "area2", name: "Area 2", x: 1200 });
    const cp = S.checkpoints[0];
    out.push({ id: "checkpoint", name: cp ? `Checkpoint ${cp.index}` : "Checkpoint", cpX: cp ? cp.x : 2400 });
    if (cat.collectibles && !run.practiceId) out.push({ id: "collect", name: "All Collectibles", collect: true });
    out.push({ id: "gate", name: "The Gate", phase: "gate" });
    out.push({ id: "twin", name: "Evil Twin", phase: "boss" });
    out.push({ id: "clear", name: "Boss Down", phase: "clear", final: true });
    return out;
  }

  function pregenerate() {
    const w = W();
    let guard = 0;
    while (w.state.cursorX < BOSS_AT + 1400 && guard < 120) {
      w.ensure(w.state.cursorX, { keepBehind: true });
      guard += 1;
    }
  }
  function setupWorldForRun() {
    const run = S.run;
    const diff = diffById(run.difficulty);
    const gs = G().state, player = G().player(), w = W();
    /* fixed, complete layout: keep every section from the start to beyond the
       boss arena so checkpoints, pickups and objective coordinates never move */
    pregenerate();
    w.setDifficulty(diff.world);
    player.maxHp = diff.maxHp;
    player.hp = Math.min(player.hp, player.maxHp);
    if (run.practiceId === "start" || !run.practiceId) player.hp = Math.min(player.maxHp, 100);
    if (diff.id === "hardcore") player.armor = 0;
    /* consistency: no random weather events during a speedrun attempt */
    w.state.eventsAllowed = false;
    w.state.envTimer = 1e9;
    try { w.startEnvEvent("clear", 1e9); } catch (e) { /* optional */ }
    w.state.eventsAllowed = false;
    w.state.envTimer = 1e9;
    /* capture objective data */
    S.checkpoints = w.checkpoints().filter((cp) => cp.x < BOSS_TRIGGER);
    const req = w.state.pickups.filter((p) => !p.taken && COLLECT_KINDS.indexOf(p.kind) >= 0 && p.x <= BOSS_TRIGGER);
    S.requiredPickups = req.map((p) => ({ id: p.id, kind: p.kind, x: Math.round(p.x), y: Math.round(p.y) }));
    S.required = {};
    for (const p of S.requiredPickups) S.required[p.id] = true;
    S.requiredTotal = S.requiredPickups.length;
    S.collected = [];
    /* speedrun integrity: autopilot is off for every category */
    if (E().settings && E().settings.aiControl) {
      S.restoredAi = true;
      try { E().setSetting("aiControl", false, { silent: true }); } catch (e) { E().settings.aiControl = false; }
    }
    if (NS.ai && NS.ai.setEnabled) { try { NS.ai.setEnabled(false, { silent: true }); } catch (e) { /* optional */ } }
    S.lastKills = gs.kills || 0;
    S.lastCheckpointHits = S.checkpoints.filter((cp) => cp.hit).length;
    S.loadingMs = Math.max(0, Math.round(nowMs() - (S.loadedAt || nowMs())));
    S.diag = { stationaryMs: 0, navigatingMs: 0, fightingMs: 0, waitingMs: 0, loadingMs: S.loadingMs, failedMs: 0, failedCount: 0 };
    S.stats = { kills: 0, checkpointsHit: 0, fails: 0 };
    void gs;
  }

  /* Called by game.startRun at the end of every run that carries opts.speedrun. */
  function onRunStart(sr) {
    if (!sr) return;
    const cat = catById(sr.category);
    const difficulty = cat.hardcore ? "hardcore" : (sr.difficulty === "hard" ? "hard" : "normal");
    S.run = { category: cat.id, difficulty, practiceId: sr.practiceId || null, seed: SPEED_SEED };
    S.pbKey = pbKey(cat.id, difficulty);
    S.pb = loadPBs()[S.pbKey] || null;
    S.phase = "ready";
    S.readyTotal = sr.practiceId ? PRACTICE_READY_MS : READY_MS;
    S.readyMs = S.readyTotal;
    S.readyEndAt = nowMs() + S.readyTotal;
    S.elapsedBase = 0;
    S.paused = false;
    S.splits = [];
    S.nextSplitIndex = 0;
    S.invalidReason = null;
    S.lastResult = null;
    S.failedAt = 0;
    S.restoredAi = S.restoredAi || false;
    S.tickAt = nowMs();
    setupWorldForRun();
    S.splitDefs = splitList();
    showHud();
    applyPlacement();
    updateHud(true);
  }

  /* Called by game.stopRun when a run is left without finishing. */
  function onRunStopped() {
    if (S.phase === "ready" || S.phase === "running") {
      S.phase = "idle";
      hideHud();
      hideCountdown();
      restoreAi();
    } else if (S.phase === "idle") {
      hideHud();
    }
  }
  function restoreAi() {
    if (S.restoredAi && E().settings) {
      S.restoredAi = false;
      try { E().setSetting("aiControl", true, { silent: true }); } catch (e) { E().settings.aiControl = true; }
      if (NS.ai && NS.ai.setEnabled) { try { NS.ai.setEnabled(true, { silent: true }); } catch (e) { /* optional */ } }
    }
  }
  function clearRunState() {
    S.phase = "idle";
    S.run = null;
    hideHud();
    hideCountdown();
    restoreAi();
  }

  /* ================================================================== *\
   * Start / restart / practice
   * ================================================================== */
  function start(category, difficulty, options) {
    const opts = options || {};
    const cat = catById(category || prefs.category);
    const diff = cat.hardcore ? "hardcore" : ((difficulty || prefs.difficulty) === "hard" ? "hard" : "normal");
    prefs.category = cat.id;
    prefs.difficulty = diff === "hard" ? "hard" : "normal";
    savePrefs();
    hideResult();
    hideDeath();
    if (NS.ops && NS.ops.closeReplay) { /* not open during runs */ }
    S.run = { category: cat.id, difficulty: diff, practiceId: opts.practiceId || null, seed: SPEED_SEED };
    S.loadedAt = nowMs();
    if (NS.shell && NS.shell.enterRunStage) NS.shell.enterRunStage();
    if (opts.practiceId) {
      const cp = practiceCheckpoint(opts.practiceId);
      G().startRun({
        seed: SPEED_SEED,
        checkpoint: cp,
        speedrun: { category: cat.id, difficulty: diff, practiceId: opts.practiceId, seed: SPEED_SEED }
      });
    } else {
      G().startRun({
        seed: SPEED_SEED,
        speedrun: { category: cat.id, difficulty: diff, practiceId: null, seed: SPEED_SEED }
      });
    }
    NS.audio.sfx("uiAccept");
  }
  function retry() {
    if (!S.run) return;
    start(S.run.category, S.run.difficulty, { practiceId: S.run.practiceId || undefined });
  }
  function abandonForMenu() {
    if (S.phase === "ready" || S.phase === "running") {
      G().stopRun(); /* calls onRunStopped -> hides HUD + restores AI */
    }
    S.phase = S.phase === "done" ? "done" : "idle";
  }

  /* ================================================================== *\
   * Practice sections (fixed seed preview)
   * ================================================================== */
  let previewCache = null;
  function previewSections() {
    if (previewCache) return previewCache;
    try {
      if (!W() || !W().state) return [];
      W().beginRun(SPEED_SEED, {});
      pregenerate();
      const cps = W().checkpoints().filter((cp) => cp.x < BOSS_TRIGGER).map((cp) => ({ x: cp.x, y: cp.y, index: cp.index }));
      const list = [{ id: "start", label: "Area 1 - Start", x: 0, index: 0 }];
      for (const cp of cps) list.push({ id: `cp${cp.index}`, label: `Checkpoint ${cp.index} (x ${Math.round(cp.x)})`, x: cp.x, index: cp.index });
      list.push({ id: "gate", label: "Gate Approach (x 3440)", x: BOSS_AT + 40, index: cps.length + 1 });
      list.push({ id: "twin", label: "Evil Twin Arena (x 3920)", x: BOSS_AT + 520, index: cps.length + 2 });
      previewCache = list;
    } catch (e) { return []; }
    return previewCache;
  }
  function practiceCheckpoint(id) {
    const list = previewSections();
    const sec = list.find((x) => x.id === id) || list[0];
    /* regenerating via startRun -> applyCheckpoint: x is the only positional input needed */
    if (id === "twin") {
      return { seed: SPEED_SEED, loop: 1, score: 0, hp: 100, weapon: "ar", x: BOSS_TRIGGER + 20, index: sec.index, practiceBoss: true };
    }
    return { seed: SPEED_SEED, loop: 1, score: 0, hp: 100, weapon: "ar", x: sec.x, index: sec.index };
  }

  /* ================================================================== *\
   * Per-frame tick (called from game.update before simulation)
   * ================================================================== */
  function tick(dt) {
    if (!S.run) return false;
    const now = nowMs();
    if (S.phase === "ready") {
      /* wall-clock countdown: fixed at 2.4 s no matter how low the FPS is */
      S.readyMs = Math.max(0, (S.readyEndAt || now) - now);
      updateCountdown();
      if (S.readyMs <= 0) {
        S.phase = "running";
        S.startPerf = now;
        S.lastTick = now;
        S.elapsedBase = 0;
        S.tickAt = now;
        S.diag.loadingMs = S.loadingMs;
        S.readyMs = 0;
        hideCountdown();
        flashGo();
        updateHud(true);
      }
      return false;
    }
    if (S.phase !== "running") return false;
    const gs = G().state;
    if (gs.paused) return false;
    const activeDt = Math.min(0.25, Math.max(0, (now - S.lastTick) / 1000));
    S.lastTick = now;
    S.lastTickAt = now;
    const elapsed = elapsedNow(now);

    /* Speedrun Diagnostics: exclusive time buckets that sum to active time */
    const player = G().player();
    const enemies = C().enemies ? C().enemies() : [];
    const fighting = gs.phase === "boss" || !!gs.boss || enemies.some((e) => !e.dead && Math.abs(e.x - player.x) < 650);
    if (gs.phase === "gate") S.diag.waitingMs += activeDt * 1000;
    else if (fighting) S.diag.fightingMs += activeDt * 1000;
    else if (Math.abs(player.vx || 0) < 25) S.diag.stationaryMs += activeDt * 1000;
    else S.diag.navigatingMs += activeDt * 1000;

    /* failed interaction timing: failed input -> next productive event */
    if (S.failedAt > 0) {
      const productive = (gs.kills || 0) > S.lastKills ||
        (gs.checkpointIndex || 0) > S.lastCheckpointHits ||
        S.collected.length > (S._lastCollected || 0) ||
        S.splits.length !== (S._lastSplits || 0);
      if (productive) {
        S.diag.failedMs += Math.min(3000, Math.max(0, now - S.failedAt));
        S.failedAt = 0;
      }
    }
    /* passive failed-input detection (reload with full mag / no reserve,
       push or grab without a valid target). Does not consume input. */
    if (E().wasJustPressed) {
      if (E().wasJustPressed("reload")) {
        const w = C().WEAPONS[player.weapon]; const a = player.ammo[player.weapon];
        if (a && w && (player.reloading > 0 || a.mag >= w.mag || a.reserve <= 0)) noteFailedInteraction("reload");
      }
      if (E().wasJustPressed("push")) {
        const near = enemies.some((e) => !e.dead && Math.abs(e.x - player.x) < 70 && Math.abs(e.y - player.y) < 60);
        if (!near) noteFailedInteraction("push");
      }
      if (E().wasJustPressed("grab")) {
        const shieldTarget = enemies.some((e) => (e.downed || e.dead) && (e.ragdoll || e.corpse));
        if (!shieldTarget) noteFailedInteraction("grab");
      }
    }

    /* splits: every reached split is recorded independently; the final
       Boss Down split is added in finish() at the exact stop time. */
    S.splitDefs = splitList();
    for (const sp of S.splitDefs) {
      if (sp.final || S.splits.some((x) => x.id === sp.id)) continue;
      if (splitReached(sp, gs, player)) recordSplit(sp, elapsed);
    }
    let nextIdx = 0;
    while (nextIdx < S.splitDefs.length && S.splits.some((x) => x.id === S.splitDefs[nextIdx].id)) nextIdx += 1;
    S.nextSplitIndex = nextIdx;
    /* integrity checks for Glitchless and all categories */
    checkIntegrity(player, gs);

    S.lastKills = gs.kills || 0;
    S.lastCheckpointHits = gs.checkpointIndex || 0;
    S._lastCollected = S.collected.length;
    S._lastSplits = S.splits.length;
    updateHud(false, now);
    return true;
  }

  function splitReached(sp, gs, player) {
    if (sp.id === "collect") return catById(S.run.category).collectibles && S.requiredTotal > 0 && S.collected.length >= S.requiredTotal;
    if (sp.id === "clear") return gs.phase === "clear";
    if (gs.phase === "clear") return true;
    if (sp.x !== undefined) return gs.distance >= sp.x;
    if (sp.cpX !== undefined) return gs.distance >= sp.cpX || (gs.checkpointIndex || 0) >= 1;
    if (sp.phase === "gate") return gs.phase === "gate" || gs.phase === "boss";
    if (sp.phase === "boss") return gs.phase === "boss" || !!gs.boss;
    void player;
    return false;
  }
  function recordSplit(sp, cumulativeMs) {
    const pb = S.pb && S.pb.splits ? S.pb.splits.find((x) => x.id === sp.id) : null;
    const pbMs = pb ? pb.ms : null;
    const entry = { id: sp.id, name: sp.name, ms: Math.round(cumulativeMs), delta: pbMs === null ? null : Math.round(cumulativeMs - pbMs), pbMs };
    S.splits.push(entry);
    S.lastSplitDelta = entry.delta;
    return entry;
  }
  function checkIntegrity(player, gs) {
    if (S.invalidReason) return;
    const bad = (msg) => { S.invalidReason = msg; };
    if (!isFinite(player.x) || !isFinite(player.y) || !isFinite(player.vx) || !isFinite(player.vy)) { bad("Invalid player position (not finite)"); return; }
    if (Math.abs(player.vx) > 1500 || Math.abs(player.vy) > 2400) { bad(`Impossible movement speed (vx ${Math.round(player.vx)}, vy ${Math.round(player.vy)})`); return; }
    if (!gs.dead && player.y > W().constants.BASE_Y + 420) { bad("Out-of-bounds fall below the city"); return; }
    if (!gs.dead && player.x < -1500) { bad("Out-of-bounds position behind the start"); return; }
  }
  function noteFailedInteraction(reason) {
    S.diag.failedCount += 1;
    if (S.phase === "running" && !S.failedAt) S.failedAt = nowMs();
  }
  function onPickup(pk) {
    if (S.phase !== "running" && S.phase !== "ready") return;
    if (!pk || !S.required[pk.id]) return;
    if (S.collected.indexOf(pk.id) < 0) S.collected.push(pk.id);
  }

  /* ================================================================== *\
   * Pause hooks
   * ================================================================== */
  function onPause() {
    if (S.phase !== "running" || S.paused) return;
    const now = nowMs();
    S.elapsedBase = elapsedNow(now);
    S.paused = true;
    S.lastTick = now;
    updateHud(true, now);
  }
  function onResume() {
    if (S.phase !== "running" || !S.paused) return;
    const now = nowMs();
    S.paused = false;
    S.startPerf = now;
    S.lastTick = now;
    updateHud(true, now);
  }

  /* ================================================================== *\
   * Finish / death
   * ================================================================== */
  function isRunning() { return !!S.run && (S.phase === "running" || S.phase === "ready"); }
  function isActiveRun() { return !!S.run; }

  function finish(stats) {
    if (!S.run || S.phase === "done") return S.lastResult;
    const now = nowMs();
    if (S.failedAt > 0) {
      S.diag.failedMs += Math.min(3000, Math.max(0, now - S.failedAt));
      S.failedAt = 0;
    }
    if (S.phase === "running") S.elapsedBase = elapsedNow(now);
    const ms = Math.round(S.elapsedBase);
    S.phase = "done";
    /* final split must be recorded at the exact stop time */
    const defs = splitList();
    const lastDef = defs[defs.length - 1];
    if (!S.splits.some((s) => s.id === lastDef.id)) recordSplit(lastDef, ms);
    /* 100%: collectibles must be complete before the boss kill counts */
    const cat = catById(S.run.category);
    const missingCollect = cat.collectibles && !S.run.practiceId ? Math.max(0, S.requiredTotal - S.collected.length) : 0;
    const cpTotal = cat.checkpoints ? S.checkpoints.length : 0;
    const cpHit = S.checkpoints.filter((cp) => cp.hit).length;
    const missingCheckpoints = Math.max(0, cpTotal - cpHit);
    let valid = true;
    let reason = null;
    if (S.invalidReason) { valid = false; reason = S.invalidReason; }
    else if (missingCollect > 0) { valid = false; reason = `Missed ${missingCollect} of ${S.requiredTotal} required collectible(s)`; }
    else if (missingCheckpoints > 0) { valid = false; reason = `Missed ${missingCheckpoints} of ${cpTotal} required checkpoint(s)`; }
    const completed = valid;
    const practice = !!S.run.practiceId;
    let isNewBest = false;
    const prev = S.pb;
    const gs = G().state;
    const diag = Object.assign({}, S.diag, { loadingMs: S.loadingMs });
    if (completed && !practice) {
      if (!prev || ms < prev.ms) {
        isNewBest = true;
        const pbs = loadPBs();
        pbs[pbKey(S.run.category, S.run.difficulty)] = {
          ms, at: new Date().toISOString(), category: S.run.category, difficulty: S.run.difficulty,
          splits: S.splits.map((s) => ({ id: s.id, name: s.name, ms: s.ms })),
          version: VERSION
        };
        storageSet("speedrunPBs", pbs);
        S.pb = pbs[pbKey(S.run.category, S.run.difficulty)];
      }
    }
    const entry = {
      id: `sr-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`,
      at: new Date().toISOString(), category: S.run.category, difficulty: S.run.difficulty,
      practice, ms, completed, valid, invalidReason: reason, isNewBest,
      splits: S.splits, diagnostics: diag,
      stats: { kills: gs.kills || 0, score: stats && stats.score || gs.score || 0, checkpointsHit: cpHit, checkpointsTotal: S.checkpoints.length, collectibles: S.collected.length, collectiblesTotal: S.requiredTotal, seed: SPEED_SEED }
    };
    if (!practice) {
      const hist = loadHistory();
      hist.unshift(entry);
      if (hist.length > MAX_HISTORY) hist.length = MAX_HISTORY;
      storageSet("speedrunHistory", hist);
    }
    /* PROFILE UPDATE: valid non-practice clears feed the unlock chain.
       Clears of the HARDCORE category count as hardcore speedrun sessions;
       two of them (2/2) unlock the XP SHOP and everything else. */
    if (completed && !practice && NS.profile && NS.profile.noteSpeedrunClear) {
      try {
        entry.profile = NS.profile.noteSpeedrunClear(!!cat.hardcore);
        const ns = entry.profile && entry.profile.sessions;
        if (cat.hardcore && ns !== undefined && NS.diagnostics) {
          NS.diagnostics.announce(`HARDCORE SPEEDRUN SESSION ${ns}/2 CLEARED`);
        }
      } catch (error) { /* profile must never break a run */ }
    }
    S.lastResult = entry;
    S.phase = "done";
    hideCountdown();
    hideHud();
    showResult(entry);
    restoreAi();
    return entry;
  }

  function onDeath(stats) {
    if (!S.run || S.phase === "done") return null;
    const now = nowMs();
    const ms = Math.round(elapsedNow(now));
    if (S.failedAt > 0) {
      S.diag.failedMs += Math.min(3000, Math.max(0, now - S.failedAt));
      S.failedAt = 0;
    }
    const practice = !!S.run.practiceId;
    const gs = G().state;
    const entry = {
      id: `sr-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`,
      at: new Date().toISOString(), category: S.run.category, difficulty: S.run.difficulty,
      practice, ms, completed: false, valid: false, invalidReason: `Died at x=${Math.round(gs.distance || 0)}`,
      isNewBest: false, splits: S.splits.slice(),
      diagnostics: Object.assign({}, S.diag, { loadingMs: S.loadingMs }),
      stats: { kills: gs.kills || 0, score: gs.score || 0, checkpointsHit: S.checkpoints.filter((cp) => cp.hit).length, checkpointsTotal: S.checkpoints.length, collectibles: S.collected.length, collectiblesTotal: S.requiredTotal, seed: SPEED_SEED }
    };
    if (!practice) {
      const hist = loadHistory();
      hist.unshift(entry);
      if (hist.length > MAX_HISTORY) hist.length = MAX_HISTORY;
      storageSet("speedrunHistory", hist);
    }
    S.lastResult = entry;
    S.phase = "done";
    hideCountdown();
    hideHud();
    restoreAi();
    void stats;
    return entry;
  }

  /* ================================================================== *\
   * HUD
   * ================================================================== */
  function $(id) { return document.getElementById(id); }
  function showHud() {
    const hud = $("speedRunHud");
    if (hud) { hud.classList.remove("hidden"); hud.dataset.phase = S.phase; }
    document.body.classList.add("speed-hud-live");
  }
  function hideHud() {
    const hud = $("speedRunHud");
    if (hud) hud.classList.add("hidden");
    document.body.classList.remove("speed-hud-live");
  }
  function hideCountdown() { const c = $("speedCountdown"); if (c) c.classList.add("hidden"); }
  function flashGo() {
    const c = $("speedCountdown");
    if (!c) return;
    c.textContent = "GO";
    c.classList.remove("hidden");
    c.classList.add("go");
    window.setTimeout(() => { if (S.phase === "running") c.classList.add("fade"); }, 200);
    window.setTimeout(() => { if (c.textContent === "GO") c.classList.add("hidden"); c.classList.remove("go", "fade"); }, 900);
  }
  function updateCountdown() {
    const c = $("speedCountdown");
    if (!c) return;
    const total = Math.max(0, S.readyMs / 1000);
    const n = Math.ceil(total);
    c.classList.remove("hidden", "go", "fade");
    c.textContent = total <= 0.35 ? "GO" : String(Math.max(1, n));
  }
  function applyPlacement() {
    const hud = $("speedRunHud");
    if (!hud) return;
    for (const p of PLACEMENTS) hud.classList.remove(`placement-${p.id}`);
    hud.classList.add(`placement-${prefs.placement}`);
    document.body.dataset.speedPlacement = prefs.placement;
  }
  function liveDelta() {
    if (!S.pb || !S.pb.splits) return null;
    if (S.splits.length) {
      const last = S.splits[S.splits.length - 1];
      if (last.delta !== null && last.delta !== undefined) return last.delta;
      return null;
    }
    return null;
  }
  function updateHud(force, now) {
    if (S.phase === "idle") return;
    const t = now === undefined ? nowMs() : now;
    const run = S.run;
    if (!run) return;
    const cat = catById(run.category), diff = diffById(run.difficulty);
    const clock = $("speedClock"), status = $("speedStatus"), cur = $("speedCurrentSplit"), pbEl = $("speedPb"), diffEl = $("speedDiff");
    const clockTxt = S.phase === "ready" ? fmt(0) : fmt(elapsedNow(t));
    if (clock) { if (clock.textContent !== clockTxt) clock.textContent = clockTxt; }
    const ready = S.phase === "ready";
    const statusTxt = ready ? `READY · STARTS IN ${(Math.max(0, S.readyMs / 1000)).toFixed(1)}s`
      : S.paused ? "PAUSED · TIMER STOPPED"
      : S.phase === "done" ? "RUN FINISHED"
      : `RUN IN PROGRESS · ${cat.name.toUpperCase()} · ${diff.name}${run.practiceId ? " · PRACTICE" : ""}`;
    if (status) { if (status.textContent !== statusTxt) status.textContent = statusTxt; }
    const defs = S.splitDefs && S.splitDefs.length ? S.splitDefs : splitList();
    const next = defs[S.nextSplitIndex] || defs[defs.length - 1];
    let curTxt = next ? next.name : "-";
    if (cat.collectibles && !run.practiceId) curTxt += ` · COLLECTIBLES ${S.collected.length}/${S.requiredTotal}`;
    if (cur) { if (cur.textContent !== curTxt) cur.textContent = curTxt; }
    const pbTxt = S.pb ? fmt(S.pb.ms) : (run.practiceId ? "NOT TRACKED IN PRACTICE" : "NO PB YET");
    if (pbEl) { if (pbEl.textContent !== pbTxt) pbEl.textContent = pbTxt; }
    const d = liveDelta();
    const diffTxt = d === null ? (S.pb ? "— (first split pending)" : "—") : fmtDelta(d);
    if (diffEl) { if (diffEl.textContent !== diffTxt) diffEl.textContent = diffTxt; diffEl.className = d === null ? "" : (d <= 0 ? "gain" : "loss"); }
    const splitsEl = $("speedSplits");
    if (splitsEl && (force || S._hudSplits !== S.splits.length)) {
      S._hudSplits = S.splits.length;
      splitsEl.innerHTML = S.splits.map((s) => {
        const cls = s.delta === null ? "" : (s.delta <= 0 ? "gain" : "loss");
        return `<div class="speed-split-row"><span>${escapeHtml(s.name)}</span><b>${fmt(s.ms)}</b><i class="${cls}">${s.delta === null ? "—" : fmtDelta(s.delta)}</i></div>`;
      }).join("");
    }
    const roster = $("speedHudRoster");
    if (roster && (force || S._hudRosterTs !== Math.floor(t / 250))) {
      S._hudRosterTs = Math.floor(t / 250);
      roster.innerHTML = cat.collectibles && !run.practiceId
        ? `<span>COL ${S.collected.length}/${S.requiredTotal}</span><span>KILLS ${G().state.kills || 0}</span><span>X ${Math.round(G().state.distance || 0)}</span>`
        : `<span>KILLS ${G().state.kills || 0}</span><span>X ${Math.round(G().state.distance || 0)}</span>`;
    }
  }

  /* ================================================================== *\
   * Result screen
   * ================================================================== */
  function diagRows(d) {
    const total = (d.stationaryMs + d.navigatingMs + d.fightingMs + d.waitingMs) || 1;
    const row = (label, ms, extra) => `<div class="sr-diag-row"><span>${label}</span><div class="sr-bar"><i style="width:${Math.min(100, (ms / total) * 100).toFixed(1)}%"></i></div><b>${fmt(ms)}</b><em>${extra || ""}</em></div>`;
    return `
      ${row("Stationary", d.stationaryMs, `${Math.round((d.stationaryMs / total) * 100)}%`)}
      ${row("Navigating", d.navigatingMs, `${Math.round((d.navigatingMs / total) * 100)}%`)}
      ${row("Fighting", d.fightingMs, `${Math.round((d.fightingMs / total) * 100)}%`)}
      ${row("Waiting for objectives", d.waitingMs, `${Math.round((d.waitingMs / total) * 100)}%`)}
      ${row("Lost to failed interactions", d.failedMs, `${d.failedCount} failed input${d.failedCount === 1 ? "" : "s"}`)}
      <div class="sr-diag-row note"><span>Loading (outside timer)</span><div class="sr-bar"><i style="width:0%"></i></div><b>${fmt(d.loadingMs)}</b><em>setup + world build</em></div>`;
  }
  function showResult(entry) {
    const body = $("speedResultBody");
    const screen = $("speedResultScreen");
    if (!screen || !body) return;
    const cat = catById(entry.category), diff = diffById(entry.difficulty);
    const pb = loadPBs()[pbKey(entry.category, entry.difficulty)];
    const head = entry.completed
      ? (entry.practice ? "PRACTICE COMPLETE" : (entry.isNewBest ? "NEW PERSONAL BEST" : "RUN COMPLETE"))
      : "RUN INVALID / INCOMPLETE";
    body.innerHTML = `
      <div class="sr-result-head ${entry.completed ? "ok" : "bad"}">
        <div>
          <div class="sr-result-kicker">${escapeHtml(cat.name.toUpperCase())} · ${escapeHtml(diff.name)}${entry.practice ? " · PRACTICE" : ""}</div>
          <div class="sr-result-title">${head}</div>
          ${entry.invalidReason ? `<div class="sr-invalid">${escapeHtml(entry.invalidReason)}</div>` : ""}
        </div>
        <div class="sr-result-time">${fmt(entry.ms)}</div>
      </div>
      ${entry.practice ? `<p class="menu-hint dim" style="text-align:left">Practice runs do not count for personal bests or run history.</p>` : ""}
      <div class="sr-result-grid">
        <div><span>PERSONAL BEST</span><b>${pb ? fmt(pb.ms) : "—"}</b></div>
        <div><span>KILLS / SCORE</span><b>${entry.stats.kills} / ${entry.stats.score}</b></div>
        <div><span>CHECKPOINTS</span><b>${entry.stats.checkpointsHit}/${entry.stats.checkpointsTotal}</b></div>
        <div><span>COLLECTIBLES</span><b>${entry.stats.collectibles}/${entry.stats.collectiblesTotal}</b></div>
      </div>
      <div class="sr-two-col">
        <div>
          <h3 class="panel-title" style="font-size:13px">SPLITS</h3>
          <div class="sr-table-wrap"><table class="diag-table sr-table"><thead><tr><th>Split</th><th>Time</th><th>vs PB</th></tr></thead><tbody>
            ${entry.splits.map((s) => `<tr><td>${escapeHtml(s.name)}</td><td>${fmt(s.ms)}</td><td class="${s.delta === null || s.delta === undefined ? "" : s.delta <= 0 ? "gain" : "loss"}">${s.delta === null || s.delta === undefined ? "—" : fmtDelta(s.delta)}</td></tr>`).join("") || `<tr><td colspan="3">No splits reached.</td></tr>`}
          </tbody></table></div>
        </div>
        <div>
          <h3 class="panel-title" style="font-size:13px">SPEEDRUN DIAGNOSTICS</h3>
          ${diagRows(entry.diagnostics)}
          <p class="menu-hint dim" style="text-align:left">Stationary + Navigating + Fighting + Waiting equal the measured run time. Failed interactions measure the wait from a failed reload/push/grab input to the next productive event.</p>
        </div>
      </div>
      <div class="modal-actions sr-actions">
        <button type="button" class="menu-btn primary" id="speedResultRestart">RESTART RUN</button>
        <button type="button" class="menu-btn" id="speedResultBack">SPEEDRUN MENU</button>
        <button type="button" class="menu-btn" id="speedResultMenu">MAIN MENU</button>
      </div>`;
    if (NS.shell && NS.shell.enterRunStage) { /* keep game hidden below */ }
    const stage = $("gameStage"); if (stage) stage.classList.add("hidden");
    if (NS.hud && NS.hud.setVisible) NS.hud.setVisible(false);
    else { const hud = $("hud"); if (hud) hud.classList.add("hidden"); }
    hideHud();
    screen.classList.remove("hidden");
    bindResultButtons();
  }
  function bindResultButtons() {
    const r = $("speedResultRestart"); if (r) r.onclick = () => retry();
    const b = $("speedResultBack"); if (b) b.onclick = () => backToSpeedrun();
    const m = $("speedResultMenu"); if (m) m.onclick = () => { hideResult(); clearRunState(); if (NS.shell && NS.shell.enterMenu) NS.shell.enterMenu(); };
  }
  function hideResult() { const s = $("speedResultScreen"); if (s) s.classList.add("hidden"); }
  function hideDeath() { const s = $("deathScreen"); if (s) s.classList.add("hidden"); }
  function backToSpeedrun() {
    hideResult();
    clearRunState();
    prefs = loadPrefs();
    if (NS.shell && NS.shell.openSpeedrun) NS.shell.openSpeedrun();
  }

  /* ================================================================== *\
   * Speedrun menu UI
   * ================================================================== */
  function renderScreen() {
    const body = $("speedrunBody");
    if (!body) return;
    prefs = loadPrefs();
    const cat = catById(prefs.category);
    const diff = diffById(cat.hardcore ? "hardcore" : prefs.difficulty);
    const pbs = loadPBs();
    const hist = loadHistory();
    const key = pbKey(cat.id, diff.id);
    const pb = pbs[key];
    const sections = previewSections();
    const catCards = CATEGORIES.map((c) => `
      <button type="button" class="sr-cat ${c.id === cat.id ? "active" : ""}" data-action="category" data-id="${c.id}" style="--cat-accent:${c.accent}">
        <span class="sr-cat-name">${escapeHtml(c.name)}</span>
        <span class="sr-cat-tag">${escapeHtml(c.tag)}</span>
        <span class="sr-cat-desc">${escapeHtml(c.desc)}</span>
      </button>`).join("");
    const diffBtns = cat.hardcore
      ? `<button type="button" class="diag-btn active" disabled>HARDCORE (LOCKED)</button>`
      : DIFFICULTIES.filter((d) => d.id !== "hardcore").map((d) => `<button type="button" class="diag-btn ${d.id === diff.id ? "active" : ""}" data-action="difficulty" data-id="${d.id}">${d.name}</button>`).join("");
    const placeBtns = PLACEMENTS.map((p) => `<button type="button" class="diag-btn ${p.id === prefs.placement ? "active" : ""}" data-action="placement" data-id="${p.id}">${p.name}</button>`).join("");
    const localRows = Object.entries(pbs).map(([k, v]) => {
      const [cid, did] = k.split("|");
      const c = CATEGORIES.find((x) => x.id === cid), d = DIFFICULTIES.find((x) => x.id === did);
      if (!c || !d) return "";
      return `<tr><td>${escapeHtml(c.name)}</td><td>${escapeHtml(d.name)}</td><td>${fmt(v.ms)}</td><td>${escapeHtml((v.at || "").slice(0, 16).replace("T", " "))}</td></tr>`;
    }).join("");
    const histRows = hist.length ? hist.map((h) => {
      const c = catById(h.category), d = diffById(h.difficulty);
      return `<details class="sr-history-item">
        <summary>
          <span class="sr-hist-status ${h.completed ? "ok" : "bad"}">${h.practice ? "PRACTICE" : h.completed ? (h.isNewBest ? "PB" : "CLEAR") : "FAIL"}</span>
          <span class="sr-hist-cat">${escapeHtml(c.name)} · ${escapeHtml(d.name)}</span>
          <b>${fmt(h.ms)}</b>
          <span class="dim">${escapeHtml((h.at || "").slice(0, 16).replace("T", " "))}</span>
        </summary>
        <div class="sr-history-detail">
          ${h.invalidReason ? `<p class="warn">${escapeHtml(h.invalidReason)}</p>` : "<p class=\"dim\">Completed run.</p>"}
          <div class="sr-history-splits">${(h.splits || []).map((s) => `<span>${escapeHtml(s.name)} <b>${fmt(s.ms)}</b>${s.delta === null || s.delta === undefined ? "" : ` <i class="${s.delta <= 0 ? "gain" : "loss"}">${fmtDelta(s.delta)}</i>`}</span>`).join("") || "<span class=\"dim\">No splits.</span>"}</div>
          <p class="dim">Stationary ${fmt(h.diagnostics.stationaryMs)} · Navigation ${fmt(h.diagnostics.navigatingMs)} · Fighting ${fmt(h.diagnostics.fightingMs)} · Waiting ${fmt(h.diagnostics.waitingMs)} · Failed interactions ${fmt(h.diagnostics.failedMs)} (${h.diagnostics.failedCount}) · Loading ${fmt(h.diagnostics.loadingMs)}</p>
        </div>
      </details>`;
    }).join("") : `<p class="menu-hint dim">No runs recorded yet. Finish a run to fill the history.</p>`;
    const practiceRows = sections.map((s, i) => `<button type="button" class="sr-practice-btn" data-action="practice" data-id="${escapeHtml(s.id)}"><b>${escapeHtml(s.label)}</b><span>PRACTICE</span></button>`).join("");
    const cp = sections.find((s) => s.id.startsWith("cp"));
    body.innerHTML = `
      <div class="sr-top">
        <div class="sr-hero">
          <div class="sr-kicker">DEDICATED MODE · FIXED SEED ${SPEED_SEED} · MANUAL CONTROL ONLY</div>
          <div class="sr-pb-line"><span>PERSONAL BEST — ${escapeHtml(cat.name.toUpperCase())} · ${escapeHtml(diff.name)}</span><b id="srPbBig">${pb ? fmt(pb.ms) : "NO TIME YET"}</b></div>
          <p class="menu-hint dim" style="text-align:left">Every attempt uses one fixed city seed, pre-generated to the boss arena, with weather events pinned to CLEAR. Objectives, checkpoints and collectibles sit in the same place each run. The autopilot is switched off. Randomness in combat stays, but no random weather, loading screen or layout change can delay a run.</p>
        </div>
        <div class="sr-start-box">
          <button type="button" class="menu-btn primary sr-start-btn" data-action="start" id="btnSpeedrunStart">START SPEEDRUN</button>
          <div class="sr-diff-row"><span class="hud-label">DIFFICULTY</span>${diffBtns}</div>
          <p class="menu-hint dim" style="text-align:left">${escapeHtml(diff.descend)} ${diff.id === "hardcore" ? "Armor shards are disabled." : ""} Best times are saved per category and difficulty.</p>
        </div>
      </div>
      <h3 class="panel-title" style="font-size:13px">CATEGORY</h3>
      <div class="sr-cats">${catCards}</div>
      <div class="sr-rule-line"><b>${escapeHtml(cat.name)} rules:</b> ${escapeHtml(cat.rules)}</div>
      <div class="sr-two-col">
        <div>
          <h3 class="panel-title" style="font-size:13px">ROUTE &amp; OBJECTIVES OVERVIEW</h3>
          <ol class="sr-route">
            <li><b>Start</b> at x 0 on the launch slab. Timer starts at GO after a short READY countdown (not counted).</li>
            <li><b>Area 2</b> at x 1200 — first split.</li>
            <li><b>${cp ? `Checkpoint ${cp.index}` : "Checkpoint"}</b>${cp ? ` near x ${Math.round(cp.index ? (previewCache.find((s) => s.index === cp.index) || {}).x || 0 : 0)}` : ""} — checkpoint split.</li>
            ${cat.collectibles ? `<li><b>All collectibles</b> — every pickup (coins, power cubes, secret caches, hearts, ammo, armor shards, weapon caches) with x ≤ ${BOSS_TRIGGER}. The exact count for this seed is shown when the run starts.</li>` : ""}
            <li><b>The Gate</b> — phase changes at x ${BOSS_AT}.</li>
            <li><b>Evil Twin</b> — boss spawns after x ${BOSS_TRIGGER}. Its location is triggered by the same distance every run.</li>
            <li><b>Boss Down</b> — timer stops when the Evil Twin's HP reaches 0.</li>
          </ol>
          <p class="menu-hint dim" style="text-align:left">Advanced movement is optional: momentum, air-turn, mantling, slides, dashes, double jumps and roof shortcuts all save real time. No route is forced.</p>
        </div>
        <div>
          <h3 class="panel-title" style="font-size:13px">TIMER PLACEMENT</h3>
          <div class="sr-btn-row" id="srPlacementRow">${placeBtns}</div>
          <p class="menu-hint dim" style="text-align:left">The in-run timer follows this corner. Restart-run is always available on the timer panel and in the pause menu.</p>
          <h3 class="panel-title" style="font-size:13px;margin-top:14px">CONSISTENCY CHECKLIST</h3>
          <ul class="sr-facts">
            <li>Fixed seed ${SPEED_SEED}; world pre-built to the boss arena.</li>
            <li>Weather pinned to CLEAR; no random storms, fog or wind.</li>
            <li>Timer uses a monotonic clock and stops while paused.</li>
            <li>Same movement, collision and enemy code as the campaign (frame-rate-independent dt).</li>
            <li>All speedrun categories run manually; AI autopilot is disabled.</li>
          </ul>
        </div>
      </div>
      <h3 class="panel-title" style="font-size:13px;margin-top:12px">PRACTICE SECTIONS &amp; CHECKPOINT RESTARTS</h3>
      <p class="menu-hint dim" style="text-align:left">Practice opens the fixed-seed city at a chosen checkpoint or boss arena. A practice timer and Speedrun Diagnostics run as usual, but practice never changes personal bests or run history. Use RESTART RUN on the timer to repeat the section.</p>
      <div class="sr-practice-grid">${practiceRows}</div>
      <div class="sr-two-col" style="margin-top:12px">
        <div>
          <h3 class="panel-title" style="font-size:13px">LOCAL LEADERBOARD — PERSONAL BESTS</h3>
          <div class="sr-table-wrap"><table class="diag-table sr-table"><thead><tr><th>Category</th><th>Difficulty</th><th>Best time</th><th>Set</th></tr></thead><tbody>${localRows || `<tr><td colspan="4">No personal bests yet.</td></tr>`}</tbody></table></div>
          <p class="menu-hint dim" style="text-align:left">Local only. No trustworthy online leaderboard backend exists in this offline project, so no online times are claimed or submitted.</p>
        </div>
        <div>
          <h3 class="panel-title" style="font-size:13px">RUN HISTORY (LAST ${MAX_HISTORY})</h3>
          <div class="sr-history" id="srHistory">${histRows}</div>
        </div>
      </div>`;
    bindBody();
  }
  function bindBody() {
    const body = $("speedrunBody");
    if (!body || body.dataset.bound) return;
    body.dataset.bound = "1";
    body.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-action]");
      if (!btn) return;
      if (NS.audio) NS.audio.unlock();
      const action = btn.dataset.action;
      if (action === "category") {
        prefs.category = btn.dataset.id;
        if (catById(prefs.category).hardcore) prefs.difficulty = "normal";
        savePrefs(); renderScreen();
      } else if (action === "difficulty") {
        prefs.difficulty = btn.dataset.id === "hard" ? "hard" : "normal";
        savePrefs(); renderScreen();
      } else if (action === "placement") {
        prefs.placement = btn.dataset.id;
        savePrefs(); applyPlacement(); renderScreen();
      } else if (action === "start") {
        start(prefs.category, prefs.difficulty);
      } else if (action === "practice") {
        start(prefs.category, prefs.difficulty, { practiceId: btn.dataset.id });
      }
    });
  }

  /* ================================================================== *\
   * Boot bindings (HUD restart, click sounds)
   * ================================================================== */
  function bindStatic() {
    const back = $("speedResultClose");
    if (back && !back.dataset.bound) {
      back.dataset.bound = "1";
      back.addEventListener("click", () => { if (NS.audio) NS.audio.unlock(); backToSpeedrun(); });
    }
    const restart = $("speedRestartHud");
    if (restart && !restart.dataset.bound) {
      restart.dataset.bound = "1";
      restart.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (NS.audio) NS.audio.unlock();
        retry();
      });
    }
  }
  function open() {
    prefs = loadPrefs();
    bindStatic();
    renderScreen();
  }

  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && S.phase === "running") onPause();
    });
  }

  NS.speedrun = {
    version: VERSION,
    CATEGORIES, DIFFICULTIES, PLACEMENTS, SPEED_SEED, BOSS_AT, BOSS_TRIGGER,
    state: () => S,
    prefs: () => prefs,
    open, renderScreen, bindStatic,
    start, retry, startPractice: (id) => start(prefs.category, prefs.difficulty, { practiceId: id }),
    onRunStart, onRunStopped, tick, onPause, onResume, onPickup, noteFailedInteraction,
    isRunning, isActiveRun,
    finish, onDeath, backToSpeedrun, clearRunState,
    elapsedMs: () => elapsedNow(),
    splitDefs: splitList,
    pbs: loadPBs, history: loadHistory,
    formatTime: fmt, formatDelta: fmtDelta
  };
})();
