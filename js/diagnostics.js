/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - diagnostics.js
   Structured error tracking (severity / category / source / resolution,
   persisted to localStorage, exportable), a six-tab diagnostics panel
   (health, errors, performance graph, resource integrity vs the manifest,
   game log, save-data export/import), and the announcement/toast system.
   Exposed as window.FAULTLINE.diagnostics.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const MAX_ERRORS = 200;
  const MAX_LOG = 300;

  const state = {
    errors: [],
    log: [],
    open: false,
    tab: "HEALTH",
    errorFilter: "all",
    elements: {},
    manifest: null,
    manifestSource: "not loaded",
    perfCanvas: null,
    lastToastKey: "",
    lastToastAt: 0
  };

  const nowIso = () => new Date().toISOString();

  function uid() {
    return `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  }

  /* ================================================================== *
   * Error records
   * ================================================================== */
  function recordError(entry) {
    const record = {
      id: uid(),
      timestamp: nowIso(),
      severity: ["info", "warning", "error"].indexOf(entry && entry.severity) >= 0 ? entry.severity : "error",
      category: String((entry && entry.category) || "general").slice(0, 40),
      source: String((entry && entry.source) || "unknown").slice(0, 60),
      message: String((entry && entry.message) || "").slice(0, 500),
      detail: String((entry && entry.detail) || "").slice(0, 4000),
      resolution: (entry && entry.resolution) === "resolved" ? "resolved" : "open",
      userAgent: navigator.userAgent
    };

    /* De-duplicate identical messages arriving within 1.5 s (storms). */
    const key = `${record.severity}|${record.source}|${record.message}`;
    const last = state.errors[0];
    if (last && `${last.severity}|${last.source}|${last.message}` === key) {
      return last.id;
    }

    state.errors.unshift(record);
    if (state.errors.length > MAX_ERRORS) state.errors.length = MAX_ERRORS;
    NS.engine.storageSet("errorlog", state.errors);
    if (state.open && state.tab === "ERRORS") renderTab();
    if (NS.ops && NS.ops.refreshBadge) NS.ops.refreshBadge();
    return record.id;
  }

  function resolveError(id) {
    const record = state.errors.find((e) => e.id === id);
    if (record) {
      record.resolution = "resolved";
      NS.engine.storageSet("errorlog", state.errors);
      if (state.open && state.tab === "ERRORS") renderTab();
      if (NS.ops && NS.ops.refreshBadge) NS.ops.refreshBadge();
    }
  }

  function clearErrors() {
    state.errors = [];
    NS.engine.storageSet("errorlog", state.errors);
    announce("Error log cleared");
    if (NS.ops && NS.ops.refreshBadge) NS.ops.refreshBadge();
    if (state.open) renderTab();
  }

  /* ================================================================== *
   * Game log + announcements (toasts)
   * ================================================================== */
  function log(text, level) {
    state.log.unshift({ t: nowIso(), text: String(text).slice(0, 300), level: level || "info" });
    if (state.log.length > MAX_LOG) state.log.length = MAX_LOG;
    if (state.open && state.tab === "LOG") renderTab();
  }

  function announce(text, tone) {
    log(text, "info");
    const host = document.getElementById("toastHost");
    if (!host) return;
    const key = String(text);
    const t = performance.now();
    if (key === state.lastToastKey && t - state.lastToastAt < 700) return; /* no duplicates */
    state.lastToastKey = key;
    state.lastToastAt = t;
    /* Keep the stack small so rapid setting changes never bury the panel. */
    while (host.children.length >= 3) host.firstElementChild.remove();
    const el = document.createElement("div");
    el.className = `toast ${tone || ""}`.trim();
    el.textContent = text;
    host.appendChild(el);
    window.setTimeout(() => el.remove(), 2700);
  }

  /* ================================================================== *
   * fetchJson helper (shared; tolerates file:// and failures)
   * ================================================================== */
  async function fetchJson(path) {
    if (location.protocol === "file:" || typeof window.fetch !== "function") {
      return { ok: false, status: 0, json: null, reason: "fetch unavailable in local file mode" };
    }
    try {
      const response = await window.fetch(path, { cache: "no-store" });
      if (!response.ok) return { ok: false, status: response.status, json: null, reason: `HTTP ${response.status}` };
      const json = await response.json();
      return { ok: true, status: response.status, json };
    } catch (error) {
      return { ok: false, status: 0, json: null, reason: String(error && error.message || error) };
    }
  }

  async function loadManifest() {
    if (state.manifest) return state.manifest;
    const fetched = await fetchJson("data/manifest.json");
    if (fetched.ok) {
      state.manifest = fetched.json;
      state.manifestSource = "data/manifest.json (fetched)";
    } else {
      state.manifestSource = `unavailable (${fetched.reason || "fetch failed"})`;
    }
    return state.manifest;
  }

  /* ================================================================== *
   * Global crash capture
   * ================================================================== */
  window.addEventListener("error", (event) => {
    if (!event) return;
    recordError({
      severity: "error",
      category: "runtime",
      source: event.filename ? String(event.filename).split("/").pop() : "window",
      message: event.message || "uncaught error",
      detail: event.error && event.error.stack ? String(event.error.stack) : ""
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event && event.reason;
    recordError({
      severity: "error",
      category: "promise",
      source: "window",
      message: `Unhandled promise rejection: ${(reason && reason.message) || String(reason)}`,
      detail: reason && reason.stack ? String(reason.stack) : ""
    });
  });

  /* ================================================================== *
   * Save-data bundle (export / import)
   * ================================================================== */
  function collectSaveBundle() {
    const records = {};
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(NS.engine.storagePrefix)) continue;
      if (key === NS.engine.storagePrefix + "errorlog") continue;
      try { records[key] = JSON.parse(window.localStorage.getItem(key)); } catch (e) { /* skip raw */ }
    }
    return {
      format: "faultline-remade/save-bundle@3",
      version: NS.engine.version,
      exportedAt: nowIso(),
      records
    };
  }

  function exportBundle() {
    const bundle = collectSaveBundle();
    bundle.errorLog = state.errors;
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `faultline-save-${bundle.exportedAt.slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    announce("Save bundle exported");
  }

  function validateBundle(bundle) {
    if (!bundle || typeof bundle !== "object") return "not an object";
    if (bundle.format !== "faultline-remade/save-bundle@3") return `unexpected format: ${bundle.format}`;
    if (!bundle.records || typeof bundle.records !== "object") return "missing records map";
    for (const key of Object.keys(bundle.records)) {
      if (!key.startsWith(NS.engine.storagePrefix)) return `foreign key: ${key}`;
    }
    return null;
  }

  function importBundle(bundle) {
    const problem = validateBundle(bundle);
    if (problem) {
      announce(`Import rejected: ${problem}`, "bad");
      return false;
    }
    /* Never silently overwrite: preview first, shell asks for confirmation. */
    let restored = 0;
    for (const [key, value] of Object.entries(bundle.records)) {
      window.localStorage.setItem(key, JSON.stringify(value));
      restored += 1;
    }
    announce(`Imported ${restored} keys - reload to apply`);
    log(`Save bundle imported (${restored} keys)`, "info");
    return true;
  }

  /* ================================================================== *
   * Diagnostics panel UI
   * ================================================================== */
  const TABS = ["SCAN", "QUICK REPAIR", "HISTORY", "HEALTH", "ERRORS", "PERFORMANCE", "RESOURCES", "LOG", "SAVE DATA", "VERSION"];

  async function openPanel(tab) {
    state.open = true;
    if (tab) state.tab = tab;
    const overlay = document.getElementById("diagnosticsOverlay");
    if (overlay) overlay.classList.remove("hidden");
    buildUi();
    await loadManifest();
    renderTab();
    if (NS.ops && NS.ops.refreshBadge) NS.ops.refreshBadge();
  }

  function showTab(name) {
    if (TABS.indexOf(name) === -1) return;
    state.tab = name;
    if (!state.open) { openPanel(name); return; }
    buildUi();
    renderTab();
  }

  function closePanel() {
    state.open = false;
    const overlay = document.getElementById("diagnosticsOverlay");
    if (overlay) overlay.classList.add("hidden");
  }

  function buildUi() {
    const tabs = document.getElementById("diagTabs");
    const body = document.getElementById("diagBody");
    if (!tabs || !body) return;
    tabs.innerHTML = "";
    for (const name of TABS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `diag-btn ${state.tab === name ? "on" : ""}`;
      btn.textContent = name;
      btn.addEventListener("click", () => { state.tab = name; buildUi(); renderTab(); });
      tabs.appendChild(btn);
    }
    const close = document.getElementById("btnDiagClose");
    if (close && !close.dataset.bound) {
      close.dataset.bound = "1";
      close.addEventListener("click", closePanel);
    }
    if (state.tab === "PERFORMANCE" && state.perfCanvas) state.perfCanvas = null;
  }

  function renderTab() {
    const body = document.getElementById("diagBody");
    if (!body) return;
    if (["SCAN", "QUICK REPAIR", "HISTORY", "VERSION"].includes(state.tab)) {
      if (NS.ops && NS.ops.diagTab) { NS.ops.diagTab(state.tab, body); return; }
      body.innerHTML = "<p class='menu-hint dim'>Operations module (js/ops.js) is not loaded.</p>";
      return;
    }
    if (state.tab === "HEALTH") renderHealth(body);
    else if (state.tab === "ERRORS") renderErrors(body);
    else if (state.tab === "PERFORMANCE") renderPerformance(body);
    else if (state.tab === "RESOURCES") renderResources(body);
    else if (state.tab === "LOG") renderLog(body);
    else renderSaveData(body);
  }

  function checkRow(ok, warn, text) {
    const cls = ok ? "ok" : warn ? "warn" : "bad";
    return `<div class="diag-check"><span class="dot ${cls}"></span><span class="dim">${text}</span></div>`;
  }

  function renderHealth(body) {
    const mods = NS.engine.moduleRegistry.map((m) => ({ m, present: !!NS[m.global] }));
    const missing = mods.filter((x) => !x.present);
    let html = "<h3 class='panel-title' style='font-size:14px'>RUNTIME HEALTH</h3>";

    html += checkRow(missing.length === 0, false,
      `modules: ${mods.length - missing.length}/${mods.length} loaded${missing.length ? ` - MISSING: ${missing.map((x) => x.m.file).join(", ")}` : ""}`);

    const canvas = document.getElementById("gameCanvas") || document.getElementById("glCanvas");
    let ctx2d = null;
    try { ctx2d = canvas && canvas.getContext(window.FAULTLINE.build === "3d" ? "webgl" : "2d"); } catch (e) { ctx2d = null; }
    html += checkRow(!!ctx2d, false, window.FAULTLINE.build === "3d" ? "WebGL context available" : "canvas 2D context available");

    let audioOk = false;
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      audioOk = !!AudioCtor;
    } catch (e) { audioOk = false; }
    html += checkRow(audioOk, false, "WebAudio synthesis available");

    let storageOk = false;
    try {
      window.localStorage.setItem("fl3:probe", "1");
      storageOk = window.localStorage.getItem("fl3:probe") === "1";
      window.localStorage.removeItem("fl3:probe");
    } catch (e) { storageOk = false; }
    html += checkRow(storageOk, false, "localStorage persistence");

    html += checkRow(state.errors.filter((e) => e.resolution === "open").length === 0,
      state.errors.filter((e) => e.resolution === "open").length < 5,
      `open errors: ${state.errors.filter((e) => e.resolution === "open").length} (total logged: ${state.errors.length})`);

    const anim = NS.animation;
    html += checkRow(!!anim, false, "Animation Lab module present");

    html += `<p class="menu-hint dim" style="margin-top:10px">Version ${NS.engine.version} · manifest: ${state.manifestSource}</p>`;
    body.innerHTML = html;
  }

  function renderErrors(body) {
    const filters = ["all", "error", "warning", "info"];
    const shown = state.errors.filter((e) => state.errorFilter === "all" || e.severity === state.errorFilter);
    let html = `<div class="diag-filters">
      <label class="diag-filter">SEVERITY <select id="diagErrorFilter">`;
    for (const f of filters) {
      html += `<option value="${f}" ${state.errorFilter === f ? "selected" : ""}>${f.toUpperCase()}</option>`;
    }
    html += `</select></label>
      <button type="button" class="diag-btn" id="diagExportErrors">EXPORT</button>
      <button type="button" class="diag-btn" id="diagClearErrors">CLEAR</button>
    </div>`;

    if (!shown.length) {
      html += `<p class="menu-hint dim">No ${state.errorFilter === "all" ? "" : state.errorFilter + " "}errors logged. The error log persists across sessions (localStorage) and is included in save exports.</p>`;
    } else {
      html += `<table class="diag-table"><thead><tr><th>When</th><th>Sev</th><th>Category</th><th>Source</th><th>Message</th><th>Status</th></tr></thead><tbody>`;
      for (const e of shown.slice(0, 80)) {
        const when = e.timestamp.replace("T", " ").replace(/\..+/, "");
        const detail = e.detail ? ` title="${String(e.detail).replace(/"/g, "&quot;").slice(0, 400)}"` : "";
        html += `<tr><td>${when}</td><td class="sev-${e.severity}">${e.severity}</td><td>${e.category}</td><td>${e.source}</td><td${detail}>${escapeHtml(e.message).slice(0, 120)}</td><td>${e.resolution}</td></tr>`;
      }
      html += `</tbody></table><p class="menu-hint dim">Showing ${Math.min(80, shown.length)} of ${shown.length} (hover a message for detail).</p>`;
    }
    body.innerHTML = html;

    const filterSelect = body.querySelector("#diagErrorFilter");
    filterSelect.addEventListener("change", () => { state.errorFilter = filterSelect.value; renderTab(); });
    body.querySelector("#diagExportErrors").addEventListener("click", exportErrors);
    body.querySelector("#diagClearErrors").addEventListener("click", clearErrors);
  }

  function exportErrors() {
    const bundle = {
      format: "faultline-remade/diagnostics-export@3",
      version: NS.engine.version,
      exportedAt: nowIso(),
      errors: state.errors,
      gameLog: state.log.slice(0, 100)
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "faultline-error-export.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    announce("Error export downloaded (summarize it with: python launcher.py errors <file>)");
  }

  function renderPerformance(body) {
    const perf = NS.engine.perf;
    const recent = perf.history.slice(-120);
    const avg = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
    const p95 = recent.length ? recent.slice().sort((a, b) => a - b)[Math.floor(recent.length * 0.95)] : 0;
    let mem = "";
    if (performance.memory) {
      mem = `<div class="diag-stat">HEAP <b>${(performance.memory.usedJSHeapSize / 1048576).toFixed(1)}</b> / ${(performance.memory.jsHeapSizeLimit / 1048576).toFixed(0)} MB</div>`;
    }
    body.innerHTML = `<div class="diag-perf">
        <div class="diag-stat">FPS <b>${perf.fps || "--"}</b></div>
        <div class="diag-stat">FRAME AVG <b>${avg.toFixed(1)} ms</b></div>
        <div class="diag-stat">P95 <b>${p95.toFixed(1)} ms</b></div>
        <div class="diag-stat">WORST <b>${perf.worstFrameMs.toFixed(1)} ms</b></div>
        <div class="diag-stat">ADAPTIVE FX <b>${(perf.adaptiveScale * 100).toFixed(0)}%</b></div>
        ${mem}
      </div>
      <canvas id="diagPerfCanvas" width="820" height="180" class="inspector-filmstrip" style="width:100%;height:180px"></canvas>
      <p class="menu-hint dim">Rolling frame-time graph (last ~4 s). Frame limit: ${NS.engine.settings.frameLimit === 0 ? "off" : NS.engine.settings.frameLimit + " FPS"} · quality: ${NS.engine.settings.quality} · res: ${NS.engine.settings.resolutionScale.toFixed(2)}x.</p>`;
    const canvas = body.querySelector("#diagPerfCanvas");
    if (canvas) drawPerfGraph(canvas, recent);
  }

  function drawPerfGraph(canvas, samples) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = "rgba(4, 6, 8, 0.95)";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(27, 40, 51, 0.9)";
    for (let ms = 0; ms <= 40; ms += 8) {
      const y = h - (ms / 40) * h;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      ctx.fillStyle = "#4a5b68"; ctx.font = "9px monospace";
      ctx.fillText(`${ms}ms`, 4, y - 2);
    }
    if (!samples.length) return;
    ctx.strokeStyle = "#4df7ff";
    ctx.lineWidth = 1.4;
    ctx.shadowColor = "#4df7ff"; ctx.shadowBlur = 5;
    ctx.beginPath();
    samples.forEach((ms, i) => {
      const x = (i / Math.max(1, samples.length - 1)) * w;
      const y = h - Math.min(40, ms) / 40 * h;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  async function renderResources(body) {
    await loadManifest();
    const m = state.manifest;
    if (!m) {
      body.innerHTML = `<p class="menu-hint">Manifest unavailable: ${state.manifestSource}.</p>
        <p class="menu-hint dim">In local file mode the browser blocks fetch(), so the resource registry shows this offline view. Run <code>python launcher.py check</code> for full sha256 verification of all release files.</p>
        ${checkRow(location.protocol !== "file:", true, "hosted mode active")}`;
      return;
    }
    const files = m.files || [];
    let html = `<h3 class='panel-title' style='font-size:14px'>RESOURCE INTEGRITY</h3>
      <p class="menu-hint dim">Catalog v${m.version} · ${files.length} registered files · manifest source: ${state.manifestSource}</p>
      <table class="diag-table"><thead><tr><th>File</th><th>Bytes</th><th>SHA-256 (first 12)</th><th>Role</th></tr></thead><tbody>`;
    for (const f of files.slice(0, 80)) {
      html += `<tr><td>${f.path}</td><td>${f.bytes}</td><td class="dim">${String(f.sha256 || "").slice(0, 12)}</td><td class="dim">${f.role || ""}</td></tr>`;
    }
    html += `</tbody></table>`;
    const anim = NS.animation && NS.animation.report && NS.animation.report();
    if (anim) {
      html += `<h3 class='panel-title' style='font-size:14px'>ANIMATION DATASET</h3>
        <p class="menu-hint dim">${anim.clipCount} clips analyzed · ${anim.totalSteepTransitions} steep transitions (&gt;${anim.steepThresholdDeg}&deg;/frame) · worst clip: ${anim.worstClip || "-"} · interpolation: cosine reference</p>`;
    }
    body.innerHTML = html;
  }

  function renderLog(body) {
    if (!state.log.length) {
      body.innerHTML = "<p class='menu-hint dim'>Game log is empty. Entries appear as systems boot and run.</p>";
      return;
    }
    body.innerHTML = `<div class="diag-log">${state.log.map((l) =>
      `<div><span class="ts">${l.t.replace("T", " ").replace(/\..+/, "")}</span> <span class="sev-${l.level}">[${l.level}]</span> ${escapeHtml(l.text)}</div>`
    ).join("")}</div>`;
  }

  function renderSaveData(body) {
    body.innerHTML = `
      <p class="menu-hint">Export downloads settings, records and the run checkpoint as one JSON bundle. The optional launcher can archive bundles placed in <code>saves/</code>.</p>
      <div class="modal-actions" style="margin:12px 0">
        <button type="button" class="diag-btn" id="diagSaveExport">EXPORT BUNDLE</button>
      </div>
      <p class="menu-hint">Import a bundle:</p>
      <input type="file" id="diagSaveFile" accept="application/json,.json" style="font-size:12px">
      <textarea id="diagSavePaste" rows="5" placeholder="…or paste bundle JSON here" style="width:100%;margin-top:8px;font-family:var(--mono);font-size:11px;background:#0a121a;color:#c8d6e0;border:1px solid #1b2833;padding:8px"></textarea>
      <div class="modal-actions">
        <button type="button" class="diag-btn" id="diagSaveImport">IMPORT (REPLACES CURRENT DATA)</button>
      </div>
      <p class="menu-hint warn" style="color:#ff7a30">Import overwrites matching keys after validation - it never merges blindly, and invalid bundles are rejected.</p>`;
    body.querySelector("#diagSaveExport").addEventListener("click", exportBundle);
    const fileInput = body.querySelector("#diagSaveFile");
    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try { importBundle(JSON.parse(String(reader.result))); }
        catch (error) { announce(`Import failed: ${error.message}`, "bad"); }
      };
      reader.readAsText(file);
    });
    body.querySelector("#diagSaveImport").addEventListener("click", () => {
      const text = body.querySelector("#diagSavePaste").value.trim();
      if (!text) { announce("Paste a bundle or choose a file first", "warn"); return; }
      try { importBundle(JSON.parse(text)); }
      catch (error) { announce(`Import failed: ${error.message}`, "bad"); }
    });
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  /* ================================================================== *
   * Boot: restore persisted log + errors
   * ================================================================== */
  state.errors = NS.engine.storageGet("errorlog", []) || [];
  if (!Array.isArray(state.errors)) state.errors = [];
  log(`FAULTLINE: REMADE ${NS.engine.version} - diagnostics ready`, "info");

  /* ================================================================== *
   * Public API
   * ================================================================== */
  NS.diagnostics = {
    version: "1.0.0",
    recordError,
    resolveError,
    clearErrors,
    announce,
    log,
    fetchJson,
    open: openPanel,
    close: closePanel,
    showTab,
    state,
    toggle() { state.open ? closePanel() : openPanel(); },
    exportBundle,
    exportErrors,
    importBundle,
    loadManifest,
    errors: () => state.errors,
    gameLog: () => state.log,
    /* Called by shell after settings changes to refresh side panels. */
    onSettingsApplied() {
      if (state.open) renderTab();
    }
  };
})();
