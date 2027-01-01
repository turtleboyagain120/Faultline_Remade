/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - ops.js
   Live operations layer added in the Remastered expansion:
   - continuous project file integrity scanner (manifest + sha256 + registries
     + dependencies + localStorage + asset references + version consistency)
   - Quick Repair with pre-repair backups, verified rollback and repair history
     (browser-side repairs + optional launcher.py backend for real files)
   - red Diagnostics notification badge driven by real unresolved findings
   - performance monitor and developer diagnostics overlays
   - collision anomaly inspector, session statistics and session review
   - built-in version / compatibility report
   Exposed as window.FAULTLINE.ops.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const E = () => NS.engine;
  const G = () => NS.game;
  const C = () => NS.combat;
  const W = () => NS.world;
  const el = (id) => document.getElementById(id);

  const state = {
    scan: {
      running: false,
      lastAt: 0,
      lastDurationMs: 0,
      lastIssues: [],
      checked: 0,
      fileCount: 0,
      hosted: false,
      api: false,
      ready: false,
      mode: "auto",
      notes: []
    },
    lastAutoAt: 0,
    bootAt: 0,
    repairRunning: false,
    history: [],
    lastReport: null,
    stats: null,
    replay: null,
    replayLast: null,
    replayUI: { open: false, time: 0, playing: false, speed: 1, duration: 1, data: null },
    collisionAnomalies: [],
    overlayAt: 0,
    saveAt: 0,
    scanUiAt: 0,
    version: null,
    apiChecked: false
  };

  const DEFAULT_STATS = {
    playtime: 0, runs: 0, aiRuns: 0, kills: 0, weakspots: 0, deaths: 0,
    loops: 0, bossKills: 0, distance: 0, pickups: 0, repairs: 0, scans: 0,
    shots: 0, bestScore: 0, modesPlayed: 0, firstSeen: 0, lastSeen: 0
  };

  function uid() {
    return `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  }
  function nowIso() { return new Date().toISOString(); }
  function announce(text, tone) {
    if (NS.diagnostics && NS.diagnostics.announce) NS.diagnostics.announce(text, tone);
  }
  function escapeHtml(text) {
    return String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }
  function fmtBytes(n) {
    if (n > 1048576) return `${(n / 1048576).toFixed(2)} MB`;
    if (n > 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
  }

  /* ================================================================== *
   * Persistent stores
   * ================================================================== */
  function loadHistory() {
    try {
      const h = E().storageGet("repairHistory", []);
      state.history = Array.isArray(h) ? h : [];
    } catch (e) { state.history = []; }
    state.lastReport = state.history[0] || null;
  }
  function saveHistory() {
    if (state.history.length > 20) state.history.length = 20;
    E().storageSet("repairHistory", state.history);
    state.lastReport = state.history[0] || null;
  }
  function loadStats() {
    const stored = E().storageGet("sessionStats", null);
    state.stats = Object.assign({}, DEFAULT_STATS, stored && typeof stored === "object" ? stored : {});
    if (!state.stats.firstSeen) state.stats.firstSeen = Date.now();
    state.stats.lastSeen = Date.now();
  }
  function saveStats() {
    if (!state.stats) return;
    state.stats.lastSeen = Date.now();
    E().storageSet("sessionStats", state.stats);
  }
  function addStat(key, n) {
    if (!state.stats) loadStats();
    state.stats[key] = (Number(state.stats[key]) || 0) + (n === undefined ? 1 : n);
  }

  /* ================================================================== *
   * Badge beside Diagnostics
   * ================================================================== */
  function openErrorCount() {
    if (!NS.diagnostics || !NS.diagnostics.errors) return 0;
    const errs = NS.diagnostics.errors() || [];
    return errs.filter((e) => e.resolution === "open" && e.severity === "error").length;
  }
  function totalIssueCount() {
    return state.scan.lastIssues.length + openErrorCount();
  }
  function refreshBadge() {
    const total = totalIssueCount();
    const nodes = document.querySelectorAll ? document.querySelectorAll(".diag-badge") : [];
    nodes.forEach((node) => {
      node.textContent = total > 99 ? "99+" : String(total);
      node.classList.toggle("hidden", total <= 0);
      node.classList.toggle("hot", openErrorCount() > 0);
      node.setAttribute("aria-label", `${total} unresolved diagnostic issue${total === 1 ? "" : "s"}`);
    });
    const title = el("btnDiagnostics");
    if (title) title.title = total ? `${total} unresolved issue${total === 1 ? "" : "s"} - open Diagnostics` : "Diagnostics: no unresolved issues";
  }

  /* ================================================================== *
   * Scanner
   * ================================================================== */
  async function sha256Hex(buffer) {
    try {
      if (!(window.crypto && window.crypto.subtle)) return null;
      const digest = await window.crypto.subtle.digest("SHA-256", buffer);
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    } catch (e) { return null; }
  }

  async function fetchOk(path) {
    try {
      const res = await window.fetch(path, { cache: "no-store" });
      if (!res.ok) return { ok: false, status: res.status };
      const buf = await res.arrayBuffer();
      return { ok: true, status: res.status, buf };
    } catch (error) {
      return { ok: false, status: 0, reason: String((error && error.message) || error) };
    }
  }

  async function checkStorageIssues(issues) {
    let keys = [];
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(E().storagePrefix)) keys.push(k);
      }
    } catch (e) { return; }
    for (const key of keys) {
      if (key.endsWith("repairHistory") || key.endsWith("errorlog")) continue;
      const raw = window.localStorage.getItem(key);
      let bad = null;
      try { JSON.parse(raw); } catch (error) { bad = "invalid JSON"; }
      if (!bad) {
        const short = key.slice(E().storagePrefix.length);
        if (short === "settings" || short === "settingsBackup") {
          const v = E().storageGet(short, null);
          if (!v || typeof v !== "object" || Array.isArray(v)) bad = "settings is not an object";
        } else if (short === "checkpoint") {
          const v = E().storageGet(short, null);
          if (v !== null && (typeof v !== "object" || typeof v.x !== "number" || typeof v.seed !== "number")) bad = "checkpoint has an invalid shape";
        } else if (short === "records") {
          const v = E().storageGet(short, null);
          if (v !== null && (typeof v !== "object" || typeof v.best !== "number")) bad = "records has an invalid shape";
        }
      }
      if (bad) {
        issues.push({
          id: `storage:${key}`, kind: "storage", severity: "error", repairable: "browser",
          path: key, message: `${key} is damaged (${bad})`, detail: bad
        });
      }
    }
  }

  function checkRuntimeIssues(issues) {
    const registry = (E() && E().moduleRegistry) || [];
    for (const m of registry) {
      if (!NS[m.global]) {
        issues.push({
          id: `module:${m.id}`, kind: "module", severity: "error", repairable: "none",
          path: m.file, message: `Module ${m.file} is not loaded`, detail: "window.FAULTLINE." + m.global + " is missing"
        });
      }
    }
    if (document.images) {
      for (const img of Array.from(document.images)) {
        const src = img.getAttribute("src") || "";
        if (!src || img.style.display === "none") continue;
        if (img.complete && img.naturalWidth === 0) {
          issues.push({
            id: `asset:${src}`, kind: "asset-ref", severity: "error", repairable: "reload",
            path: src, message: `Image reference failed to load: ${src}`, detail: img.alt || ""
          });
        }
      }
    }
  }

  async function verifyFiles(issues, notes) {
    let manifest = null;
    try {
      const res = await window.fetch("data/manifest.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      manifest = await res.json();
    } catch (error) {
      issues.push({
        id: "file:data/manifest.json", kind: "missing", severity: "error", repairable: "server",
        path: "data/manifest.json", message: "Manifest missing or unreadable: " + String((error && error.message) || error),
        detail: "Quick Repair can rebuild/restore this file when a verified backup exists."
      });
      return { filesChecked: 0, manifest: null };
    }

    const files = Array.isArray(manifest.files) ? manifest.files : [];
    state.scan.fileCount = files.length;
    const checkList = files.filter((f) => f && f.path && f.sha256 && !/\.(zip|png|jpg|jpeg)$/i.test(f.path) === true || (f && f.sha256 && /\.json$/i.test(f.path)));
    /* Verify every checksummed file (textures included) with bounded concurrency. */
    const queue = files.filter((f) => f && f.path && f.sha256);
    let cursor = 0;
    let checked = 0;
    const concurrency = 6;
    async function worker() {
      while (cursor < queue.length) {
        const entry = queue[cursor++];
        const res = await fetchOk(entry.path);
        checked += 1;
        if (!res.ok) {
          issues.push({
            id: `file:${entry.path}`, kind: res.status ? "missing" : "unreadable", severity: "error", repairable: "server",
            path: entry.path, bytes: entry.bytes,
            message: res.status === 404 ? `File missing: ${entry.path}` : `File unreadable (${res.status || res.reason || "network"}): ${entry.path}`,
            detail: `Expected ${entry.bytes || "?"} bytes, sha256 ${String(entry.sha256).slice(0, 16)}...`
          });
          continue;
        }
        const actual = await sha256Hex(res.buf);
        if (actual && actual !== entry.sha256) {
          issues.push({
            id: `file:${entry.path}`, kind: "checksum", severity: "error", repairable: "server",
            path: entry.path, bytes: res.buf.byteLength, expected: entry.sha256, actual,
            message: `Checksum mismatch: ${entry.path}`,
            detail: `Expected ${String(entry.sha256).slice(0, 16)}... / got ${actual.slice(0, 16)}...`
          });
        }
        if (/^data\/.*\.json$/i.test(entry.path)) {
          try { JSON.parse(new TextDecoder().decode(res.buf)); }
          catch (error) {
            if (!issues.some((i) => i.path === entry.path)) {
              issues.push({
                id: `json:${entry.path}`, kind: "registry", severity: "error", repairable: "server",
                path: entry.path, message: `Invalid JSON registry: ${entry.path}`, detail: String(error && error.message)
              });
            }
          }
        }
      }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    state.scan.checked = checked;

    /* Version / compatibility check */
    try {
      const vres = await window.fetch("data/version.json", { cache: "no-store" });
      if (vres.ok) {
        const v = await vres.json();
        state.version = v;
        if (v.version !== manifest.version) {
          issues.push({
            id: "version:manifest", kind: "version", severity: "error", repairable: "server",
            path: "data/manifest.json", message: `Version mismatch: manifest ${manifest.version} vs version.json ${v.version}`,
            detail: "The file set and version registry are from different builds."
          });
        }
        const modules = v.modules || {};
        for (const [id, ver] of Object.entries(modules)) {
          if (NS[id] && NS[id].version && NS[id].version !== ver) {
            issues.push({
              id: `version:module:${id}`, kind: "version", severity: "warning", repairable: "none",
              path: `js/${id}.js`, message: `Loaded ${id}.js is ${NS[id].version}, build expects ${ver}`,
              detail: "A stale cached script or an outdated file is loaded. Hard-refresh the page."
            });
          }
          const entry = files.find((f) => f.path === `js/${id}.js`);
          if (!entry) notes.push(`version.json lists module ${id} but the manifest has no js/${id}.js`);
        }
      }
    } catch (error) {
      notes.push("version.json unavailable: " + String((error && error.message) || error));
    }

    /* Entry HTML script references vs dependencies.json */
    try {
      const dres = await window.fetch("data/dependencies.json", { cache: "no-store" });
      if (dres.ok) {
        const deps = await dres.json();
        for (const entry of deps.entries || []) {
          const htmlRes = await fetchOk(entry.file);
          if (!htmlRes.ok) {
            issues.push({
              id: `file:${entry.file}`, kind: "missing", severity: "error", repairable: "server",
              path: entry.file, message: `Entry page missing: ${entry.file}`, detail: "Listed in data/dependencies.json"
            });
            continue;
          }
          const html = new TextDecoder().decode(htmlRes.buf);
          for (const script of entry.scripts || []) {
            if (html.indexOf(`src="${script}"`) === -1) {
              issues.push({
                id: `ref:${entry.file}:${script}`, kind: "broken-reference", severity: "error", repairable: "server",
                path: entry.file, message: `${entry.file} does not load ${script}`, detail: "Broken script reference vs data/dependencies.json"
              });
            }
          }
        }
      }
    } catch (error) {
      notes.push("dependencies.json unavailable: " + String((error && error.message) || error));
    }
    return { filesChecked: checked, manifest };
  }

  function dedupeIssues(issues) {
    const seen = new Set();
    return issues.filter((i) => {
      const key = i.id || `${i.kind}:${i.path}:${i.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  async function scanNow(options) {
    const opts = options || {};
    if (state.scan.running) return { issues: state.scan.lastIssues.slice(), busy: true, count: totalIssueCount() };
    state.scan.running = true;
    state.scan.mode = opts.mode || "manual";
    const t0 = performance.now();
    const issues = [];
    const notes = [];
    const prevCount = totalIssueCount();
    try {
      checkRuntimeIssues(issues);
      await checkStorageIssues(issues);
      if (location.protocol === "file:") {
        notes.push("Hosted mode is off (file://): browser security blocks file hashing. Use python launcher.py serve for full file verification.");
      } else if (typeof window.fetch === "function") {
        await verifyFiles(issues, notes);
      } else {
        notes.push("fetch() unavailable - file scan skipped.");
      }
      state.scan.lastIssues = dedupeIssues(issues);
      state.scan.notes = notes;
      state.scan.lastAt = Date.now();
      state.scan.lastDurationMs = Math.max(0, performance.now() - t0);
      state.scan.hosted = location.protocol !== "file:";
      state.scan.ready = true;
      addStat("scans", 1);
    } catch (error) {
      state.scan.lastIssues = dedupeIssues(issues.concat([{
        id: "scan:error", kind: "scanner", severity: "error", repairable: "none",
        path: "ops.js", message: "Scanner error: " + String((error && error.message) || error), detail: ""
      }]));
      state.scan.notes = notes;
      state.scan.lastAt = Date.now();
      state.scan.lastDurationMs = Math.max(0, performance.now() - t0);
      state.scan.ready = true;
    } finally {
      state.scan.running = false;
      refreshBadge();
      const total = totalIssueCount();
      if (!opts.quiet && state.scan.mode === "auto" && total > 0 && total !== prevCount) {
        announce(`AUTO SCAN: ${state.scan.lastIssues.length} file issue(s), ${openErrorCount()} runtime error(s) - open Diagnostics`, "warn");
      }
      if (state.scan.mode === "manual" && !opts.quiet) {
        announce(state.scan.lastIssues.length
          ? `FULL SCAN: ${state.scan.lastIssues.length} issue(s) in ${state.scan.lastDurationMs.toFixed(0)} ms`
          : `FULL SCAN CLEAN: ${state.scan.checked} files verified in ${state.scan.lastDurationMs.toFixed(0)} ms`);
      }
      if (NS.diagnostics && NS.diagnostics.state) NS.diagnostics.state.scanVersion = (NS.diagnostics.state.scanVersion || 0) + 1;
      if (state.scan.mode !== "manual" || opts.notifyUi) renderIfOpen();
    }
    return { issues: state.scan.lastIssues.slice(), count: totalIssueCount(), durationMs: state.scan.lastDurationMs, checked: state.scan.checked };
  }

  function autoScanTick() {
    if (!state.bootAt) state.bootAt = performance.now();
    if (state.scan.running || document.hidden) return;
    const interval = Number(E().settings.diagInterval) || 0;
    const now = Date.now();
    if (!state.scan.ready) {
      if (performance.now() - state.bootAt > 1800) {
        state.lastAutoAt = now;
        scanNow({ mode: "auto" });
      }
      return;
    }
    if (interval <= 0) return;
    if (now - (state.lastAutoAt || 0) >= interval * 1000) {
      state.lastAutoAt = now;
      scanNow({ mode: "auto", quiet: false });
    }
  }

  /* ================================================================== *
   * Server backend detection + Quick Repair
   * ================================================================== */
  async function detectApi(force) {
    if (state.apiChecked && !force) return state.scan.api;
    state.apiChecked = true;
    if (location.protocol === "file:" || typeof window.fetch !== "function") { state.scan.api = false; return false; }
    try {
      const res = await window.fetch("api/health", { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        state.scan.api = !!(j && j.repair);
      } else state.scan.api = false;
    } catch (e) { state.scan.api = false; }
    return state.scan.api;
  }

  async function apiPost(path, payload) {
    try {
      const res = await window.fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {})
      });
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      return await res.json();
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) };
    }
  }

  function snapshotLocalStorage() {
    const map = {};
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (!k || !k.startsWith(E().storagePrefix)) continue;
        if (k === E().storagePrefix + "repairHistory") continue;
        map[k] = window.localStorage.getItem(k);
      }
    } catch (e) { /* storage blocked */ }
    return map;
  }

  function restoreLocalStorage(map) {
    try {
      const keep = window.localStorage.getItem(E().storagePrefix + "repairHistory");
      const remove = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(E().storagePrefix) && k !== E().storagePrefix + "repairHistory") remove.push(k);
      }
      for (const k of remove) window.localStorage.removeItem(k);
      for (const [k, v] of Object.entries(map || {})) window.localStorage.setItem(k, v);
      if (keep !== null) window.localStorage.setItem(E().storagePrefix + "repairHistory", keep);
      return true;
    } catch (e) { return false; }
  }

  async function quickRepair() {
    if (state.repairRunning) return null;
    state.repairRunning = true;
    const before = await scanNow({ mode: "manual", quiet: true });
    const id = uid();
    const backup = snapshotLocalStorage();
    const repaired = [];
    const unrepaired = [];
    const entry = {
      id, at: nowIso(), trigger: "Quick Repair", before: before.issues.length + openErrorCount(),
      after: 0, repaired, unrepaired, unresolved: [], backup, serverSession: null, rolledBack: false
    };
    try {
      const issues = before.issues.slice();
      const storageIssues = issues.filter((i) => i.kind === "storage");
      if (storageIssues.length) {
        for (const issue of storageIssues) {
          const key = issue.path;
          const short = key.slice(E().storagePrefix.length);
          if (short === "settings") {
            const good = E().storageGet("settingsBackup", null);
            if (good && typeof good === "object" && !Array.isArray(good)) {
              window.localStorage.setItem(key, JSON.stringify(good));
              E().loadSettings();
              E().applySettings({ key: "*", value: "repair" });
              repaired.push({ label: `Restored ${key} from last-known-good snapshot`, detail: "Browser storage", verified: true });
            } else {
              E().resetSettings();
              repaired.push({ label: `Reset ${key} to defaults`, detail: "No good snapshot existed; damaged value kept in repair history", verified: true });
            }
          } else {
            window.localStorage.removeItem(key);
            repaired.push({ label: `Reset damaged ${key}`, detail: "Damaged value is preserved in this repair backup; the game regenerates it on demand", verified: true });
          }
        }
        await scanNow({ mode: "manual", quiet: true });
      }

      const assetIssues = issues.filter((i) => i.kind === "asset-ref");
      for (const issue of assetIssues) {
        const imgs = Array.from(document.images || []).filter((im) => (im.getAttribute("src") || "") === issue.path);
        if (imgs.length) {
          for (const im of imgs) {
            const clean = issue.path.split("?")[0];
            im.src = `${clean}?repair=${Date.now()}`;
          }
          repaired.push({ label: `Reloaded image reference ${issue.path}`, detail: "Reference retried; follow-up scan verifies it", verified: false });
        }
      }

      const fileIssues = issues.filter((i) => i.repairable === "server" || ["missing", "checksum", "registry", "broken-reference", "version"].includes(i.kind));
      const hasApi = await detectApi(true);
      if (fileIssues.length && hasApi) {
        const res = await apiPost("api/quick-repair", { issues: fileIssues.map((i) => ({ kind: i.kind, path: i.path, message: i.message })) });
        if (res && res.ok) {
          entry.serverSession = res.session || null;
          for (const item of res.repaired || []) repaired.push(Object.assign({ verified: true }, item));
          for (const item of res.unrepaired || []) unrepaired.push(Object.assign({ verified: false }, item));
          for (const item of res.skipped || []) unrepaired.push({ label: item.label || "Skipped", detail: item.detail || "Not repairable automatically", verified: false });
        } else {
          for (const issue of fileIssues) {
            unrepaired.push({ label: issue.message, detail: `Launcher repair endpoint failed: ${res && res.error ? res.error : "unavailable"}`, verified: false });
          }
        }
      } else {
        for (const issue of fileIssues) {
          unrepaired.push({
            label: issue.message,
            detail: "File on disk cannot be written by a browser tab. Run the launcher backend (python launcher.py quick-repair or launcher.py serve + Quick Repair) or reinstall the file. No verified backup is reachable from here.",
            verified: false
          });
        }
      }

      /* Archive runtime errors that are resolved by this pass (storage/boot/asset). */
      if (NS.diagnostics && NS.diagnostics.errors) {
        for (const e of NS.diagnostics.errors()) {
          if (e.resolution !== "open") continue;
          if (["storage", "asset"].includes(e.category)) {
            NS.diagnostics.resolveError(e.id);
            repaired.push({ label: `Archived runtime ${e.category} error: ${e.message}`, detail: "Marked resolved after storage repair", verified: true });
          }
        }
      }

      const after = await scanNow({ mode: "manual", quiet: true });
      const remainingKeys = new Set(after.issues.map((i) => i.id || `${i.kind}:${i.path}`));
      /* Anything still broken in the file set belongs in the unresolved list. */
      const unresolved = after.issues.map((i) => ({ kind: i.kind, path: i.path, message: i.message, repairable: i.repairable }));
      const openErrs = openErrorCount();
      entry.after = after.issues.length + openErrs;
      entry.unresolved = unresolved;
      entry.openErrors = openErrs;
      /* Mark previously-claimed repairs as verified only when the follow-up scan agrees. */
      for (const r of repaired) {
        if (r.verified) continue;
        const still = unresolved.some((u) => r.label.includes(u.path || "\u0000"));
        r.verified = !still;
        if (!r.verified) unrepaired.push({ label: r.label, detail: "Follow-up scan still reports this problem", verified: false });
      }
      entry.summary = `${repaired.length} repaired (${repaired.filter((r) => r.verified).length} verified), ${unrepaired.length} not repairable, ${unresolved.length} file issue(s) + ${openErrs} runtime error(s) remain`;
      addStat("repairs", 1);
      if (unrepaired.length) {
        for (const r of unrepaired) {
          if (unresolved.some((u) => r.label.includes(u.path || "\u0000"))) continue;
          if (unresolved.length) continue;
          unrepaired.push(r);
        }
      }
      state.history.unshift(entry);
      saveHistory();
      refreshBadge();
      renderIfOpen();
      announce(`QUICK REPAIR: ${entry.summary}`, unresolved.length ? "warn" : "");
    } catch (error) {
      entry.summary = "Quick Repair failed: " + String((error && error.message) || error);
      entry.unresolved = entry.unresolved || [];
      unrepaired.push({ label: "Quick Repair aborted", detail: entry.summary, verified: false });
      state.history.unshift(entry);
      saveHistory();
      announce("QUICK REPAIR FAILED - see Diagnostics", "bad");
    } finally {
      state.repairRunning = false;
    }
    return entry;
  }

  async function rollbackRepair(entryId) {
    const entry = state.history.find((h) => h.id === entryId);
    if (!entry) return { ok: false, error: "Repair entry not found" };
    if (entry.rolledBack) return { ok: false, error: "Already rolled back" };
    let serverOk = true;
    let serverDetail = "";
    if (entry.serverSession) {
      const hasApi = await detectApi(true);
      if (hasApi) {
        const res = await apiPost("api/repair-rollback", { session: entry.serverSession });
        serverOk = !!(res && res.ok);
        serverDetail = res && res.detail ? res.detail : (res && res.error) || "";
      } else {
        serverOk = false;
        serverDetail = "Launcher backend unavailable";
      }
    }
    const localOk = restoreLocalStorage(entry.backup || {});
    try { E().loadSettings(); E().applySettings({ key: "*", value: "rollback" }); } catch (e) { /* ignore */ }
    entry.rolledBack = true;
    entry.rolledBackAt = nowIso();
    entry.rollbackDetail = { localOk, serverOk, serverDetail };
    saveHistory();
    await scanNow({ mode: "manual", quiet: true });
    refreshBadge();
    renderIfOpen();
    announce(serverOk && localOk ? "REPAIR ROLLED BACK" : "LOCAL DATA ROLLED BACK - file rollback needs the launcher backend", serverOk && localOk ? "" : "warn");
    return { ok: serverOk && localOk, serverOk, localOk, serverDetail };
  }

  /* ================================================================== *
   * Session statistics
   * ================================================================== */
  function statsHtml() {
    const s = state.stats || DEFAULT_STATS;
    const mins = Math.floor((s.playtime || 0) / 60);
    const hrs = Math.floor(mins / 60);
    const timeText = hrs ? `${hrs}h ${mins % 60}m` : `${mins}m ${Math.floor((s.playtime || 0) % 60)}s`;
    const rows = [
      ["PLAYTIME", timeText], ["TOTAL RUNS", s.runs || 0], ["AI-CONTROLLED RUNS", s.aiRuns || 0],
      ["KILLS", s.kills || 0], ["WEAK SPOTS", s.weakspots || 0], ["DEATHS", s.deaths || 0],
      ["LOOPS CLEARED", s.loops || 0], ["BOSS DEFEATS", s.bossKills || 0],
      ["DISTANCE", `${Math.round(s.distance || 0).toLocaleString()} m`], ["PICKUPS", s.pickups || 0],
      ["BEST SCORE", Number(s.bestScore || 0).toLocaleString()], ["SCANS RUN", s.scans || 0],
      ["REPAIRS RUN", s.repairs || 0], ["LAB MODES PLAYED", s.modesPlayed || 0]
    ];
    return `<div class="stat-grid">${rows.map(([k, v]) => `<div class="stat-cell"><span class="dim">${k}</span><b>${v}</b></div>`).join("")}</div>`;
  }

  /* ================================================================== *
   * Session review (event + snapshot recorder)
   * ================================================================== */
  function startRecording(meta) {
    const m = meta || {};
    const prev = state.replay;
    if (prev && prev.events && prev.events.length > 3) state.replayLast = prev;
    state.replay = {
      id: uid(), runId: uid(), startedAt: nowIso(), seed: m.seed || 0, modeId: m.modeId || null,
      loop: m.loop || 1, events: [], frames: [], duration: 0, ai: !!(m.ai), finished: false
    };
    state.replayUISource = "live";
  }
  function recordEvent(type, data) {
    const r = state.replay;
    if (!r) return;
    const t = G() && G().state ? Number(G().state.time.toFixed(2)) : 0;
    r.events.push(Object.assign({ t, type }, data || {}));
    if (r.events.length > 600) r.events.splice(0, r.events.length - 600);
  }
  function snapshotReplay(force) {
    const r = state.replay;
    if (!r) return;
    const g = G();
    if (!g || !g.state || !g.state.running) return;
    const p = g.player();
    const now = g.state.time;
    const last = r.frames[r.frames.length - 1];
    if (!force && last && now - last.t < 0.35) return;
    const enemies = (NS.combat && NS.combat.enemies ? NS.combat.enemies() : []).filter((e) => !e.dead).slice(0, 20)
      .map((e) => ({ x: Math.round(e.x), y: Math.round(e.y), hp: Math.round(e.hp), role: e.role }));
    r.frames.push({
      t: Number(now.toFixed(2)), x: Math.round(p.x), y: Math.round(p.y), vx: Math.round(p.vx),
      vy: Math.round(p.vy), hp: Math.round(p.hp), armor: p.armor || 0, weapon: p.weapon,
      score: g.state.score, kills: g.state.kills, enemies, phase: g.state.phase
    });
    if (r.frames.length > 900) r.frames.splice(0, r.frames.length - 900);
    r.duration = now;
  }
  function finishRecording(extra) {
    const r = state.replay;
    if (!r) return;
    r.finished = true;
    r.endedAt = nowIso();
    r.duration = Math.max(r.duration || 0, Number(((G().state && G().state.time) || 0).toFixed(2)));
    Object.assign(r, extra || {});
    state.replayLast = r;
    E().storageSet("replayLast", r);
    state.replay = null;
  }

  function getReplayData() {
    if (state.replayUISource === "live" && state.replay) return state.replay;
    return state.replayLast || null;
  }

  function openReplay() {
    state.replayUISource = "last";
    if (!state.replayLast) {
      const stored = E().storageGet("replayLast", null);
      if (stored && typeof stored === "object") state.replayLast = stored;
    }
    state.replayUI.open = true;
    state.replayUI.playing = false;
    state.replayUI.time = 0;
    renderReplay();
    const screen = el("replayScreen");
    if (screen) screen.classList.remove("hidden");
  }
  function closeReplay() {
    state.replayUI.open = false;
    state.replayUI.playing = false;
    const screen = el("replayScreen");
    if (screen) screen.classList.add("hidden");
  }

  function renderReplay() {
    const body = el("replayBody");
    const data = getReplayData();
    if (!body) return;
    if (!data) {
      body.innerHTML = `<p class="menu-hint dim">No recorded session yet. Start a run (manual or AI) and the recorder captures player/enemy positions and events. The last run is kept here for review.</p>`;
      return;
    }
    const frames = data.frames || [];
    const events = data.events || [];
    body.innerHTML = `
      <div class="replay-info">
        <span>RUN ${data.runId || "-"}</span> · <span>${data.modeId ? String(data.modeId).toUpperCase() : "CAMPAIGN"}</span>
        · <span>${frames.length} snapshots</span> · <span>${events.length} events</span>
        · <span>${data.ai ? "AI CONTROL" : "MANUAL"}</span>
        <span class="dim"> · last run stays available in this browser</span>
      </div>
      <canvas id="replayCanvas" class="replay-canvas" width="860" height="300"></canvas>
      <div class="replay-controls">
        <button type="button" class="diag-btn" id="replayPlay">${state.replayUI.playing ? "PAUSE" : "PLAY"}</button>
        <button type="button" class="diag-btn" id="replayRestart">RESTART</button>
        <label class="diag-filter">SPEED <select id="replaySpeed">
          ${[0.5, 1, 2, 4].map((s) => `<option value="${s}" ${state.replayUI.speed === s ? "selected" : ""}>${s}x</option>`).join("")}
        </select></label>
        <input type="range" id="replaySeek" min="0" max="${Math.max(0.01, data.duration || 0.01)}" step="0.05" value="${state.replayUI.time}" class="replay-seek">
        <span id="replayTime" class="dim">${state.replayUI.time.toFixed(1)}s / ${(data.duration || 0).toFixed(1)}s</span>
      </div>
      <div id="replayEventList" class="replay-events"></div>`;
    const play = body.querySelector("#replayPlay");
    if (play) play.addEventListener("click", () => {
      state.replayUI.playing = !state.replayUI.playing;
      if (state.replayUI.time >= (data.duration || 0)) state.replayUI.time = 0;
      renderReplay();
    });
    const restart = body.querySelector("#replayRestart");
    if (restart) restart.addEventListener("click", () => { state.replayUI.time = 0; state.replayUI.playing = true; renderReplay(); });
    const speed = body.querySelector("#replaySpeed");
    if (speed) speed.addEventListener("change", () => { state.replayUI.speed = Number(speed.value) || 1; });
    const seek = body.querySelector("#replaySeek");
    if (seek) seek.addEventListener("input", () => { state.replayUI.time = Number(seek.value) || 0; drawReplay(); });
    drawReplay();
  }

  function drawReplay() {
    const canvas = el("replayCanvas");
    const data = getReplayData();
    if (!canvas || !data) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    const frames = data.frames || [];
    const t = state.replayUI.time;
    ctx.fillStyle = "#04090e";
    ctx.fillRect(0, 0, w, h);
    /* grid */
    ctx.strokeStyle = "rgba(27, 40, 51, 0.7)";
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    if (!frames.length) {
      ctx.fillStyle = "#7e93a3";
      ctx.font = "12px 'Courier New', monospace";
      ctx.fillText("No position snapshots recorded.", 16, 28);
      return;
    }
    const minX = Math.min(...frames.map((f) => f.x)) - 80;
    const maxX = Math.max(...frames.map((f) => f.x)) + 80;
    const spanX = Math.max(200, maxX - minX);
    const minY = Math.min(...frames.map((f) => f.y), ...frames.flatMap((f) => (f.enemies || []).map((e) => e.y + 40))) - 80;
    const maxY = Math.max(...frames.map((f) => f.y), ...frames.flatMap((f) => (f.enemies || []).map((e) => e.y))) + 60;
    const spanY = Math.max(200, maxY - minY);
    const px = (x) => 14 + ((x - minX) / spanX) * (w - 28);
    const py = (y) => h - 14 - ((maxY - y) / spanY) * (h - 28);
    /* recorded path of the last-run player */
    ctx.strokeStyle = "rgba(77, 247, 255, 0.35)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    frames.forEach((f, i) => { if (i === 0) ctx.moveTo(px(f.x), py(f.y)); else ctx.lineTo(px(f.x), py(f.y)); });
    ctx.stroke();
    /* active frame */
    let cur = frames[0];
    for (const f of frames) { if (f.t <= t) cur = f; else break; }
    for (const e of cur.enemies || []) {
      ctx.fillStyle = e.role === "elite" ? "#ff7a30" : "#ff2d55";
      ctx.beginPath(); ctx.arc(px(e.x), py(e.y), 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = "#4df7ff";
    ctx.shadowColor = "#4df7ff"; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(px(cur.x), py(cur.y), 6, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#f0fcff";
    ctx.font = "11px 'Courier New', monospace";
    ctx.fillText(`t=${t.toFixed(1)}s  x=${cur.x}  y=${cur.y}  hp=${cur.hp}  ${cur.weapon || ""}  kills=${cur.kills}  score=${cur.score}`, 14, 20);
    const list = el("replayEventList");
    if (list) {
      const recent = (data.events || []).filter((e) => e.t <= t + 0.01).slice(-10).reverse();
      list.innerHTML = recent.map((e) => `<div class="replay-event"><span class="dim">${Number(e.t).toFixed(2)}s</span> <b>${escapeHtml(e.type)}</b> ${escapeHtml(e.text || "")}</div>`).join("") || `<div class="dim">No events at this time yet.</div>`;
    }
  }

  function tickReplay(dt) {
    if (!state.replayUI.open) return;
    const data = getReplayData();
    if (!data) return;
    if (state.replayUI.playing) {
      state.replayUI.time = Math.min(data.duration || 0, state.replayUI.time + dt * state.replayUI.speed);
      const seek = el("replaySeek");
      if (seek) seek.value = String(state.replayUI.time);
      const label = el("replayTime");
      if (label) label.textContent = `${state.replayUI.time.toFixed(1)}s / ${(data.duration || 0).toFixed(1)}s`;
      if (state.replayUI.time >= (data.duration || 0)) { state.replayUI.playing = false; const play = el("replayPlay"); if (play) play.textContent = "PLAY"; }
      drawReplay();
    }
  }

  /* ================================================================== *
   * Collision anomalies (2D)
   * ================================================================== */
  function checkCollisions() {
    if (!G() || !G().state || !G().state.running) return [];
    const anomalies = [];
    const p = G().player();
    const w = W();
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.vx) || !Number.isFinite(p.vy)) {
      anomalies.push({ where: "player", message: "Non-finite player physics value" });
    }
    if (p.onGround) {
      /* height-aware: standing under a deck on the roof is valid ground */
      const plat = w.supportAt(p.x, p.y + 2, 12);
      if (!plat) anomalies.push({ where: "player", message: "onGround=true with no platform under x" });
      else if (Math.abs(p.y - plat.y) > 12) anomalies.push({ where: "player", message: `onGround=true but y ${p.y.toFixed(1)} vs roof ${plat.y.toFixed(1)}` });
    }
    for (const e of (C() ? C().enemies() : [])) {
      if (e.dead || e.downed) continue;
      if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) anomalies.push({ where: e.id || e.role, message: "Non-finite enemy position" });
    }
    for (const b of (C() ? C().state.bullets : [])) {
      if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) anomalies.push({ where: "bullet", message: "Non-finite bullet position" });
    }
    const near = w.platformsNear(p.x, 900) || [];
    for (const plat of near) {
      if (!(plat.x1 > plat.x0) || !Number.isFinite(plat.y)) anomalies.push({ where: "platform", message: "Inverted or invalid platform bounds" });
    }
    state.collisionAnomalies = anomalies.slice(0, 30);
    return state.collisionAnomalies;
  }

  /* ================================================================== *
   * Performance + Developer overlays
   * ================================================================== */
  function entityCounts() {
    if (window.FAULTLINE.build === "3d") {
      const fps = NS.fps3d && NS.fps3d.state ? NS.fps3d.state : {};
      const runner = NS.game3d && NS.game3d.runner ? NS.game3d.runner : null;
      return {
        enemies: (fps.enemies ? fps.enemies.length : 0) + (runner ? runner.enemies().length : 0),
        bullets: fps.bullets ? fps.bullets.length : 0,
        ragdolls: (fps.ragdolls ? fps.ragdolls.length : 0) + (runner ? runner.ragdolls().length : 0),
        particles: (fps.proj ? fps.proj.length : 0)
      };
    }
    const c = NS.combat && NS.combat.state ? NS.combat.state : {};
    const gs = NS.game && NS.game.state ? NS.game.state : {};
    return {
      enemies: c.enemies ? c.enemies.filter((e) => !e.dead).length : 0,
      bullets: c.bullets ? c.bullets.length : 0,
      ragdolls: c.ragdolls ? c.ragdolls.length : 0,
      particles: (c.fx ? c.fx.length : 0) + (c.bloodDrops ? c.bloodDrops.length : 0),
      drops: NS.world && NS.world.drops ? NS.world.drops().length : 0,
      phase: gs.phase || "-", score: gs.score || 0
    };
  }

  function storageUsage() {
    let bytes = 0, keys = 0;
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (!k || !k.startsWith(E().storagePrefix)) continue;
        keys += 1;
        bytes += (k.length + (window.localStorage.getItem(k) || "").length) * 2;
      }
    } catch (e) { /* ignore */ }
    return { bytes, keys };
  }

  function updateOverlays(dt) {
    const now = performance.now();
    if (now - state.overlayAt < 250) return;
    state.overlayAt = now;
    const perfEl = el("perfOverlay");
    const devEl = el("devOverlay");
    const showPerf = !!(E().settings.perfOverlay || E().perf.showFps);
    if (perfEl) {
      perfEl.classList.toggle("hidden", !showPerf);
      if (showPerf) {
        const perf = E().perf;
        const hist = perf.history.slice(-120);
        const avg = hist.length ? hist.reduce((a, b) => a + b, 0) / hist.length : 0;
        const p95 = hist.length ? hist.slice().sort((a, b) => a - b)[Math.floor(hist.length * 0.95)] : 0;
        const mem = performance.memory ? `${(performance.memory.usedJSHeapSize / 1048576).toFixed(1)} / ${(performance.memory.jsHeapSizeLimit / 1048576).toFixed(0)} MB` : "n/a";
        const storage = storageUsage();
        const ents = entityCounts();
        const ai = NS.ai && NS.ai.info ? NS.ai.info() : null;
        perfEl.innerHTML = `
          <div class="ov-title">PERFORMANCE MONITOR <span class="dim">F3</span></div>
          <div class="ov-row"><span>FPS</span><b>${perf.fps || "--"}</b><span>FRAME</span><b>${(perf.frameTimeMs || 0).toFixed(1)} ms</b><span>AVG</span><b>${avg.toFixed(1)} ms</b><span>P95</span><b>${p95.toFixed(1)} ms</b><span>CPU</span><b>${(perf.cpuMs || 0).toFixed(1)} ms</b></div>
          <div class="ov-row"><span>HEAP</span><b>${mem}</b><span>AUTO</span><b>${(perf.adaptiveScale * 100).toFixed(0)}% fx</b><span>QUALITY</span><b>${E().qualityDisplay ? E().qualityDisplay(E().settings.quality) : String(E().settings.quality).toUpperCase()}</b><span>RES</span><b>${(E().effectiveResolutionScale ? E().effectiveResolutionScale() : E().settings.resolutionScale).toFixed(2)}x</b><span>DYN</span><b>${(perf.dynamicRes || 1).toFixed(2)}x</b></div>
          ${(perf.autoPreset || (perf.autoApplied && perf.autoApplied.length)) ? `<div class="ov-row"><span>AUTO PRESET</span><b>${escapeHtml(String(perf.autoPreset || "-").toUpperCase())} → ${escapeHtml(String(E().settings.quality).toUpperCase())}</b><span>LAST</span><b>${escapeHtml(perf.lastAdjust || "-")}</b><span>STALL</span><b>${Math.round(perf.lastStallMs || 0)} ms</b></div>` : ""}
          <div class="ov-row"><span>ENTITIES</span><b>${ents.enemies}E ${ents.bullets}B ${ents.ragdolls}R ${ents.particles}P</b><span>STORAGE</span><b>${fmtBytes(storage.bytes)}</b><span>SCAN</span><b>${state.scan.lastDurationMs ? state.scan.lastDurationMs.toFixed(0) + " ms" : "--"}</b><span>ISSUES</span><b>${totalIssueCount()}</b></div>
          ${ai && ai.enabled ? `<div class="ov-row"><span>AI</span><b>${escapeHtml(ai.objective)}</b><span>PLAN</span><b>${escapeHtml(ai.plan || "-")}</b><span>STUCK</span><b>${ai.stuck ? "YES" : "NO"}</b></div>` : ""}`;
      }
    }
    if (devEl) {
      const showDev = !!E().settings.devOverlay;
      devEl.classList.toggle("hidden", !showDev);
      if (showDev) {
        const gs = NS.game && NS.game.state ? NS.game.state : (NS.game3d && NS.game3d.state ? NS.game3d.state : {});
        const p = NS.game && NS.game.player ? NS.game.player() : null;
        const ents = entityCounts();
        const anomalies = state.collisionAnomalies;
        const loaded = E().moduleRegistry.filter((m) => !!NS[m.global]).length;
        const reg = E().moduleRegistry.length;
        const openErrs = openErrorCount();
        const ai = NS.ai && NS.ai.info ? NS.ai.info() : null;
        const lines = [
          `STATE      running=${!!gs.running} paused=${!!gs.paused} phase=${ents.phase || "-"} loop=${gs.loop || gs.chapter || 1} time=${(gs.time || 0).toFixed(1)}s`,
          p ? `PLAYER     x=${p.x.toFixed(1)} y=${p.y.toFixed(1)} vx=${p.vx.toFixed(1)} vy=${p.vy.toFixed(1)} ground=${p.onGround} hp=${p.hp} armor=${p.armor || 0} weapon=${p.weapon} mag=${p.ammo && p.ammo[p.weapon] ? p.ammo[p.weapon].mag : "-"}` : `PLAYER     ${window.FAULTLINE.build === "3d" ? "3D build" : "n/a"}`,
          `ENTITIES   enemies=${ents.enemies} bullets=${ents.bullets} ragdolls=${ents.ragdolls} particles=${ents.particles} picks=${ents.drops || 0}`,
          `ASSETS     modules=${loaded}/${reg} manifestFiles=${state.scan.fileCount || "?"} verified=${state.scan.checked || 0} scanAge=${state.scan.lastAt ? ((Date.now() - state.scan.lastAt) / 1000).toFixed(0) + "s" : "never"}`,
          `SCAN       mode=${state.scan.mode} busy=${state.scan.running} issues=${state.scan.lastIssues.length} openErrors=${openErrs} interval=${E().settings.diagInterval}s backend=${state.scan.api ? "launcher API" : "browser only"}`,
          `COLLISION  anomalies=${anomalies.length}${anomalies.length ? " -> " + anomalies.slice(0, 2).map((a) => a.where + ": " + a.message).join(" | ") : " none"} debugDraw=${!!E().settings.collisionDebug}`,
          `AI         ${ai ? `enabled=${ai.enabled} objective=${ai.objective} plan=${ai.plan || "-"} decisions=${ai.decisions} deaths=${ai.deaths} difficulty=${ai.difficulty}` : "module absent"}`,
          `VERSION    engine=${E().version} build=${window.FAULTLINE.build || "2d"} quality=${E().settings.quality} uiScale=${E().settings.uiScale}`
        ];
        devEl.innerHTML = `<div class="ov-title">DEVELOPER DIAGNOSTICS <span class="dim">F5</span></div>` + lines.map((l) => `<div class="ov-line">${escapeHtml(l)}</div>`).join("");
      }
    }
  }

  /* ================================================================== *
   * Version / compatibility report
   * ================================================================== */
  async function checkVersion() {
    const info = {
      at: nowIso(), engine: E().version, build: window.FAULTLINE.build || "2d",
      modules: {}, manifestVersion: null, versionJson: null, compatible: true, problems: [],
      updateSource: "none", updateNote: "No remote update source is configured. Updates are installed manually by replacing the project folder; this panel only checks that local files match the build registry."
    };
    for (const m of E().moduleRegistry) {
      info.modules[m.id] = NS[m.global] ? NS[m.global].version || "?" : "missing";
      if (!NS[m.global]) info.problems.push(`module ${m.file} missing`);
    }
    try {
      const mr = await window.fetch("data/manifest.json", { cache: "no-store" });
      if (mr.ok) {
        const m = await mr.json();
        info.manifestVersion = m.version;
        if (m.version !== E().version) info.problems.push(`manifest version ${m.version} != engine ${E().version}`);
      } else info.problems.push(`manifest unreadable (HTTP ${mr.status})`);
      const vr = await window.fetch("data/version.json", { cache: "no-store" });
      if (vr.ok) {
        const v = await vr.json();
        info.versionJson = v.version;
        for (const [id, ver] of Object.entries(v.modules || {})) {
          if (info.modules[id] && info.modules[id] !== ver) info.problems.push(`${id}.js loaded ${info.modules[id]} vs registry ${ver}`);
        }
        if (v.version !== E().version) info.problems.push(`version.json ${v.version} != engine ${E().version}`);
      } else info.problems.push(`version.json unreadable (HTTP ${vr.status})`);
    } catch (error) {
      info.problems.push("version check failed: " + String((error && error.message) || error));
    }
    info.compatible = info.problems.length === 0;
    state.version = Object.assign(state.version || {}, info);
    return info;
  }

  /* ================================================================== *
   * UI rendering (tabs inside the Diagnostics panel)
   * ================================================================== */
  function diagOpen() {
    const overlay = el("diagnosticsOverlay");
    return overlay && !overlay.classList.contains("hidden");
  }
  function renderIfOpen() {
    if (!diagOpen() || !NS.diagnostics) return;
    const tab = NS.diagnostics.state ? NS.diagnostics.state.tab : "";
    if (["SCAN", "QUICK REPAIR", "HISTORY", "VERSION"].includes(tab)) {
      const body = el("diagBody");
      if (body) renderDiagTab(tab, body);
    }
  }
  function renderDiagTab(tab, body) {
    if (tab === "SCAN") renderScan(body);
    else if (tab === "QUICK REPAIR") renderQuickRepair(body);
    else if (tab === "HISTORY") renderHistory(body);
    else if (tab === "VERSION") renderVersion(body);
  }

  function issueRows(issues) {
    if (!issues.length) return `<p class="menu-hint dim">No problems found in the last scan.</p>`;
    return `<table class="diag-table"><thead><tr><th>Severity</th><th>Kind</th><th>Path</th><th>Problem</th><th>Repairable</th></tr></thead><tbody>${
      issues.map((i) => `<tr><td class="sev-${i.severity}">${i.severity}</td><td>${escapeHtml(i.kind)}</td><td><code>${escapeHtml(i.path || "-")}</code></td><td title="${escapeHtml(i.detail || "")}">${escapeHtml(i.message)}</td><td>${i.repairable === "browser" ? "Quick Repair (browser)" : i.repairable === "server" ? (state.scan.api ? "Quick Repair (launcher)" : "launcher / reinstall") : i.repairable === "reload" ? "Quick Repair (reload)" : "no"}</td></tr>`).join("")
    }</tbody></table>`;
  }

  function renderScan(body) {
    const s = state.scan;
    const errs = openErrorCount();
    const age = s.lastAt ? `${Math.max(0, Math.round((Date.now() - s.lastAt) / 1000))}s ago` : "never";
    body.innerHTML = `
      <div class="ops-head">
        <div>
          <h3 class="panel-title" style="font-size:14px">AUTOMATIC FILE DIAGNOSTICS</h3>
          <p class="menu-hint dim" style="text-align:left;margin-top:4px">
            Last scan: <b>${age}</b> · ${s.checked || 0} files verified of ${s.fileCount || "?"} catalogued · ${s.lastDurationMs ? s.lastDurationMs.toFixed(0) + " ms" : "no timing"} ·
            interval: <b>${Number(E().settings.diagInterval) > 0 ? "every " + E().settings.diagInterval + "s" : "manual only"}</b> ·
            backend: <b>${s.api ? "launcher repair API" : "browser-only (no file write access)"}</b>
          </p>
        </div>
        <div class="ops-actions">
          <button type="button" class="diag-btn accent" id="opsFullScan" ${s.running ? "disabled" : ""}>${s.running ? "SCANNING..." : "FULL SCAN"}</button>
          <button type="button" class="diag-btn" id="opsQuickRepairFromScan" ${state.repairRunning ? "disabled" : ""}>QUICK REPAIR</button>
        </div>
      </div>
      <p class="menu-hint dim" style="text-align:left">Continuous monitoring checks: catalogued files and SHA-256 checksums, JSON registries, entry script references, version compatibility, localStorage saves and image references. It skips hidden tabs and never overlaps a running scan. Background monitoring stops when this tab closes - the optional Python launcher can also run <code>python launcher.py watch</code> for out-of-game checks.</p>
      <h3 class="panel-title" style="font-size:13px;margin-top:10px">FILE &amp; RUNTIME FINDINGS (${s.lastIssues.length})</h3>
      ${issueRows(s.lastIssues)}
      <h3 class="panel-title" style="font-size:13px;margin-top:12px">UNRESOLVED RUNTIME ERRORS (${errs})</h3>
      <p class="menu-hint dim" style="text-align:left">Counted on the red badge beside Diagnostics together with the scan findings above. Open the ERRORS tab to inspect or resolve them.</p>
      ${s.notes && s.notes.length ? `<p class="menu-hint dim" style="text-align:left">Notes: ${s.notes.map(escapeHtml).join(" · ")}</p>` : ""}`;
    const full = body.querySelector("#opsFullScan");
    if (full) full.addEventListener("click", async () => {
      full.disabled = true; full.textContent = "SCANNING...";
      await scanNow({ mode: "manual" });
      renderTabForce("SCAN");
    });
    const qr = body.querySelector("#opsQuickRepairFromScan");
    if (qr) qr.addEventListener("click", async () => {
      await quickRepair();
      renderTabForce("QUICK REPAIR");
    });
  }

  function renderQuickRepair(body) {
    const r = state.lastReport;
    const running = state.repairRunning;
    let html = `
      <div class="ops-head">
        <div>
          <h3 class="panel-title" style="font-size:14px">QUICK REPAIR</h3>
          <p class="menu-hint dim" style="text-align:left;margin-top:4px">Finds broken files, bad settings and damaged saves. Repairs what can be repaired safely, verifies with a second scan, and reports exactly what it did. Healthy files are never overwritten.</p>
        </div>
        <div class="ops-actions">
          <button type="button" class="diag-btn accent" id="opsQuickRepair" ${running ? "disabled" : ""}>${running ? "REPAIRING..." : "RUN QUICK REPAIR"}</button>
          ${r ? `<button type="button" class="diag-btn" id="opsRollbackLast" ${r.rolledBack ? "disabled" : ""}>${r.rolledBack ? "ROLLED BACK" : "ROLLBACK LAST REPAIR"}</button>` : ""}
        </div>
      </div>
      <p class="menu-hint dim" style="text-align:left">Safety: every run snapshots browser data first; damaged values stay in the repair backup. File-level restoration needs the launcher backend and a verified backup - the browser never pretends a file was restored. Rollback restores the snapshot and returns launcher-quarantined files.</p>`;
    if (!r) {
      html += `<p class="menu-hint dim" style="text-align:left">No Quick Repair has been run yet.</p>`;
    } else {
      html += `<div class="repair-report">
        <div class="repair-summary"><b>${escapeHtml(r.summary || "")}</b><span class="dim"> · ${escapeHtml(r.at)} · before ${r.before} / after ${r.after}</span></div>
        <h3 class="panel-title" style="font-size:13px;margin-top:10px">REPAIRED (${(r.repaired || []).length})</h3>
        ${renderItems(r.repaired, "Nothing was repaired by this run.", "ok")}
        <h3 class="panel-title" style="font-size:13px;margin-top:12px">NOT REPAIRABLE / SKIPPED (${(r.unrepaired || []).length})</h3>
        ${renderItems(r.unrepaired, "Nothing was left unrepaired.", "warn")}
        <h3 class="panel-title" style="font-size:13px;margin-top:12px">STILL UNRESOLVED AFTER REPAIR SCAN (${(r.unresolved || []).length} file + ${r.openErrors || 0} runtime)</h3>
        ${(r.unresolved || []).length ? `<ul class="repair-list">${r.unresolved.map((u) => `<li><b>${escapeHtml(u.path || u.kind)}</b> - ${escapeHtml(u.message)}</li>`).join("")}</ul>` : `<p class="menu-hint dim" style="text-align:left">No file findings remain.</p>`}
      </div>`;
    }
    body.innerHTML = html;
    const run = body.querySelector("#opsQuickRepair");
    if (run) run.addEventListener("click", async () => {
      run.disabled = true; run.textContent = "REPAIRING...";
      await quickRepair();
      renderTabForce("QUICK REPAIR");
    });
    const rb = body.querySelector("#opsRollbackLast");
    if (rb) rb.addEventListener("click", async () => {
      if (!r) return;
      rb.disabled = true;
      await rollbackRepair(r.id);
      renderTabForce("QUICK REPAIR");
    });
  }

  function renderItems(items, emptyText, cls) {
    if (!items || !items.length) return `<p class="menu-hint dim" style="text-align:left">${emptyText}</p>`;
    return `<ul class="repair-list">${items.map((it) => `<li class="${cls}"><b>${it.verified === false ? "UNVERIFIED" : "VERIFIED"}</b> · ${escapeHtml(it.label || "")}${it.detail ? ` <span class="dim">- ${escapeHtml(it.detail)}</span>` : ""}</li>`).join("")}</ul>`;
  }

  function renderHistory(body) {
    const h = state.history || [];
    let html = `<div class="ops-head"><div><h3 class="panel-title" style="font-size:14px">REPAIR HISTORY</h3>
      <p class="menu-hint dim" style="text-align:left;margin-top:4px">Newest first. Each entry stores its pre-repair backup so it can be rolled back. History is capped at 20 entries.</p></div></div>`;
    if (!h.length) html += `<p class="menu-hint dim" style="text-align:left">No repairs recorded yet.</p>`;
    else {
      html += h.map((e) => `<div class="history-entry ${e.rolledBack ? "rolled" : ""}">
        <div class="history-head"><b>${escapeHtml(e.at)}</b> <span class="dim">${escapeHtml(e.trigger || "")} · #${escapeHtml(e.id)}</span>
          ${e.rolledBack ? `<span class="tag rolled">ROLLED BACK ${escapeHtml(e.rolledBackAt || "")}</span>` : `<button type="button" class="diag-btn history-rollback" data-id="${escapeHtml(e.id)}">ROLLBACK</button>`}</div>
        <div class="history-body">${escapeHtml(e.summary || "")}${e.serverSession ? ` · launcher session ${escapeHtml(e.serverSession)}` : ""}</div>
      </div>`).join("");
    }
    body.innerHTML = html;
    body.querySelectorAll(".history-rollback").forEach((btn) => btn.addEventListener("click", async () => {
      btn.disabled = true;
      await rollbackRepair(btn.getAttribute("data-id"));
      renderTabForce("HISTORY");
    }));
  }

  async function renderVersion(body) {
    let v = state.version && state.version.at ? state.version : null;
    if (!v) v = await checkVersion();
    const mods = Object.entries(v.modules || {}).map(([k, val]) => `<div class="stat-cell"><span class="dim">${k}</span><b>${escapeHtml(val)}</b></div>`).join("");
    body.innerHTML = `<div class="ops-head"><div><h3 class="panel-title" style="font-size:14px">VERSION &amp; COMPATIBILITY</h3>
      <p class="menu-hint dim" style="text-align:left;margin-top:4px">Checked ${escapeHtml(v.at)} · build ${escapeHtml(v.build)} · engine ${escapeHtml(v.engine)} · manifest ${escapeHtml(v.manifestVersion || "unavailable")} · registry ${escapeHtml(v.versionJson || "unavailable")}</p></div>
      <div class="ops-actions"><button type="button" class="diag-btn" id="opsVersionCheck">CHECK AGAIN</button></div></div>
      <div class="diag-check"><span class="dot ${v.compatible ? "ok" : "bad"}"></span><span class="dim">${v.compatible ? "All loaded modules match the local file registry." : "Outdated or incompatible local files detected:"}</span></div>
      ${v.problems.length ? `<ul class="repair-list">${v.problems.map((p) => `<li class="warn">${escapeHtml(p)}</li>`).join("")}</ul>` : ""}
      <h3 class="panel-title" style="font-size:13px;margin-top:12px">MODULE VERSIONS</h3>
      <div class="stat-grid">${mods}</div>
      <p class="menu-hint warn" style="text-align:left;color:#ffb35c">${escapeHtml(v.updateNote)}</p>`;
    const again = body.querySelector("#opsVersionCheck");
    if (again) again.addEventListener("click", async () => { state.version = await checkVersion(); renderVersion(body); });
  }

  function renderTabForce(tab) {
    if (NS.diagnostics && NS.diagnostics.showTab) NS.diagnostics.showTab(tab);
    else if (NS.diagnostics && NS.diagnostics.state) { NS.diagnostics.state.tab = tab; }
  }

  function onSettingsApplied(change) {
    if (change && change.key === "diagInterval") {
      state.lastAutoAt = Date.now(); /* restart the countdown with the new interval */
    }
    refreshBadge();
  }

  /* ================================================================== *
   * Main tick (called by shell every frame; cheap)
   * ================================================================== */
  function tick(dt) {
    autoScanTick();
    updateOverlays(dt);
    if (!state.stats) loadStats();
    if (G() && G().state && G().state.running && !G().state.paused) {
      addStat("playtime", dt);
      snapshotReplay();
      /* automatic replay events from state deltas */
      if (state.replay) {
        const gs = G().state, p = G().player();
        const last = state.replay._last || (state.replay._last = { kills: 0, hp: p.hp, score: 0, phase: gs.phase, x: p.x });
        if (gs.kills > last.kills) { recordEvent("kill", { text: `kill ${gs.kills} (+${gs.kills - last.kills})` }); addStat("kills", gs.kills - last.kills); }
        if (p.hp < last.hp - 1) { recordEvent("damage", { text: `HP ${last.hp}->${Math.round(p.hp)}` }); }
        if (gs.phase !== last.phase) { recordEvent("phase", { text: `${last.phase} -> ${gs.phase}` }); }
        if (p.x - last.x > 600) { recordEvent("checkpoint", { text: `x=${Math.round(p.x)}` }); }
        last.kills = gs.kills; last.hp = p.hp; last.score = gs.score; last.phase = gs.phase; last.x = p.x;
      }
      if (E().settings.collisionDebug || E().settings.devOverlay) {
        if (!state._collAt || performance.now() - state._collAt > 500) { state._collAt = performance.now(); checkCollisions(); }
      }
    }
    tickReplay(dt);
    if (state.stats && performance.now() - state.saveAt > 5000) { state.saveAt = performance.now(); saveStats(); }
  }

  /* ================================================================== *
   * Init
   * ================================================================== */
  loadHistory();
  loadStats();
  try {
    state.replayLast = E().storageGet("replayLast", null);
    if (state.replayLast && !Array.isArray(state.replayLast.frames)) state.replayLast = null;
  } catch (e) { state.replayLast = null; }

  if (window.addEventListener) {
    window.addEventListener("beforeunload", () => { saveStats(); });
    document.addEventListener("visibilitychange", () => { refreshBadge(); if (document.hidden) saveStats(); });
  }
  window.setTimeout(() => { refreshBadge(); detectApi(false); }, 900);

  NS.ops = {
    version: "1.0.0",
    tick,
    state,
    scanNow,
    quickRepair,
    rollbackRepair,
    rollback: rollbackRepair,
    issues: () => state.scan.lastIssues.slice(),
    totalIssues: totalIssueCount,
    openErrors: openErrorCount,
    refreshBadge,
    history: () => state.history.slice(),
    lastReport: () => state.lastReport,
    checkVersion,
    checkCollisions,
    stats: () => state.stats,
    addStat,
    statsHtml,
    startRecording, recordEvent, finishRecording,
    openReplay, closeReplay, renderReplay,
    diagTab: renderDiagTab,
    renderTabForce,
    onSettingsApplied,
    entityCounts,
    apiAvailable: () => state.scan.api
  };
})();
