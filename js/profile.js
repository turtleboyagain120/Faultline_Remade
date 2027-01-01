/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - profile.js  (PROFILE UPDATE)
   Player profile and progression: XP (capped at 20,000), story progress,
   unlock rules, shop inventory, run-only powerups and persistence.

   Persistence has three layers (all local, nothing leaves the machine):
     1. localStorage  "fl3:profile"            (fast cache, read on boot)
     2. IndexedDB     "faultline-profile"      (browser database)
     3. Launcher      GET/POST /api/profile    -> saves/profile.json
                                                + saves/profile.db (SQLite)
   The profile autosaves every second when it changed, and also on
   pagehide / visibilitychange. Without the launcher (plain static server
   or file://) the fetch silently fails and layers 1 + 2 keep the data.

   RESET ALL PROGRESS + RECOVERY SAVE:
     resetAllProgress() makes a recovery snapshot FIRST (profile + records:
     XP, story, unlocks, shop items, stats, 2D/3D records, speedrun PBs,
     checkpoint) and then erases everything back to zero. The snapshot is
     kept on localStorage "fl3:recovery" and, with the launcher, in
     saves/recovery.json (GET/POST /api/recovery). restoreRecovery() puts
     the snapshot back. A later reset never overwrites a real recovery
     save with an empty profile.

   Unlock rules (credits + diagnostics are always open):
     - STORY MODE: 10 sessions. Beating all 10 unlocks EXPERIMENTS + EXTRAS.
     - Regular run (not story): clear loop 6 (get past session 6) unlocks
       SPEEDRUN (the story must also be complete).
     - Hardcore speedrun: beat both sessions (2/2) unlocks the SHOP and
       everything else.
     - EXPERIMENTAL LAB clearance: 4 experiments open with the lab (story
       10/10). 4 hidden extras open after 1 cleared SPEEDRUN session
       (MIRROR MATCH, ZERO-G DRIFT, STORM RUN, VOID DECK); the 3 coolest
       (BLACKOUT, TWIN GAUNTLET, OVERDRIVE) need both HARDCORE SPEEDRUN
       sessions (2/2). Hidden experiments do not show their name or rules.
   Exposed as window.FAULTLINE.profile.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const KEY = "fl3:profile";
  const DB_NAME = "faultline-profile";
  const DB_STORE = "profile";
  const SAVE_MS = 1000;
  const XP_CAP = 20000;
  const OWN_LIMIT = 6;
  const EQUIP_LIMIT = 2;
  const STORY_SESSIONS = 10;
  const REGULAR_LOOP_GOAL = 6;
  const HARDCORE_SESSIONS = 2;
  const CUSTOM_SPEEDRUN_GOAL = 5;
  /* Reset all progress: recovery save lives outside the profile so the wipe
     cannot touch it. PROGRESS_KEYS are the engine storage keys (fl3:*) that
     hold records and run checkpoints; settings and keybinds are NOT erased. */
  const RECOVERY_KEY = "fl3:recovery";
  const PROGRESS_KEYS = ["records", "records3d", "speedrunPBs", "speedrunHistory", "checkpoint", "replayLast"];

  const FEATURE_LABEL = {
    experiments: "EXPERIMENTS", extras: "EXTRAS", speedrun: "SPEEDRUN", shop: "SHOP", customRoof: "ULTIMATE CUSTOM ROOF",
    credits: "CREDITS", diagnostics: "DIAGNOSTICS", story: "STORY MODE", play: "RUN THE CITY",
    settings: "SETTINGS", records: "RECORDS", lab: "ANIMATION LAB", pcreq: "PC REQUIREMENTS", dlc: "THE VAULT"
  };
  const ALWAYS_OPEN = { credits: true, diagnostics: true, story: true, play: true, settings: true, records: true, lab: true, pcreq: true, ai: true };
  const FEATURE_HINT = {
    experiments: "Beat all 10 STORY MODE sessions to unlock the lab.",
    extras: "Beat all 10 STORY MODE sessions to unlock extras.",
    speedrun: "Beat STORY MODE, then get past session 6 in a regular run to unlock SPEEDRUN.",
    shop: "Beat both sessions (2/2) of HARDCORE SPEEDRUN to unlock the SHOP.",
    customRoof: "Beat all 10 STORY MODE sessions and clear 5 SPEEDRUN sessions to unlock the ULTIMATE CUSTOM ROOF.",
    pk_stages: "Beat all 10 STORY MODE sessions. Then the 2 bonus SKYWAY PARKOUR stages STORM GALLERY and ZERO-G KEEP open in the 3D build."
  };
  /* Experimental Lab clearance: 4 experiments open with the lab (story 10/10);
     the other 7 are hidden extras behind SPEEDRUN / hardcore SPEEDRUN. */
  const LAB_LOCK_TIER = {
    mirrorMatch: "speedrun1", zeroGDrift: "speedrun1", stormRun: "speedrun1", voidDeck: "speedrun1",
    blackout: "hardcore", twinGauntlet: "hardcore", overdrive: "hardcore"
  };
  const LAB_TIER_HINT = {
    speedrun1: "Clear 1 SPEEDRUN session to unlock this hidden experiment.",
    hardcore: "Beat both sessions (2/2) of HARDCORE SPEEDRUN to unlock this hidden experiment."
  };

  const clamp = NS.engine.clamp;
  const num = (v, lo, hi, d) => { const n = Number(v); return isFinite(n) ? clamp(n, lo, hi) : d; };
  const strArr = (v, max) => { const out = []; if (Array.isArray(v)) { for (const x of v) { const s = String(x); if (s && out.indexOf(s) < 0) out.push(s); if (out.length >= max) break; } } return out; };

  function fresh() {
    return {
      v: 1,
      xp: 0,
      earnedXp: 0,
      story: { done: 0, complete: false },
      runs: { regularBestLoop: 0, hardcoreSessions: 0, hardcoreComplete: false, storyCleared: 0, speedrunClears: 0 },
      unlocks: { experiments: false, extras: false, speedrun: false, shop: false, customRoof: false, dlc: false, all: false },
      /* THE VAULT (secret DLC, js/vault.js): hidden until the 99 night is
         cleared; trials = cleared trial ids, cosmetics = the 3 secret gifts */
      secret: { dlc: false, trials: {}, cosmetics: { gilded: true, aurora: true, aegis: true } },
      shop: { owned: [], equipped: [] },
      stats: { kills: 0, deaths: 0, loops: 0, runs: 0, storyRuns: 0, storySessions: 0, speedrunRuns: 0, speedrunClears: 0, itemsBought: 0, itemsUsed: 0, xpEvents: 0 },
      lastXp: null,
      createdAt: Date.now(),
      updatedAt: 0
    };
  }

  function sanitize(raw) {
    const base = fresh();
    if (!raw || typeof raw !== "object") return base;
    base.xp = Math.round(num(raw.xp, 0, XP_CAP, 0));
    base.earnedXp = Math.max(base.xp, Math.round(num(raw.earnedXp, 0, 1e9, 0)));
    const st = raw.story || {};
    base.story.done = Math.round(num(st.done, 0, STORY_SESSIONS, 0));
    base.story.complete = base.story.done >= STORY_SESSIONS;
    const rn = raw.runs || {};
    base.runs.regularBestLoop = Math.round(num(rn.regularBestLoop, 0, 999, 0));
    base.runs.hardcoreSessions = Math.round(num(rn.hardcoreSessions, 0, HARDCORE_SESSIONS, 0));
    base.runs.hardcoreComplete = base.runs.hardcoreSessions >= HARDCORE_SESSIONS;
    base.runs.storyCleared = Math.round(num(rn.storyCleared, 0, 999, 0));
    base.runs.speedrunClears = Math.round(num(rn.speedrunClears, 0, 9999, 0));
    const sh = raw.shop || {};
    base.shop.owned = strArr(sh.owned, OWN_LIMIT);
    base.shop.equipped = strArr(sh.equipped, EQUIP_LIMIT).filter((id) => base.shop.owned.indexOf(id) >= 0);
    const stats = raw.stats || {};
    for (const k of Object.keys(base.stats)) base.stats[k] = Math.round(num(stats[k], 0, 1e9, 0));
    const sec = raw.secret && typeof raw.secret === "object" ? raw.secret : {};
    base.secret.dlc = !!sec.dlc;
    const tr = sec.trials && typeof sec.trials === "object" ? sec.trials : {};
    for (const k of Object.keys(tr)) {
      if (/^c(0[1-9]|1[0-9]|20)$/.test(k) && tr[k]) base.secret.trials[k] = true;
    }
    const cos = sec.cosmetics && typeof sec.cosmetics === "object" ? sec.cosmetics : {};
    for (const k of ["gilded", "aurora", "aegis"]) base.secret.cosmetics[k] = cos[k] !== false;
    base.lastXp = raw.lastXp && typeof raw.lastXp === "object" ? { amount: Math.round(num(raw.lastXp.amount, 0, 1e6, 0)), reason: String(raw.lastXp.reason || ""), at: Math.round(num(raw.lastXp.at, 0, 1e15, 0)) } : null;
    base.createdAt = Math.round(num(raw.createdAt, 0, 1e15, Date.now()));
    base.updatedAt = Math.round(num(raw.updatedAt, 0, 1e15, 0));
    return base;
  }

  function refreshUnlocks(p) {
    const s = p || state;
    const prev = { experiments: s.unlocks.experiments, extras: s.unlocks.extras, speedrun: s.unlocks.speedrun, shop: s.unlocks.shop, customRoof: s.unlocks.customRoof };
    s.unlocks.experiments = !!s.story.complete;
    s.unlocks.extras = !!s.story.complete;
    s.unlocks.speedrun = !!s.story.complete && s.runs.regularBestLoop >= REGULAR_LOOP_GOAL;
    s.unlocks.shop = !!s.runs.hardcoreComplete;
    /* ULTIMATE CUSTOM ROOF: all 10 story sessions + 5 cleared SPEEDRUN sessions */
    s.unlocks.customRoof = !!s.story.complete && s.runs.speedrunClears >= CUSTOM_SPEEDRUN_GOAL;
    /* THE VAULT (secret DLC): only js/vault.js sets secret.dlc (99 night) */
    s.unlocks.dlc = !!s.secret.dlc;
    s.unlocks.all = s.unlocks.shop;
    return [prev, s.unlocks];
  }

  /* ------------------------------------------------------------------ *
   * State + runtime
   * ------------------------------------------------------------------ */
  const state = fresh();
  const storage = { localStorage: false, indexedDb: "pending", server: "pending", lastSaveAt: 0, serverFile: null, saves: 0, booted: false };
  let dirty = false;
  let active = [];            /* item ids active in the CURRENT run only */
  let bonusCache = { key: "", value: null };
  let autoTimer = 0;
  let bootPromise = null;
  let recovery = null;        /* recovery snapshot in memory (profile + records) */
  let recoverySource = "";
  let resetDialogBound = false;

  /* Power-up belt (enemy drops): max 2 held power-ups, keys 1/2 select the
     active one, hold V drops the selected one. The selected power-up's fx
     are merged into bonus() so both builds read them through one place. */
  const BELT_MAX = 2;
  const beltState = { slots: [null, null], selected: 0 };
  function beltItem(id) {
    if (!id || !NS.shop || !NS.shop.item) return null;
    try { return NS.shop.item(id) || null; } catch (error) { return null; }
  }
  function beltActiveId() { return beltState.slots[beltState.selected] || null; }

  function bonus() {
    const beltId = beltActiveId();
    const ids = beltId ? active.concat([beltId]) : active;
    const key = ids.join(",");
    if (bonusCache.key === key && bonusCache.value) return bonusCache.value;
    let value = {};
    if (ids.length && NS.shop && NS.shop.fxOf) {
      try { value = NS.shop.fxOf(ids) || {}; } catch (error) { value = {}; }
    }
    bonusCache = { key, value };
    return value;
  }

  function activeIds() { return active.slice(); }
  function isUnlocked(id) {
    if (ALWAYS_OPEN[id]) return true;
    /* hidden lab experiments: "lab:<modeId>" (tiers live in LAB_LOCK_TIER) */
    if (typeof id === "string" && id.indexOf("lab:") === 0) {
      refreshUnlocks();
      if (!state.unlocks.experiments) return false;
      const tier = LAB_LOCK_TIER[id.slice(4)];
      if (!tier) return true;
      if (tier === "speedrun1") return state.runs.speedrunClears >= 1;
      if (tier === "hardcore") return state.runs.hardcoreComplete;
      return true;
    }
    refreshUnlocks();
    /* 3D build (index3d.html): bonus parkour stages follow story completion */
    if (id === "pk_stages") return !!state.story.complete;
    return !!state.unlocks[id];
  }
  function featureHint(id) {
    if (typeof id === "string" && id.indexOf("lab:") === 0) {
      refreshUnlocks();
      if (!state.unlocks.experiments) return FEATURE_HINT.experiments || "";
      const tier = LAB_LOCK_TIER[id.slice(4)];
      return tier ? (LAB_TIER_HINT[tier] || "") : "";
    }
    return FEATURE_HINT[id] || "";
  }

  /* ------------------------------------------------------------------ *
   * Persistence: localStorage + IndexedDB + launcher /api/profile
   * ------------------------------------------------------------------ */
  function loadLocal() {
    try {
      if (typeof localStorage === "undefined") return null;
      const txt = localStorage.getItem(KEY);
      return txt ? JSON.parse(txt) : null;
    } catch (error) { return null; }
  }
  function writeLocal(json) {
    try { localStorage.setItem(KEY, json); storage.localStorage = true; } catch (error) { storage.localStorage = false; }
  }
  function idbOpen() {
    return new Promise((resolve) => {
      try {
        if (typeof indexedDB === "undefined" || !indexedDB) { resolve(null); return; }
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => { const db = req.result; if (db && !db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (error) { resolve(null); }
    });
  }
  function idbRead() {
    return idbOpen().then((db) => new Promise((resolve) => {
      if (!db) { resolve(null); return; }
      try {
        const tx = db.transaction(DB_STORE, "readonly");
        const req = tx.objectStore(DB_STORE).get("main");
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (error) { resolve(null); }
    }));
  }
  function idbWrite(json) {
    return idbOpen().then((db) => new Promise((resolve) => {
      if (!db) { resolve(false); return; }
      try {
        const tx = db.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).put(json, "main");
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (error) { resolve(false); }
    }));
  }
  function serverGet() {
    if (typeof fetch !== "function") return Promise.resolve(null);
    try {
      return fetch("api/profile", { cache: "no-store" }).then((r) => (r && r.ok ? r.json() : null)).catch(() => null);
    } catch (error) { return Promise.resolve(null); }
  }
  function serverPost(payload) {
    if (typeof fetch !== "function") return Promise.resolve(null);
    try {
      return fetch("api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), keepalive: true })
        .then((r) => (r && r.ok ? r.json() : null)).catch(() => null);
    } catch (error) { return Promise.resolve(null); }
  }
  function serverGetRecovery() {
    if (typeof fetch !== "function") return Promise.resolve(null);
    try {
      return fetch("api/recovery", { cache: "no-store" }).then((r) => (r && r.ok ? r.json() : null))
        .then((res) => (res && res.ok && res.recovery && res.recovery.profile ? res.recovery : null)).catch(() => null);
    } catch (error) { return Promise.resolve(null); }
  }
  function serverPostRecovery(snap) {
    if (typeof fetch !== "function") return Promise.resolve(null);
    try {
      return fetch("api/recovery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ format: "faultline-recovery@1", recovery: snap }), keepalive: true })
        .then((r) => (r && r.ok ? r.json() : null)).catch(() => null);
    } catch (error) { return Promise.resolve(null); }
  }

  /* ------------------------------------------------------------------ *
   * Progress helpers + RECOVERY SAVE + RESET ALL PROGRESS
   * ------------------------------------------------------------------ */
  function readKey(key) {
    try { return NS.engine && NS.engine.storageGet ? NS.engine.storageGet(key, undefined) : undefined; } catch (error) { return undefined; }
  }
  function writeKey(key, value) {
    try { if (NS.engine && NS.engine.storageSet) NS.engine.storageSet(key, value); } catch (error) { /* ignore */ }
  }
  function removeKey(key) {
    try {
      if (NS.engine && NS.engine.storageRemove) NS.engine.storageRemove(key);
      else if (typeof localStorage !== "undefined") localStorage.removeItem("fl3:" + key);
    } catch (error) { /* ignore */ }
  }
  function progressKeysPresent() {
    const out = {};
    for (const k of PROGRESS_KEYS) { const v = readKey(k); if (v !== undefined && v !== null) out[k] = v; }
    return out;
  }
  function profileCounts(p) {
    const s = p || state;
    return {
      xp: s.xp, earnedXp: s.earnedXp, storyDone: s.story.done, storyComplete: !!s.story.complete,
      owned: s.shop.owned.length, equipped: s.shop.equipped.length, kills: s.stats.kills,
      unlocks: ["experiments", "extras", "speedrun", "shop", "customRoof", "dlc"].filter((f) => s.unlocks[f])
    };
  }
  function hasProgress(p, keys) {
    const s = p || state;
    const c = profileCounts(s);
    if (c.xp > 0 || c.earnedXp > 0 || c.storyDone > 0 || c.owned > 0 || c.kills > 0 || c.unlocks.length) return true;
    for (const k of Object.keys(s.stats)) if (s.stats[k] > 0) return true;
    if (s.runs.regularBestLoop > 0 || s.runs.hardcoreSessions > 0 || s.runs.storyCleared > 0 || s.runs.speedrunClears > 0) return true;
    const extra = keys === undefined ? progressKeysPresent() : keys;
    return Object.keys(extra).length > 0;
  }
  function profileCopy() {
    try { return JSON.parse(JSON.stringify(state)); } catch (error) { return Object.assign({}, state); }
  }
  function recoveryReadLocal() {
    try {
      if (typeof localStorage === "undefined") return null;
      const raw = localStorage.getItem(RECOVERY_KEY);
      if (!raw) return null;
      const snap = JSON.parse(raw);
      if (!snap || typeof snap !== "object" || !snap.profile) return null;
      return snap;
    } catch (error) { return null; }
  }
  function recoveryStoreLocal(snap) {
    try { if (typeof localStorage !== "undefined") localStorage.setItem(RECOVERY_KEY, JSON.stringify(snap)); } catch (error) { /* storage full - server copy still tries */ }
  }
  function recoverySummary(snap) {
    if (!snap || !snap.profile) {
      return { available: false, at: 0, savedAt: "", xp: 0, earnedXp: 0, storyDone: 0, storyComplete: false, owned: 0, unlocks: [], records: 0, source: "" };
    }
    const c = profileCounts(sanitize(snap.profile));
    const at = Number(snap.at) || 0;
    return {
      available: true, at, savedAt: snap.savedAt || (at ? new Date(at).toLocaleString() : ""),
      xp: c.xp, earnedXp: c.earnedXp, storyDone: c.storyDone, storyComplete: c.storyComplete,
      owned: c.owned, unlocks: c.unlocks, records: snap.progress ? Object.keys(snap.progress).length : 0,
      source: snap.source || recoverySource || "local"
    };
  }
  function recoveryInfo() { return recoverySummary(recovery || recoveryReadLocal()); }

  /* Snapshot BEFORE the wipe. If the current profile is empty and an older
     recovery save with real progress exists, that older snapshot is kept. */
  function recoverySave() {
    const existing = recovery || recoveryReadLocal();
    const keys = progressKeysPresent();
    if (!hasProgress(state, keys) && existing && existing.profile) return recoverySummary(existing);
    const now = Date.now();
    const snap = {
      format: "faultline-recovery@1", at: now, savedAt: new Date(now).toLocaleString(),
      profile: profileCopy(), progress: keys, source: "local"
    };
    recovery = snap; recoverySource = "local";
    storage.recovery = "saved";
    recoveryStoreLocal(snap);
    serverPostRecovery(snap);
    return recoverySummary(snap);
  }

  function onProgressChanged() {
    try { if (NS.shop && NS.shop.render) NS.shop.render(); } catch (error) { /* shop UI not open */ }
    try { if (NS.story && NS.story.refresh) NS.story.refresh(); } catch (error) { /* ignore */ }
    try { if (NS.speedrun && NS.speedrun.refresh) NS.speedrun.refresh(); } catch (error) { /* ignore */ }
    try { if (NS.game3d && NS.game3d.refreshParkourStageCards) NS.game3d.refreshParkourStageCards(); } catch (error) { /* ignore */ }
    try { if (NS.shell && NS.shell.onProgressReset) NS.shell.onProgressReset(); } catch (error) { /* ignore */ }
  }

  /* RESET ALL PROGRESS: recovery save first, then erase profile + records. */
  function resetAllProgress() {
    const before = recoverySave();
    endRunSession();
    const c = state.createdAt;
    Object.assign(state, fresh());
    state.createdAt = c;
    refreshUnlocks();
    for (const k of PROGRESS_KEYS) removeKey(k);
    markDirty();
    save(true);
    refreshMenu();
    onProgressChanged();
    const after = recoveryInfo();
    const kept = after.available && (after.xp > 0 || after.storyDone > 0 || after.owned > 0 || after.records > 0);
    const message = kept
      ? "ALL PROGRESS RESET. Recovery save kept from " + after.savedAt + " (XP " + after.xp.toLocaleString() + ", STORY " + after.storyDone + "/" + STORY_SESSIONS + ", SHOP " + after.owned + "/" + OWN_LIMIT + "). Press RESTORE RECOVERY SAVE to get it back."
      : "ALL PROGRESS RESET. No recovery save with progress was available.";
    if (NS.diagnostics && NS.diagnostics.announce) NS.diagnostics.announce("ALL PROGRESS RESET" + (kept ? " - RECOVERY SAVE AVAILABLE" : ""), "warn");
    return { ok: true, before, recovery: after, kept, message };
  }

  /* RESTORE RECOVERY SAVE: puts the snapshot back (profile + records) and
     saves it as the current profile again. The snapshot itself is kept. */
  function restoreRecovery() {
    const snap = recovery || recoveryReadLocal();
    if (!snap || !snap.profile) return { ok: false, error: "No recovery save is available." };
    const incoming = sanitize(snap.profile);
    Object.assign(state, incoming);
    state.updatedAt = Math.max(Date.now(), (Number(incoming.updatedAt) || 0) + 1);
    refreshUnlocks();
    const keys = snap.progress || {};
    for (const k of PROGRESS_KEYS) { if (keys[k] !== undefined) writeKey(k, keys[k]); }
    markDirty();
    save(true);
    refreshMenu();
    onProgressChanged();
    if (NS.diagnostics && NS.diagnostics.announce) NS.diagnostics.announce("RECOVERY SAVE RESTORED", "info");
    return { ok: true, restored: profileCounts(state), recovery: recoveryInfo() };
  }

  /* ------------------------------------------------------------------ *
   * Reset dialog (shared by the 2D menu and the 3D menu)
   * ------------------------------------------------------------------ */
  function elById(id) { return typeof document === "undefined" ? null : document.getElementById(id); }
  function disarmResetButton() {
    const b = elById("btnResetProgressConfirm");
    if (b) { b.dataset.armed = "0"; b.textContent = "YES - RESET EVERYTHING"; }
  }
  function fillResetDialog() {
    const info = recoveryInfo();
    const cur = profileCounts(state);
    const stEl = elById("resetProgressState");
    if (stEl) {
      const keys = progressKeysPresent();
      stEl.innerHTML = "NOW: <b>XP " + state.xp.toLocaleString() + "</b> · STORY <b>" + state.story.done + "/" + STORY_SESSIONS + (state.story.complete ? " ✓" : "") + "</b> · SHOP <b>" + cur.owned + "/" + OWN_LIMIT + "</b> · UNLOCKS <b>" + (cur.unlocks.length ? cur.unlocks.join(", ").toUpperCase() : "NONE") + "</b> · RECORDS <b>" + (Object.keys(keys).length ? "SAVED" : "NONE") + "</b>";
    }
    const recEl = elById("resetProgressRecovery");
    if (recEl) {
      recEl.innerHTML = info.available
        ? "RECOVERY SAVE AVAILABLE: saved " + info.savedAt + " (XP " + info.xp.toLocaleString() + " · STORY " + info.storyDone + "/" + STORY_SESSIONS + " · SHOP " + info.owned + "/" + OWN_LIMIT + " · records " + info.records + ")"
        : "RECOVERY SAVE: none yet. One is made automatically before progress is erased.";
    }
    const rb = elById("btnRecoveryRestore");
    if (rb) { rb.disabled = !info.available; rb.classList.toggle("hidden", !info.available); }
  }
  function closeResetDialog() {
    const modal = elById("resetProgressModal");
    if (modal) modal.classList.add("hidden");
    disarmResetButton();
  }
  function bindResetDialog() {
    if (resetDialogBound || typeof document === "undefined") return;
    const modal = elById("resetProgressModal");
    if (!modal) return;
    resetDialogBound = true;
    const cancel = elById("btnResetProgressCancel");
    if (cancel) cancel.addEventListener("click", () => { closeResetDialog(); });
    const confirm = elById("btnResetProgressConfirm");
    if (confirm) confirm.addEventListener("click", () => {
      if (confirm.dataset.armed !== "1") {
        confirm.dataset.armed = "1";
        confirm.textContent = "CLICK AGAIN - ERASE EVERYTHING NOW";
        const warn = elById("resetProgressWarn");
        if (warn) warn.innerHTML = "<b>LAST CHANCE:</b> the next click erases ALL progress and shop items now. A recovery save is made first.";
        if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiBack");
        return;
      }
      const result = resetAllProgress();
      disarmResetButton();
      const warn = elById("resetProgressWarn");
      if (warn) warn.innerHTML = "This cannot be undone unless a recovery save is available.";
      const res = elById("resetProgressResult");
      if (res) { res.textContent = result.message || "ALL PROGRESS RESET."; res.hidden = false; }
      fillResetDialog();
    });
    const restore = elById("btnRecoveryRestore");
    if (restore) restore.addEventListener("click", () => {
      const res = restoreRecovery();
      const box = elById("resetProgressResult");
      if (res.ok) {
        fillResetDialog();
        if (box) { box.textContent = "RECOVERY SAVE RESTORED: XP " + res.restored.xp.toLocaleString() + " · STORY " + res.restored.storyDone + "/" + STORY_SESSIONS + " · SHOP " + res.restored.owned + "/" + OWN_LIMIT + "."; box.hidden = false; }
      } else if (box) { box.textContent = res.error || "No recovery save is available."; box.hidden = false; }
    });
    modal.addEventListener("click", (ev) => { if (ev.target === modal) closeResetDialog(); });
  }
  function bindResetButtons() {
    for (const id of ["btnResetProgress", "btnResetProgress3d"]) {
      const btn = elById(id);
      if (btn && !btn.dataset.bound) {
        btn.dataset.bound = "1";
        btn.addEventListener("click", () => {
          if (NS.audio && NS.audio.unlock) NS.audio.unlock();
          openResetDialog();
        });
      }
    }
    bindResetDialog();
  }
  function openResetDialog() {
    const modal = elById("resetProgressModal");
    if (!modal) return;
    bindResetDialog();
    disarmResetButton();
    const warn = elById("resetProgressWarn");
    if (warn) warn.innerHTML = "This cannot be undone unless a recovery save is available.";
    const res = elById("resetProgressResult");
    if (res) { res.textContent = ""; res.hidden = true; }
    fillResetDialog();
    modal.classList.remove("hidden");
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiClick");
  }

  function adopt(raw, from) {
    const incoming = sanitize(raw);
    if (!incoming.updatedAt) return false;
    if (incoming.updatedAt >= state.updatedAt) {
      /* newest save wins: XP spent in the shop must stay spent */
      Object.assign(state, incoming);
      refreshUnlocks();
      storage.loadedFrom = from;
      return true;
    }
    return false;
  }

  function save(force) {
    if (!dirty && !force) return false;
    dirty = false;
    state.updatedAt = Date.now();
    const json = JSON.stringify(state);
    writeLocal(json);
    try {
      idbWrite(json).then((ok) => { storage.indexedDb = ok ? "saved" : "unavailable"; });
    } catch (error) { storage.indexedDb = "unavailable"; }
    storage.saves += 1;
    storage.lastSaveAt = state.updatedAt;
    serverPost({ format: "faultline-profile@1", updatedAt: state.updatedAt, profile: state }).then((r) => {
      if (r && r.ok) { storage.server = "saved"; storage.serverFile = r.file || "saves/profile.db"; storage.serverJson = r.jsonFile || "saves/profile.json"; }
      else storage.server = "offline";
    });
    return true;
  }
  function markDirty() { dirty = true; }

  function boot() {
    if (bootPromise) return bootPromise;
    const local = loadLocal();
    if (local) adopt(local.profile || local, "localStorage");
    refreshUnlocks();
    refreshMenu();
    const localRecovery = recoveryReadLocal();
    if (localRecovery && !recovery) { recovery = localRecovery; recoverySource = "local"; }
    bootPromise = Promise.all([
      idbRead().catch(() => null),
      serverGet(),
      serverGetRecovery()
    ]).then(([idb, srv, rec]) => {
      storage.indexedDb = idb ? "loaded" : (typeof indexedDB === "undefined" ? "unavailable" : "empty");
      let changed = false;
      if (idb) { try { const parsed = JSON.parse(idb); if (adopt(parsed.profile || parsed, "indexedDB")) changed = true; } catch (error) { /* ignore */ } }
      if (srv && srv.ok !== false && srv.profile) { if (adopt(srv.profile, "server")) changed = true; storage.server = "loaded"; }
      else if (!srv) storage.server = "offline";
      if (rec && rec.profile && (!recovery || (Number(rec.at) || 0) > (Number(recovery.at) || 0))) {
        recovery = Object.assign({}, rec, { source: "server" });
        recoverySource = "server";
        recoveryStoreLocal(JSON.parse(JSON.stringify(recovery)));
        storage.recovery = "loaded-server";
      } else if (recovery) storage.recovery = "loaded-local";
      refreshUnlocks();
      refreshMenu();
      if (changed) markDirty();
      storage.booted = true;
      if (dirty) save();
      return state;
    });
    if (!autoTimer && typeof window !== "undefined" && window.setInterval) {
      autoTimer = window.setInterval(() => { if (dirty) save(); }, SAVE_MS);
    }
    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("pagehide", () => { if (dirty) save(); });
      window.addEventListener("beforeunload", () => { if (dirty) save(); });
      if (typeof document !== "undefined" && document.addEventListener) {
        document.addEventListener("visibilitychange", () => { if (document.hidden && dirty) save(); });
      }
    }
    return bootPromise;
  }

  /* ------------------------------------------------------------------ *
   * XP
   * ------------------------------------------------------------------ */
  /* XP BALANCE is capped at 20,000. At the cap no more XP is added until
     some is spent in the shop, so players cannot stockpile beyond 20,000.
     earnedXp is the lifetime total and only feeds stats / diagnostics. */
  function addXp(amount, reason) {
    const n = Math.round(Number(amount) || 0);
    if (n <= 0) return 0;
    const room = XP_CAP - state.xp;
    if (room <= 0) return 0;
    const gain = Math.min(n, room);
    state.xp = Math.min(XP_CAP, state.xp + gain);
    state.earnedXp += n;
    state.stats.xpEvents += 1;
    state.lastXp = { amount: gain, reason: String(reason || ""), at: Date.now() };
    markDirty();
    return gain;
  }
  const xpCap = () => XP_CAP;
  const xpLeft = () => Math.max(0, XP_CAP - state.xp);

  /* ------------------------------------------------------------------ *
   * Progression hooks (called from game.js / shell.js / story / speedrun)
   * ------------------------------------------------------------------ */
  function announceUnlocks(prev) {
    const list = [];
    for (const f of ["experiments", "extras", "speedrun", "shop", "customRoof"]) {
      if (state.unlocks[f] && !prev[f]) list.push(f);
    }
    if (list.length) {
      markDirty();
      refreshMenu();
      if (NS.shell && NS.shell.onUnlock) NS.shell.onUnlock(list);
    }
    return list;
  }

  function noteKill(xp) {
    state.stats.kills += 1;
    return addXp(xp === undefined ? 12 : xp, "kill");
  }

  function completeStorySession(idx) {
    const n = Math.round(num(idx, 0, STORY_SESSIONS - 1, 0)) + 1;
    const prev = refreshUnlocks()[0];
    if (state.story.done >= n) { refreshUnlocks(); return { repeat: true, xp: 0, unlocked: [] }; }
    state.story.done = Math.max(state.story.done, n);
    state.runs.storyCleared = Math.max(state.runs.storyCleared, n);
    state.stats.storySessions += 1;
    if (state.story.done >= STORY_SESSIONS) state.story.complete = true;
    refreshUnlocks();
    const xp = addXp(250 + n * 25, "story session " + n + "/" + STORY_SESSIONS);
    const unlocked = announceUnlocks(prev);
    markDirty();
    return { repeat: false, xp, unlocked, complete: state.story.complete };
  }

  function noteRegularLoop(loop, xp) {
    const l = Math.round(num(loop, 1, 9999, 1));
    const prev = refreshUnlocks()[0];
    state.stats.loops += 1;
    if (l > state.runs.regularBestLoop) state.runs.regularBestLoop = l;
    refreshUnlocks();
    const gain = addXp(xp === undefined ? 300 + l * 30 : xp, "loop " + l + " cleared");
    const unlocked = announceUnlocks(prev);
    markDirty();
    return { xp: gain, unlocked };
  }

  function noteStoryRunStart() { state.stats.storyRuns += 1; markDirty(); }
  function noteRunStart(kind) { if (kind !== "lab") state.stats.runs += 1; markDirty(); }
  function noteDeath(score) {
    state.stats.deaths += 1;
    const bonus = addXp(Math.min(200, Math.floor((Number(score) || 0) / 50)), "run score");
    markDirty();
    return bonus;
  }

  function noteSpeedrunClear(hardcore) {
    const prev = refreshUnlocks()[0];
    state.runs.speedrunClears += 1;
    state.stats.speedrunClears += 1;
    let xp = 0;
    if (hardcore) {
      state.stats.speedrunRuns += 1;
      state.runs.hardcoreSessions = Math.min(HARDCORE_SESSIONS, state.runs.hardcoreSessions + 1);
      if (state.runs.hardcoreSessions >= HARDCORE_SESSIONS) state.runs.hardcoreComplete = true;
      refreshUnlocks();
      xp = addXp(800, "hardcore speedrun session " + state.runs.hardcoreSessions + "/" + HARDCORE_SESSIONS);
    } else {
      refreshUnlocks();
      xp = addXp(200, "speedrun clear");
    }
    /* every clear counts toward the ULTIMATE CUSTOM ROOF (5 clears), so both
       branches refresh unlocks and announce new ones */
    const unlocked = announceUnlocks(prev);
    markDirty();
    return { xp, unlocked, sessions: state.runs.hardcoreSessions, complete: state.runs.hardcoreComplete, speedrunClears: state.runs.speedrunClears };
  }

  /* ------------------------------------------------------------------ *
   * Run item lifecycle: equipped items are consumed at run start and
   * apply to that run only. Any restart or new run has no items.
   * ------------------------------------------------------------------ */
  function onRunStart(items) {
    active = Array.isArray(items) ? items.slice(0, EQUIP_LIMIT) : [];
    belt.reset();
    bonusCache = { key: "", value: null };
    if (active.length) state.stats.itemsUsed += active.length;
    return active.slice();
  }
  function beginRunSession() {
    const ids = state.shop.equipped.slice(0, EQUIP_LIMIT);
    if (ids.length) {
      state.shop.owned = state.shop.owned.filter((id) => ids.indexOf(id) < 0);
      state.shop.equipped = [];
      markDirty();
    }
    return ids;
  }
  function endRunSession() {
    active = [];
    belt.reset();
    bonusCache = { key: "", value: null };
  }

  /* ------------------------------------------------------------------ *
   * Power-up belt API (enemy drops, both builds)
   *   add(id)          -> { ok, slot, name } or { ok:false, reason:"full"|"already"|"unknown" }
   *   select(0|1)      -> switch the active slot
   *   dropSelected()   -> drop the selected power-up (returns its id or null)
   *   fx()             -> merged fx of the selected power-up (empty when none)
   * ------------------------------------------------------------------ */
  const belt = {
    MAX: BELT_MAX,
    ids: () => beltState.slots.slice(),
    selectedIndex: () => beltState.selected,
    selectedId: () => beltState.slots[beltState.selected] || null,
    activeId: () => beltState.slots[beltState.selected] || null,
    count: () => beltState.slots.filter(Boolean).length,
    full: () => beltState.slots.every(Boolean),
    has: (id) => beltState.slots.indexOf(id) >= 0,
    item: beltItem,
    slots: () => beltState.slots.map((id) => beltItem(id)),
    fxFor: (id) => {
      if (!id || !NS.shop || !NS.shop.fxOf) return {};
      try { return NS.shop.fxOf([id]) || {}; } catch (error) { return {}; }
    },
    fx: () => {
      const id = beltState.slots[beltState.selected];
      return id ? belt.fxFor(id) : {};
    },
    reset() { beltState.slots = [null, null]; beltState.selected = 0; bonusCache = { key: "", value: null }; },
    add(id) {
      const it = beltItem(id);
      if (!it) return { ok: false, reason: "unknown" };
      const have = beltState.slots.indexOf(id);
      if (have >= 0) return { ok: false, reason: "already", slot: have, name: it.name };
      const free = beltState.slots.indexOf(null);
      if (free < 0) return { ok: false, reason: "full", name: it.name };
      beltState.slots[free] = id;
      beltState.selected = free;
      bonusCache = { key: "", value: null };
      return { ok: true, slot: free, name: it.name, item: it, idx: free };
    },
    select(i) {
      const n = Math.max(0, Math.min(BELT_MAX - 1, Number(i) | 0));
      beltState.selected = n;
      bonusCache = { key: "", value: null };
      return beltState.slots[n] || null;
    },
    /* Drop the selected power-up. If the other slot still holds one it
       becomes the selected slot. Returns the dropped id (or null). */
    dropSelected() {
      const id = beltState.slots[beltState.selected];
      if (!id) return null;
      beltState.slots[beltState.selected] = null;
      const other = beltState.selected === 0 ? 1 : 0;
      if (beltState.slots[other]) beltState.selected = other;
      bonusCache = { key: "", value: null };
      return id;
    },
    remove(i) {
      const n = Math.max(0, Math.min(BELT_MAX - 1, Number(i) | 0));
      const id = beltState.slots[n] || null;
      if (id) { beltState.slots[n] = null; bonusCache = { key: "", value: null }; }
      return id;
    }
  };

  /* ------------------------------------------------------------------ *
   * Shop helpers (shop.js owns the item table and UI)
   * ------------------------------------------------------------------ */
  function buyItem(id, price) {
    refreshUnlocks();
    if (!state.unlocks.shop) return { ok: false, error: "The shop is locked. Beat both hardcore speedrun sessions." };
    if (!id || state.shop.owned.indexOf(id) >= 0) return { ok: false, error: "You already own this item." };
    if (state.shop.owned.length >= OWN_LIMIT) return { ok: false, error: "Item limit reached (" + OWN_LIMIT + "). Use or equip an item first." };
    const p = Math.max(0, Math.round(Number(price) || 0));
    if (state.xp < p) return { ok: false, error: "Not enough XP. You need " + (p - state.xp).toLocaleString() + " more." };
    state.xp -= p;
    state.shop.owned.push(id);
    state.stats.itemsBought += 1;
    markDirty();
    save();
    refreshMenu();
    return { ok: true, price: p };
  }
  /* ------------------------------------------------------------------ *
   * THE VAULT (secret DLC, js/vault.js)
   *   unlockArchive()            -> opens the vault once (after the 99 night)
   *   completeTrial(id)          -> marks one of the 20 campaign trials cleared
   *   setVaultCosmetic(k, on)    -> toggles one of the 3 secret gifts
   *   vaultState()               -> read-only copy for the vault screen
   * ------------------------------------------------------------------ */
  function vaultTrialCount() {
    let n = 0;
    for (const t of ["c01", "c02", "c03", "c04", "c05", "c06", "c07", "c08", "c09", "c10",
      "c11", "c12", "c13", "c14", "c15", "c16", "c17", "c18", "c19", "c20"]) {
      if (state.secret.trials[t]) n += 1;
    }
    return n;
  }
  function unlockArchive() {
    refreshUnlocks();
    if (state.unlocks.dlc) return { ok: true, fresh: false };
    state.secret.dlc = true;
    refreshUnlocks();
    markDirty();
    save(true);
    refreshMenu();
    return { ok: true, fresh: true };
  }
  function completeTrial(id) {
    refreshUnlocks();
    if (!state.unlocks.dlc) return { ok: false, error: "The vault is locked." };
    const key = String(id || "");
    if (!/^c(0[1-9]|1[0-9]|20)$/.test(key)) return { ok: false, error: "Unknown trial." };
    if (state.secret.trials[key]) return { ok: true, fresh: false, count: vaultTrialCount(), xp: 0 };
    state.secret.trials[key] = true;
    const xp = addXp(150, "vault trial " + key);
    markDirty();
    save();
    return { ok: true, fresh: true, count: vaultTrialCount(), xp };
  }
  function setVaultCosmetic(key, on) {
    refreshUnlocks();
    const k = String(key || "");
    if (!state.unlocks.dlc) return false;
    if (k !== "gilded" && k !== "aurora" && k !== "aegis") return false;
    state.secret.cosmetics[k] = !!on;
    markDirty();
    return state.secret.cosmetics[k];
  }
  function vaultState() {
    refreshUnlocks();
    return {
      dlc: !!state.secret.dlc,
      trials: Object.assign({}, state.secret.trials),
      cosmetics: Object.assign({}, state.secret.cosmetics),
      cleared: vaultTrialCount()
    };
  }
  function toggleEquipItem(id) {
    if (state.shop.owned.indexOf(id) < 0) return { ok: false, error: "Buy this item first." };
    const i = state.shop.equipped.indexOf(id);
    if (i >= 0) {
      state.shop.equipped.splice(i, 1);
      markDirty();
      return { ok: true, equipped: false };
    }
    if (state.shop.equipped.length >= EQUIP_LIMIT) return { ok: false, error: "Only " + EQUIP_LIMIT + " items can be equipped at once." };
    state.shop.equipped.push(id);
    markDirty();
    return { ok: true, equipped: true };
  }

  /* ------------------------------------------------------------------ *
   * Menu integration
   * ------------------------------------------------------------------ */
  function refreshMenu() {
    if (typeof document === "undefined") return;
    try {
      refreshUnlocks();
      const map = { btnExperiments: "experiments", btnExtras: "extras", btnSpeedrun: "speedrun", btnShop: "shop", btnCustom: "customRoof" };
      for (const id of Object.keys(map)) {
        const btn = document.getElementById(id);
        if (!btn) continue;
        const ok = isUnlocked(map[id]);
        btn.classList.toggle("locked", !ok);
        btn.setAttribute("aria-disabled", ok ? "false" : "true");
        btn.dataset.lockHint = ok ? "" : featureHint(map[id]);
        if (!ok && !btn.dataset.baseLabel) btn.dataset.baseLabel = btn.textContent.trim();
      }
      const line = document.getElementById("menuXp");
      if (line) {
        const story = "STORY " + state.story.done + "/" + STORY_SESSIONS + (state.story.complete ? " ✓" : "");
        const loops = "LOOP " + state.runs.regularBestLoop + "/" + REGULAR_LOOP_GOAL;
        const hc = "HARDCORE " + state.runs.hardcoreSessions + "/" + HARDCORE_SESSIONS;
        line.textContent = "XP " + state.xp.toLocaleString() + " / " + XP_CAP.toLocaleString() + "  ·  " + story + "  ·  " + loops + "  ·  " + hc;
      }
      const shopN = document.getElementById("btnShop");
      if (shopN) {
        const base = "SHOP";
        const owned = state.shop.owned.length, eq = state.shop.equipped.length;
        shopN.textContent = isUnlocked("shop") ? base + "  ·  " + owned + "/" + OWN_LIMIT + (eq ? "  ·  " + eq + " EQUIPPED" : "") : base + "  ·  LOCKED";
      }
      const storyBtn = document.getElementById("btnStory");
      if (storyBtn && !storyBtn.dataset.busy) {
        storyBtn.textContent = state.story.complete ? "STORY MODE  ·  COMPLETE" : "STORY MODE  ·  " + state.story.done + "/" + STORY_SESSIONS;
      }
      if (NS.vault && NS.vault.syncMenu) NS.vault.syncMenu();
      bindResetButtons();
    } catch (error) { /* DOM not ready */ }
  }

  function lockMessage(id) {
    const msg = "LOCKED - " + featureHint(id);
    if (NS.diagnostics && NS.diagnostics.announce) NS.diagnostics.announce(msg, "warn");
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiBack", { minInterval: 150 });
    return msg;
  }

  function reset() {
    const c = state.createdAt;
    Object.assign(state, fresh());
    state.createdAt = c;
    refreshUnlocks();
    markDirty();
    save(true);
    refreshMenu();
    return state;
  }

  NS.profile = {
    version: "1.1.0",
    XP_CAP, OWN_LIMIT, EQUIP_LIMIT, STORY_SESSIONS, REGULAR_LOOP_GOAL, HARDCORE_SESSIONS, CUSTOM_SPEEDRUN_GOAL,
    LAB_LOCK_TIER, LAB_TIER_HINT,
    state: () => state,
    storage,
    boot, save, markDirty, refreshMenu,
    bonus, activeIds,
    addXp, xpCap, xpLeft,
    isUnlocked, featureHint, lockMessage, refreshUnlocks,
    noteKill, completeStorySession, noteRegularLoop, noteStoryRunStart, noteRunStart, noteDeath, noteSpeedrunClear,
    unlockArchive, completeTrial, setVaultCosmetic, vaultState, vaultTrialCount,
    onRunStart, beginRunSession, endRunSession,
    buyItem, toggleEquipItem,
    belt, BELT_MAX,
    reset,
    resetAllProgress, restoreRecovery, recoveryInfo, recoverySave, hasProgress,
    openResetDialog, closeResetDialog,
    /* test helpers */
    _adopt: adopt, _sanitize: sanitize, _active: () => active
  };

  /* Bind the reset buttons/dialog as soon as the DOM is parsed (scripts sit
     at the end of <body>), then boot.
     Async boot: safe under Node (no fetch / indexedDB -> resolves quietly). */
  bindResetButtons();
  boot();
})();
